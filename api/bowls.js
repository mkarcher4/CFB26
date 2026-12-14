// /api/bowls  —  Bowl pick'em against the spread (100 pts per correct pick, line frozen at kickoff).
//   GET                         games, standings, and picks for games that have kicked off
//   POST {action:'mine'}        a coach's own picks (needs coach + code)
//   POST {action:'save'}        save picks for games that have not kicked off
//   POST {action:'ingest'}      schedule/results pulled by a browser when the server can't reach ESPN
//   POST {pin, action:...}      commissioner actions
import * as store from '../server/store.js';
import defaultCfp from '../server/cfp-default.js';
import { fetchPlayoffEvents } from '../server/espn-cfp.js';
import { COACHES, ADMIN_PIN, send, fail, readBody, checkCoach, handlePin } from '../server/common.js';
import * as B from '../js/bowl-core.js';

const K = { feed: 'cfb:bowl:feed', cfg: 'cfb:bowl:cfg', lines: 'cfb:bowl:lines', picks: (c) => `cfb:bowl:picks:${c}` };
const FRESH_MS = 90_000;

async function cfpNames() {
  const cfg = { ...defaultCfp, ...((await store.get('cfb:cfp:config')) || {}) };
  return new Set((cfg.field || []).map((t) => String(t.name).toLowerCase()));
}
async function parse(events) {
  const names = await cfpNames();
  return B.parseBowlEvents(events, (a, b) => names.has(a.toLowerCase()) && names.has(b.toLowerCase()));
}

// Keep the freshest pre-kickoff line for every game and freeze it once the game starts.
// lines[id] = { fav, spread, ou, provider, ts, locked }
async function trackLines(games) {
  const lines = (await store.get(K.lines)) || {};
  const now = Date.now(); let changed = false;
  for (const g of games) {
    const cur = lines[g.id];
    if (cur && cur.locked) continue;
    const started = B.isLocked(g, now);
    const o = g.odds && g.odds.spread != null ? g.odds : null;
    if (!started) {
      if (o) { lines[g.id] = { fav: o.fav || null, spread: o.spread, ou: o.ou, provider: o.provider, ts: now, locked: false }; changed = true; }
    } else if (cur) { cur.locked = true; changed = true; }
    else if (o) { lines[g.id] = { fav: o.fav || null, spread: o.spread, ou: o.ou, provider: o.provider, ts: now, locked: true, late: true }; changed = true; }
  }
  if (changed) await store.set(K.lines, lines);
  return lines;
}

// Reload the bowl schedule from ESPN when our copy is older than FRESH_MS.
async function loadFeed(force = false) {
  const feed = (await store.get(K.feed)) || { games: [], tryTs: 0, okTs: 0, err: null };
  if (!force && Date.now() - feed.tryTs < FRESH_MS) return feed;
  feed.tryTs = Date.now();
  try {
    const games = await parse(await fetchPlayoffEvents('20261212', '20270131', 400));
    if (games.length) {
      await trackLines(games); feed.games = games; feed.okTs = Date.now(); feed.err = null; feed.source = 'server'; }
    else feed.err = 'ESPN returned no bowl games yet';
  } catch (e) { feed.err = e.message || 'Could not reach ESPN'; }
  await store.set(K.feed, feed);
  return feed;
}

// Attach the (possibly frozen) line and the against-the-spread result to every game.
function effective(feed, cfg, lines = {}) {
  const ex = new Set(cfg.excluded || []);
  const now = Date.now();
  return feed.games.filter((g) => !ex.has(g.id)).map((g0) => {
    const o = (cfg.overrides || {})[g0.id];
    let g = o && o.winner ? { ...g0, completed: true, state: 'post', winner: o.winner, void: false, override: o.winner } : { ...g0 };
    const manual = (cfg.lineOverrides || {})[g.id];
    const tracked = lines[g.id];
    const ln = manual ? { ...manual, locked: B.isLocked(g, now), manual: true } : tracked ? { ...tracked, locked: tracked.locked || B.isLocked(g, now) } : null;
    g.line = ln && ln.spread != null ? ln : null;
    const r = B.settle(g);
    g.atsWinner = r.winner; g.push = r.push; g.mode = r.mode;
    return g;
  });
}
const loadCfg = async () => ({ excluded: [], overrides: {}, ...((await store.get(K.cfg)) || {}) });
async function loadAllPicks() {
  const vals = await store.mget(COACHES.map(K.picks));
  const out = {}; COACHES.forEach((c, i) => { out[c] = vals[i] || {}; });
  return out;
}

export default async function handler(req, res) {
  try {
    if (!store.storageReady) return fail(res, 503, 'Storage is not set up yet. The commissioner needs to connect a Neon database in Vercel.');

    if (req.method === 'GET') {
      const [feed, cfg, all] = await Promise.all([loadFeed(), loadCfg(), loadAllPicks()]);
      const lines = (await store.get(K.lines)) || {};
      const games = effective(feed, cfg, lines), now = Date.now();
      const standings = {}, revealed = {}, counts = {};
      for (const c of COACHES) {
        const p = all[c];
        const live = Object.fromEntries(Object.entries(p).filter(([id]) => games.some((g) => g.id === id)));
        counts[c] = Object.keys(live).length;
        standings[c] = B.scoreCoach(live, games);
        revealed[c] = Object.fromEntries(Object.entries(live).filter(([id]) => B.isLocked(games.find((g) => g.id === id), now)));
      }
      return send(res, 200, {
        now, games: games.map((g) => ({ ...g, locked: B.isLocked(g, now), ready: B.gameReady(g) })),
        standings, picks: revealed, counts, feed: { okTs: feed.okTs, err: feed.err, source: feed.source || null },
        needsClient: !!feed.err && Date.now() - feed.okTs > 120_000,
        excluded: cfg.excluded, overrides: cfg.overrides, lineOverrides: cfg.lineOverrides || {},
      });
    }
    if (req.method !== 'POST') return fail(res, 405, 'GET or POST only');
    const b = await readBody(req);

    // ---- coach actions ----
    if (await handlePin(b, res)) return;
    if (['mine', 'save', 'ingest'].includes(b.action) && !b.pin) {
      const bad = await checkCoach(String(b.coach || ''), b.code);
      if (bad) return fail(res, bad[0], bad[1]);
      if (b.action === 'mine') return send(res, 200, { ok: true, picks: (await store.get(K.picks(b.coach))) || {} });
      if (b.action === 'ingest') return ingest(res, b);
      return savePicks(res, b);
    }

    // ---- commissioner actions ----
    if (String(b.pin || '') !== ADMIN_PIN()) return fail(res, 401, 'Wrong commissioner PIN');
    const cfg = await loadCfg();
    switch (b.action) {
      case 'checkPin': return send(res, 200, { ok: true });
      case 'ingest': return ingest(res, b);
      case 'refresh': { const f = await loadFeed(true); return send(res, 200, { ok: true, games: f.games.length, err: f.err }); }
      case 'exclude': { // { game, excluded }
        const set = new Set(cfg.excluded); b.excluded ? set.add(String(b.game)) : set.delete(String(b.game));
        cfg.excluded = [...set]; await store.set(K.cfg, cfg); return send(res, 200, { ok: true });
      }
      case 'setWinner': { // { game, team|null }
        cfg.overrides = { ...cfg.overrides };
        if (b.team) cfg.overrides[String(b.game)] = { winner: String(b.team) }; else delete cfg.overrides[String(b.game)];
        await store.set(K.cfg, cfg); return send(res, 200, { ok: true });
      }
      case 'setLine': { // { game, fav|null, spread|null } - commissioner override of the line (null spread clears it)
        cfg.lineOverrides = { ...(cfg.lineOverrides || {}) };
        const sp = b.spread == null || b.spread === '' ? null : Number(b.spread);
        if (sp == null || !Number.isFinite(sp) || sp < 0) delete cfg.lineOverrides[String(b.game)];
        else cfg.lineOverrides[String(b.game)] = { fav: sp === 0 ? null : String(b.fav || ''), spread: sp };
        if (sp > 0 && !b.fav) return fail(res, 400, 'Pick the favorite');
        await store.set(K.cfg, cfg); return send(res, 200, { ok: true });
      }
      case 'resetCoach': if (!COACHES.includes(b.coach)) return fail(res, 400, 'Unknown coach'); await store.del(K.picks(b.coach)); return send(res, 200, { ok: true });
      default: return fail(res, 400, 'Unknown action');
    }
  } catch (e) {
    console.error(e);
    return fail(res, 500, e.message || 'Server error');
  }
}

async function ingest(res, b) {
  if (!Array.isArray(b.events) || b.events.length > 1500) return fail(res, 400, 'Bad events');
  const games = await parse(b.events);
  if (!games.length) return send(res, 200, { ok: true, games: 0 });
  await trackLines(games);
  await store.set(K.feed, { games, tryTs: Date.now(), okTs: Date.now(), err: null, source: 'browser' });
  return send(res, 200, { ok: true, games: games.length });
}

async function savePicks(res, b) {
  const [feed, cfg, existing, lines] = await Promise.all([loadFeed(), loadCfg(), store.get(K.picks(b.coach)), store.get(K.lines)]);
  const games = effective(feed, cfg, lines || {}), now = Date.now();
  const merged = { ...(existing || {}) };
  const skipped = [];
  for (const [id, p] of Object.entries(b.picks || {})) {
    const g = games.find((x) => x.id === id);
    if (!g) continue;
    if (B.isLocked(g, now)) { skipped.push(g.name); continue; } // kicked off: pick can no longer change
    if (p == null) { delete merged[id]; continue; }
    merged[id] = { team: String(p.team) };
  }
  const live = Object.fromEntries(Object.entries(merged).filter(([id]) => games.some((g) => g.id === id)));
  const err = B.validatePickSet(live, games);
  if (err) return fail(res, 400, err);
  await store.set(K.picks(b.coach), live);
  return send(res, 200, { ok: true, picks: live, skipped });
}
