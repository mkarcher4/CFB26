// Tiny key-value layer: Neon Postgres (over HTTP) in production,
// an in-memory map (saved to .data/dev-store.json) for local dev.
import fs from 'node:fs';
import path from 'node:path';

// The Neon integration normally sets DATABASE_URL / POSTGRES_URL, but a custom prefix
// (e.g. STORAGE_URL) is possible, so fall back to any pooled postgres:// connection string.
function findDbUrl() {
  const env = process.env;
  const direct = env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRES_PRISMA_URL;
  if (direct) return direct;
  const isPg = (v) => /^postgres(ql)?:\/\//.test(v || '');
  const names = Object.keys(env).filter((k) => isPg(env[k]));
  const pick = names.find((k) => !/UNPOOLED|NON_POOLING/.test(k)) || names[0];
  return pick ? env[pick] : undefined;
}
const DB_URL = findDbUrl();

export const usingDb = !!DB_URL;
// On Vercel without a database, memory would be per-instance and silently lose data.
export const storageReady = usingDb || !process.env.VERCEL;

let _sql = null, _ready = null;
async function sql() {
  if (!_sql) {
    const { neon } = await import('@neondatabase/serverless');
    _sql = neon(DB_URL);
  }
  if (!_ready) _ready = _sql`CREATE TABLE IF NOT EXISTS cfb_kv (key text PRIMARY KEY, value text NOT NULL)`.catch((e) => { _ready = null; throw e; });
  await _ready;
  return _sql;
}

const DEV_FILE = path.join(process.cwd(), '.data', 'dev-store.json');
let mem = null;
function memory() {
  if (!mem) {
    mem = new Map();
    try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(DEV_FILE, 'utf8')))) mem.set(k, v); } catch {}
  }
  return mem;
}
function saveMem() {
  if (process.env.VERCEL) return;
  try { fs.mkdirSync(path.dirname(DEV_FILE), { recursive: true }); fs.writeFileSync(DEV_FILE, JSON.stringify(Object.fromEntries(memory()))); } catch {}
}
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return s; } };

export async function get(key) {
  if (!usingDb) return parse(memory().get(key) ?? null);
  const q = await sql();
  const rows = await q`SELECT value FROM cfb_kv WHERE key = ${key}`;
  return rows.length ? parse(rows[0].value) : null;
}
export async function mget(keys) {
  if (!keys.length) return [];
  if (!usingDb) return keys.map((k) => parse(memory().get(k) ?? null));
  const q = await sql();
  const rows = await q`SELECT key, value FROM cfb_kv WHERE key = ANY(${keys}::text[])`;
  const m = new Map(rows.map((r) => [r.key, r.value]));
  return keys.map((k) => parse(m.get(k) ?? null));
}
export async function set(key, value) {
  if (!usingDb) { memory().set(key, JSON.stringify(value)); saveMem(); return; }
  const q = await sql();
  const v = JSON.stringify(value);
  await q`INSERT INTO cfb_kv (key, value) VALUES (${key}, ${v}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}
// Set only if the key does not exist yet. Returns true when written. Makes "one submission" race-proof.
export async function setIfAbsent(key, value) {
  if (!usingDb) { if (memory().has(key)) return false; memory().set(key, JSON.stringify(value)); saveMem(); return true; }
  const q = await sql();
  const v = JSON.stringify(value);
  const rows = await q`INSERT INTO cfb_kv (key, value) VALUES (${key}, ${v}) ON CONFLICT (key) DO NOTHING RETURNING key`;
  return rows.length === 1;
}
export async function del(keys) {
  keys = [].concat(keys);
  if (!keys.length) return;
  if (!usingDb) { keys.forEach((k) => memory().delete(k)); saveMem(); return; }
  const q = await sql();
  await q`DELETE FROM cfb_kv WHERE key = ANY(${keys}::text[])`;
}
