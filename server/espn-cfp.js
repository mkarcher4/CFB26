// Pulls final College Football Playoff scores from ESPN and turns them into bracket results.
import * as C from '../js/cfp-core.js';

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ()]/g, '').replace(/\s+/g, ' ').trim();

// Does an ESPN competitor match a bracket team name?
export function teamMatches(team, name) {
  const n = norm(name); if (!n || !team) return false;
  const loc = norm(team.location), disp = norm(team.displayName), short = norm(team.shortDisplayName), ab = norm(team.abbreviation);
  return loc === n || short === n || ab === n || disp === n || disp.startsWith(n + ' ');
}

// events: ESPN scoreboard events. field: [{seed,name}]. results: current { game: seed }.
// Returns { results, titleTotal, changed }. Only fills games whose two teams are known and which are final.
export function resultsFromEvents(events, field, results = {}) {
  const out = { ...results };
  let changed = false, titleTotal = null;
  const nameOf = (seed) => (field.find((t) => t.seed === seed) || {}).name;
  const finals = [];
  for (const ev of events || []) {
    const comp = ev.competitions && ev.competitions[0];
    if (!comp || !(comp.status || ev.status || {}).type || !(comp.status || ev.status).type.completed) continue;
    const cs = comp.competitors || [];
    if (cs.length !== 2) continue;
    finals.push(cs);
  }
  for (const g of C.GAMES) { // rounds are listed in order, so earlier winners are known first
    if (out[g.id] != null) continue;
    const [a, b] = C.participants(g, out);
    if (a == null || b == null) continue;
    const ca = nameOf(a), cb = nameOf(b);
    const hit = finals.find((cs) => cs.some((c) => teamMatches(c.team, ca)) && cs.some((c) => teamMatches(c.team, cb)));
    if (!hit) continue;
    const win = hit.find((c) => c.winner === true) || [...hit].sort((x, y) => Number(y.score) - Number(x.score))[0];
    const seed = teamMatches(win.team, ca) ? a : b;
    out[g.id] = seed; changed = true;
    if (g.id === 'nc') titleTotal = hit.reduce((n, c) => n + Number(c.score || 0), 0);
  }
  return { results: out, titleTotal, changed };
}

// ESPN rejects the long dates= range with HTTP 400, so use the same postseason query the schedule fetcher uses
// (seasontype=3, week=1...) and merge the weeks it returns.
export async function fetchPlayoffEvents() {
  const seen = new Map(); let firstErr = null;
  for (const week of [1, 2, 3, 4]) {
    const url = `https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?groups=80&week=${week}&seasontype=3&year=2026&limit=100`;
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) throw new Error(`ESPN ${res.status}`);
      for (const ev of (await res.json()).events || []) seen.set(ev.id, ev);
    } catch (e) { if (week === 1) firstErr = e; } finally { clearTimeout(t); }
    if (week === 1 && firstErr) throw firstErr;
  }
  return [...seen.values()];
}
