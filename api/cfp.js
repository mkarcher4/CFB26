// /api/cfp  —  College Football Playoff bracket contest.
//   GET                      public state (config, results, who submitted, picks when revealed)
//   POST {action:'verify'}   coach + code check
//   POST {action:'submit'}   one submission per coach
//   POST {pin, action:...}   commissioner actions
import defaultConfig from '../server/cfp-default.js';
import { checkCoach, handlePin, getPins, pinKey } from '../server/common.js';
import * as store from '../server/store.js';
import * as C from '../js/cfp-core.js';
import { fetchPlayoffEvents, resultsFromEvents } from '../server/espn-cfp.js';

const COACHES = ['Kneidel', 'Karcher', 'Greckel', 'DeFreese', 'Clack', 'Eber', 'Williamson', 'Stubel', 'Olvaney', 'Henley'];
const K = {
  config: 'cfb:cfp:config', results: 'cfb:cfp:results', codes: 'cfb:cfp:codes', sync: 'cfb:cfp:lastsync', syncerr: 'cfb:cfp:syncerr',
  sub: (c) => `cfb:cfp:sub:${c}`,
};
// Brackets lock automatically at the first playoff kickoff (Fri Dec 18, 8 PM ET) and everyone's picks are revealed then.
const FIRST_KICKOFF = '2026-12-19T01:00:00Z';
const lockAt = (cfg) => {
  const t = [cfg.firstKickoff || FIRST_KICKOFF, cfg.deadline].filter(Boolean).map(Date.parse).filter(Number.isFinite);
  return Math.min(...t);
};
// Guest entries (not coaches, no PIN): LeBron's public bracket picks, by seed. Hidden with everyone else's until the lock.
const GUESTS = {
  LeBron: {
    picks: { r1a: 'Texas', r1b: 'Tennessee', r1c: 'Miami', r1d: 'Indiana', q1: 'Georgia', q2: 'Texas', q3: 'Miami', q4: 'Notre Dame', s1: 'Georgia', s2: 'Notre Dame', nc: 'Georgia' },
    tiebreaker: null, ts: Date.parse('2026-12-18T17:00:00Z'), guest: true,
  },
};
const ADMIN_PIN = () => String(process.env.CFB_ADMIN_PIN || '2027');

const loadDefaults = () => defaultConfig;
async function loadConfig() { return { ...loadDefaults(), ...((await store.get(K.config)) || {}) }; }

function send(res, status, body) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = status;
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}
const fail = (res, status, error) => send(res, status, { error });

async function loadSubs(cfg) {
  const vals = await store.mget(COACHES.map(K.sub));
  const out = {};
  COACHES.forEach((c, i) => { if (vals[i]) out[c] = vals[i]; });
  const seedOf = (n) => { const f = (cfg.field || []).find((x) => x.name.toLowerCase() === String(n).toLowerCase()); return f ? f.seed : null; };
  Object.entries(GUESTS).forEach(([g, sub]) => {
    const picks = {}; let ok = true;
    for (const [id, n] of Object.entries(sub.picks)) { const sd = seedOf(n); if (sd == null) ok = false; picks[id] = sd; }
    if (ok && !C.validatePicks(picks)) out[g] = { ...sub, picks };
  });
  return out;
}


// Fill in finished playoff games from ESPN (at most once a minute, and only while games remain).
async function autoSync(cfg, results) {
  try {
    if (cfg.autoScore === false || C.GAME_IDS.every((id) => results[id] != null)) return results;
    const last = (await store.get(K.sync)) || 0;
    if (Date.now() - last < 60_000) return results;
    await store.set(K.sync, Date.now());
    const events = await fetchPlayoffEvents(cfg.syncFrom || '20261215');
    await store.del(K.syncerr);
    const r = resultsFromEvents(events, cfg.field, results);
    if (!r.changed) return results;
    await store.set(K.results, r.results);
    if (r.titleTotal != null && cfg.titleTotal == null) await store.set(K.config, { ...((await store.get(K.config)) || {}), titleTotal: r.titleTotal });
    return r.results;
  } catch (e) { console.warn('cfp autosync failed', e.message); await store.set(K.syncerr, { ts: Date.now(), msg: e.message }).catch(() => {}); return results; }
}

const isClosed = (cfg) => cfg.mode === 'locked' || Date.now() >= lockAt(cfg);

export default async function handler(req, res) {
  try {
    if (!store.storageReady) return fail(res, 503, 'Bracket storage is not set up yet. The commissioner needs to connect a Neon database in Vercel.');

    if (req.method === 'GET') {
      const cfg0 = await loadConfig();
      const results = await autoSync(cfg0, (await store.get(K.results)) || {});
      const cfg = await loadConfig(); const subs = await loadSubs(cfg);
      const reveal = cfg.mode !== 'open' || isClosed(cfg);
      const submitted = {};
      for (const [c, s] of Object.entries(subs)) submitted[c] = { ts: s.ts };
      return send(res, 200, {
        config: cfg, results, submitted, closed: !!isClosed(cfg), lockAt: lockAt(cfg), guests: Object.keys(subs).filter((k) => GUESTS[k]), now: Date.now(),
        subs: reveal ? subs : {},
        needsClientSync: !!(await store.get(K.syncerr)) && cfg.autoScore !== false && !C.GAME_IDS.every((id) => results[id] != null),
      });
    }
    if (req.method !== 'POST') return fail(res, 405, 'GET or POST only');
    const b = await readBody(req);

    if (b.action === 'ingest' && !b.pin) { // browser-fetched ESPN events, used when the server can't reach ESPN
      const bad = await checkCoach(String(b.coach || ''), b.code);
      if (bad) return fail(res, bad[0], bad[1]);
      return ingestEvents(res, b);
    }
    // ---- coach actions ----
    if (await handlePin(b, res)) return;
    if (b.action === 'verify' || b.action === 'submit' || b.action === 'update') {
      const coach = String(b.coach || '');
      if (!COACHES.includes(coach)) return fail(res, 400, 'Unknown coach');
      const bad = await checkCoach(coach, b.code);
      if (bad) return fail(res, bad[0], bad[1]);
      const existing = await store.get(K.sub(coach));
      if (b.action === 'verify') return send(res, 200, { ok: true, submission: existing || null });

      const cfg = await loadConfig();
      if (isClosed(cfg)) return fail(res, 403, 'Picks are closed.');
      if (b.action === 'update' && !existing) return fail(res, 404, 'No submitted bracket to edit.');
      if (existing && b.action !== 'update') return fail(res, 409, 'You have already submitted a bracket. Use Edit my bracket to change it.');
      const err = C.validatePicks(b.picks);
      if (err) return fail(res, 400, err);
      const picks = {};
      C.GAME_IDS.forEach((id) => { picks[id] = Number(b.picks[id]); });
      const tb = b.tiebreaker === '' || b.tiebreaker == null ? null : Number(b.tiebreaker);
      if (tb != null && (!Number.isFinite(tb) || tb < 0 || tb > 200)) return fail(res, 400, 'Tiebreaker must be a number from 0 to 200');
      const sub = { picks, tiebreaker: tb, ts: existing ? existing.ts : Date.now() };
      if (existing) { sub.editedAt = Date.now(); await store.set(K.sub(coach), sub); return send(res, 200, { ok: true, submission: sub }); }
      const ok = await store.setIfAbsent(K.sub(coach), sub);
      if (!ok) return fail(res, 409, 'You have already submitted a bracket. Only one submission is allowed.');
      return send(res, 200, { ok: true, submission: sub });
    }

    // ---- commissioner actions ----
    if (String(b.pin || '') !== ADMIN_PIN()) return fail(res, 401, 'Wrong commissioner PIN');
    const cfg = await loadConfig();
    switch (b.action) {
      case 'ingest': return ingestEvents(res, b);
      case 'checkPin': return send(res, 200, { ok: true });
      case 'getCodes': return send(res, 200, { ok: true, codes: await getPins() });
      case 'resetPin': { // lets a coach create a new PIN
        if (!COACHES.includes(String(b.coach))) return fail(res, 400, 'Unknown coach');
        await store.del(pinKey(String(b.coach)));
        return send(res, 200, { ok: true, codes: await getPins() });
      }
      case 'setConfig': { // { mode, deadline, field, resetSubmissions }
        const next = { ...cfg };
        if (b.mode != null) {
          if (!['practice', 'open', 'locked'].includes(b.mode)) return fail(res, 400, 'Bad mode');
          next.mode = b.mode;
        }
        if ('deadline' in b) {
          if (b.deadline && !Number.isFinite(Date.parse(b.deadline))) return fail(res, 400, 'Bad deadline');
          next.deadline = b.deadline || null;
        }
        if ('autoScore' in b) next.autoScore = !!b.autoScore;
        if ('titleTotal' in b) next.titleTotal = b.titleTotal == null || b.titleTotal === '' ? null : Number(b.titleTotal);
        if (b.field) {
          const f = b.field.map((t) => ({ seed: Number(t.seed), name: String(t.name || '').trim().slice(0, 40) }));
          if (f.length !== 12 || f.some((t, i) => t.seed !== i + 1 || !t.name)) return fail(res, 400, 'Field needs 12 team names, seeds 1-12');
          next.field = f;
        }
        await store.set(K.config, next);
        if (b.resetSubmissions) await store.del(COACHES.map(K.sub));
        if (b.field || b.resetSubmissions) { /* a new field makes old results meaningless */ if (b.field) await store.set(K.results, {}); }
        return send(res, 200, { ok: true, config: next });
      }
      case 'setResult': { // { game, winner|null }
        const g = C.gameById(b.game);
        if (!g) return fail(res, 400, 'Unknown game');
        const results = (await store.get(K.results)) || {};
        if (b.winner == null) {
          // clearing a game also clears every later game that depended on it
          const clear = (id) => { delete results[id]; C.GAMES.filter((x) => x.a.from === id || x.b.from === id).forEach((x) => clear(x.id)); };
          clear(g.id);
        } else {
          const [pa, pb] = C.participants(g, results);
          const w = Number(b.winner);
          if (w !== pa && w !== pb) return fail(res, 400, 'That team is not in this game yet');
          if (results[g.id] != null && results[g.id] !== w) {
            const clear = (id) => { C.GAMES.filter((x) => x.a.from === id || x.b.from === id).forEach((x) => { delete results[x.id]; clear(x.id); }); };
            clear(g.id);
          }
          results[g.id] = w;
        }
        await store.set(K.results, results);
        return send(res, 200, { ok: true, results });
      }
      case 'resetCoach': {
        if (!COACHES.includes(b.coach)) return fail(res, 400, 'Unknown coach');
        await store.del(K.sub(b.coach));
        return send(res, 200, { ok: true });
      }
      case 'resetAll': await store.del(COACHES.map(K.sub)); await store.set(K.results, {}); return send(res, 200, { ok: true });
      default: return fail(res, 400, 'Unknown action');
    }
  } catch (e) {
    console.error(e);
    return fail(res, 500, e.message || 'Server error');
  }
}

async function ingestEvents(res, b) {
  if (!Array.isArray(b.events) || b.events.length > 1500) return fail(res, 400, 'Bad events');
  const cfg = await loadConfig();
  const results = (await store.get(K.results)) || {};
  const r = resultsFromEvents(b.events, cfg.field, results);
  if (r.changed) {
    await store.set(K.results, r.results);
    if (r.titleTotal != null && cfg.titleTotal == null) await store.set(K.config, { ...((await store.get(K.config)) || {}), titleTotal: r.titleTotal });
  }
  await store.del(K.syncerr);
  return send(res, 200, { ok: true, changed: r.changed });
}
