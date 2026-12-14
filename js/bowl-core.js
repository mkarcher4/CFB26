// Bowl pick'em logic shared by the browser and the API.
// Pick'em against the spread: each coach picks a side ATS (against the spread) for every game.
// The line is frozen at kickoff. A correct pick earns POINTS_PER_GAME points; a push earns nothing.

export const POINTS_PER_GAME = 100;

const clean = (s) => String(s || '').replace(/\s+presented by.*$/i, '').replace(/\s+/g, ' ').trim();
const UNKNOWN = /\b(tbd|tba|to be determined|winner of|loser of)\b/i;

// Turn ESPN scoreboard events into bowl games. CFP games are skipped (those are the Bracket tab).
// isCfpTeamPair(nameA, nameB) lets the caller also drop games between two bracket-field teams.
export function parseBowlEvents(events, isCfpTeamPair = () => false) {
  const games = [];
  for (const ev of events || []) {
    const comp = ev.competitions && ev.competitions[0];
    if (!comp || !ev.id || !ev.date) continue;
    const cs = comp.competitors || [];
    if (cs.length !== 2) continue;
    const headline = clean((ev.notes && ev.notes[0] && ev.notes[0].headline) || (comp.notes && comp.notes[0] && comp.notes[0].headline) || ev.name || ev.shortName);
    const probe = `${headline} ${ev.name || ''}`;
    if (/college football playoff|\bcfp\b|national championship/i.test(probe)) continue;
    const seasonType = ev.season && ev.season.type;
    if (seasonType != null && Number(seasonType) !== 3) continue;
    const type = (comp.status || ev.status || {}).type || {};
    const teams = cs.map((c) => {
      const t = c.team || {};
      const name = t.location || t.shortDisplayName || t.displayName || '';
      const known = !!t.id && !!name && !UNKNOWN.test(`${t.displayName || ''} ${name}`);
      return { id: known ? String(t.id) : null, name: known ? name : 'TBD', abbr: t.abbreviation || '', score: c.score != null && c.score !== '' ? Number(c.score) : null, winner: c.winner === true, home: c.homeAway === 'home' };
    });
    if (teams[0].id && teams[1].id && isCfpTeamPair(teams[0].name, teams[1].name)) continue;
    const win = teams.find((t) => t.winner);
    games.push({
      id: String(ev.id),
      name: headline || 'Bowl game',
      date: new Date(ev.date).toISOString(),
      venue: (comp.venue && comp.venue.fullName) || '',
      city: comp.venue && comp.venue.address ? [comp.venue.address.city, comp.venue.address.state].filter(Boolean).join(', ') : '',
      tv: ((comp.broadcasts || []).flatMap((b) => b.names || [])[0]) || '',
      state: type.state || (type.completed ? 'post' : 'pre'), // pre | in | post
      completed: !!type.completed,
      void: /cancel|postpon/i.test(type.name || '') ,
      teams: teams.map(({ winner, ...t }) => t),
      winner: win ? win.id : null,
      odds: parseOdds(comp, teams),
    });
  }
  games.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return games;
}

// Betting line from the ESPN scoreboard (comp.odds). spread is the favorite's number, e.g. 7.5 means "favored by 7.5".
export function parseOdds(comp, teams) {
  const o = comp && Array.isArray(comp.odds) && comp.odds[0];
  if (!o) return null;
  const ou = o.overUnder != null && o.overUnder !== '' ? Number(o.overUnder) : null;
  let fav = null, spread = null;
  const det = String(o.details || '').trim();
  if (/^(even|pk|pick'?em?)$/i.test(det)) spread = 0;
  else {
    const m = det.match(/^(.+?)\s+([+-]\d+(?:\.\d+)?)$/);
    if (m) {
      const key = m[1].trim().toLowerCase();
      const t = teams.find((x) => x.id && (x.abbr.toLowerCase() === key || x.name.toLowerCase() === key));
      if (t && Number(m[2]) < 0) { fav = t.id; spread = Math.abs(Number(m[2])); }
    }
  }
  if (spread == null && o.spread != null && !Number.isNaN(Number(o.spread))) {
    const side = (o.homeTeamOdds && o.homeTeamOdds.favorite) ? 'home' : (o.awayTeamOdds && o.awayTeamOdds.favorite) ? 'away' : null;
    const t = side && teams.find((x) => x.home === (side === 'home'));
    if (t && t.id) { fav = t.id; spread = Math.abs(Number(o.spread)); }
  }
  if (spread == null && ou == null) return null;
  return { fav, spread, ou: Number.isFinite(ou) ? ou : null, provider: (o.provider && o.provider.name) || '' };
}

export const gameReady = (g) => !!(g.teams[0].id && g.teams[1].id);
// Locked once kickoff time has passed or ESPN says it has started.
export const isLocked = (g, now = Date.now()) => now >= Date.parse(g.date) || g.state !== 'pre';
// Settle one game against its locked line. Returns { winner, push, mode } where mode is 'ats' (against the
// spread) or 'su' (straight up, used only when no line was ever captured). winner/push are null until final.
export function settle(g) {
  if (!g.completed || g.void) return { winner: null, push: false, mode: null };
  if (g.override) return { winner: g.override, push: false, mode: 'ats' };
  const ln = g.line;
  if (!ln || ln.spread == null || (ln.spread > 0 && !ln.fav)) return { winner: g.winner || null, push: false, mode: 'su' };
  if (ln.spread === 0) return { winner: g.winner || null, push: false, mode: 'ats' };
  const fav = g.teams.find((t) => t.id === ln.fav), dog = g.teams.find((t) => t.id && t.id !== ln.fav);
  if (!fav || !dog || fav.score == null || dog.score == null) return { winner: null, push: false, mode: 'ats' };
  const d = fav.score - dog.score - ln.spread;
  if (d === 0) return { winner: null, push: true, mode: 'ats' };
  return { winner: d > 0 ? fav.id : dog.id, push: false, mode: 'ats' };
}
export const isDecided = (g) => g.completed && !g.void && (!!g.atsWinner || !!g.push);

// Validate a coach's pick set. picks: { gameId: { team } }. Returns an error string or null.
export function validatePickSet(picks, games) {
  for (const [id, p] of Object.entries(picks)) {
    const g = games.find((x) => x.id === id);
    if (!g) return `Unknown game ${id}`;
    if (!gameReady(g)) return `${g.name} does not have both teams yet`;
    if (!p || !g.teams.some((t) => t.id === p.team)) return `Pick for ${g.name} is not in that game`;
  }
  return null;
}

// Score one coach. earned: points locked in. possible: points still reachable.
export function scoreCoach(picks, games) {
  let earned = 0, possible = 0, right = 0, wrong = 0, push = 0;
  for (const g of games) {
    const p = picks[g.id]; if (!p) continue;
    if (g.void) continue;
    if (isDecided(g)) { if (g.push) push++; else if (p.team === g.atsWinner) { earned += POINTS_PER_GAME; right++; } else wrong++; }
    else possible += POINTS_PER_GAME;
  }
  return { earned, possible, max: earned + possible, right, wrong, push };
}
