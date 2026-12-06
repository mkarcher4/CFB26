import * as store from './store.js';

export const COACHES = ['Kneidel', 'Karcher', 'Greckel', 'DeFreese', 'Clack', 'Eber', 'Williamson', 'Stubel', 'Olvaney', 'Henley'];
export const CODES_KEY = 'cfb:cfp:codes'; // personal codes are shared with the bracket contest
export const ADMIN_PIN = () => String(process.env.CFB_ADMIN_PIN || '2027');

export function send(res, status, body) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = status;
  res.end(JSON.stringify(body));
}
export const fail = (res, status, error) => send(res, status, { error });

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}

// ---- coach PINs: each coach creates their own PIN once (shared by the Bracket and Bowls tabs) ----
export const pinKey = (coach) => `cfb:pin:${coach}`;
export const PIN_RE = /^[A-Za-z0-9]{4,12}$/;

export async function getPins() {
  const vals = await store.mget(COACHES.map(pinKey));
  const out = {}; COACHES.forEach((c, i) => { out[c] = vals[i] ? vals[i].pin : null; });
  return out;
}

// Returns an error [status, message] or null when the coach + PIN are valid.
export async function checkCoach(coach, pin) {
  if (!COACHES.includes(coach)) return [400, 'Unknown coach'];
  const rec = await store.get(pinKey(coach));
  if (!rec) return [403, 'Create your PIN first.'];
  if (String(pin ?? '').trim() !== rec.pin) return [401, 'Wrong PIN'];
  return null;
}

// Handles the 'pinStatus' and 'createPin' actions for either API. Returns true when it answered.
export async function handlePin(b, res) {
  if (b.action !== 'pinStatus' && b.action !== 'createPin') return false;
  const coach = String(b.coach || '');
  if (!COACHES.includes(coach)) { fail(res, 400, 'Unknown coach'); return true; }
  if (b.action === 'pinStatus') { send(res, 200, { ok: true, hasPin: !!(await store.get(pinKey(coach))) }); return true; }
  const pin = String(b.pin ?? '').trim();
  if (!PIN_RE.test(pin)) { fail(res, 400, 'PIN must be 4-12 letters or numbers'); return true; }
  const ok = await store.setIfAbsent(pinKey(coach), { pin, ts: Date.now() });
  if (!ok) { fail(res, 409, 'A PIN has already been created for this coach. Enter it to sign in, or ask the commissioner to reset it.'); return true; }
  send(res, 200, { ok: true });
  return true;
}
