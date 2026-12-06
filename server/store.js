// Tiny key-value layer: Upstash Redis over its REST API in production,
// an in-memory map (saved to .data/dev-store.json) for local dev.
import fs from 'node:fs';
import path from 'node:path';

const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

export const usingRedis = !!(URL_ && TOKEN);
// On Vercel without Redis, memory would be per-instance and silently lose data.
export const storageReady = usingRedis || !process.env.VERCEL;

async function redis(cmds) {
  const res = await fetch(`${URL_}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}: ${await res.text()}`);
  const out = await res.json();
  return out.map((r) => { if (r.error) throw new Error(`Redis: ${r.error}`); return r.result; });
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
  if (!usingRedis) return parse(memory().get(key) ?? null);
  const [v] = await redis([['GET', key]]);
  return parse(v);
}
export async function mget(keys) {
  if (!keys.length) return [];
  if (!usingRedis) return keys.map((k) => parse(memory().get(k) ?? null));
  const [vals] = await redis([['MGET', ...keys]]);
  return vals.map(parse);
}
export async function set(key, value) {
  if (!usingRedis) { memory().set(key, JSON.stringify(value)); saveMem(); return; }
  await redis([['SET', key, JSON.stringify(value)]]);
}
// Set only if the key does not exist yet. Returns true when written. Makes "one submission" race-proof.
export async function setIfAbsent(key, value) {
  if (!usingRedis) { if (memory().has(key)) return false; memory().set(key, JSON.stringify(value)); saveMem(); return true; }
  const [r] = await redis([['SET', key, JSON.stringify(value), 'NX']]);
  return r === 'OK';
}
export async function del(keys) {
  keys = [].concat(keys);
  if (!keys.length) return;
  if (!usingRedis) { keys.forEach((k) => memory().delete(k)); saveMem(); return; }
  await redis([['DEL', ...keys]]);
}
