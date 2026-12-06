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

// Returns an error [status, message] or null when the coach + code are valid.
export async function checkCoach(coach, code) {
  if (!COACHES.includes(coach)) return [400, 'Unknown coach'];
  const codes = (await store.get(CODES_KEY)) || {};
  if (!codes[coach]) return [403, 'The commissioner has not issued personal codes yet.'];
  if (String(code || '').trim() !== codes[coach]) return [401, 'Wrong code'];
  return null;
}
