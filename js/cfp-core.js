// College Football Playoff bracket logic, shared by the browser and the API.
// Teams are identified by seed number (1-12). Games are identified by id.

export const POINTS = { R1: 100, QF: 200, SF: 400, NC: 800 };

export const ROUNDS = [
  { key: 'R1', label: 'First Round', sub: 'Seeds 5-12 play. Seeds 1-4 have a bye.' },
  { key: 'QF', label: 'Quarterfinals', sub: 'Seeds 1-4 join the bracket.' },
  { key: 'SF', label: 'Semifinals', sub: '' },
  { key: 'NC', label: 'National Championship', sub: '' },
];

// Each slot is either { seed } (fixed) or { from: gameId } (winner of that game).
export const GAMES = [
  { id: 'r1a', round: 'R1', a: { seed: 5 }, b: { seed: 12 } },
  { id: 'r1b', round: 'R1', a: { seed: 6 }, b: { seed: 11 } },
  { id: 'r1c', round: 'R1', a: { seed: 7 }, b: { seed: 10 } },
  { id: 'r1d', round: 'R1', a: { seed: 8 }, b: { seed: 9 } },
  { id: 'q1', round: 'QF', a: { seed: 1 }, b: { from: 'r1d' } },
  { id: 'q2', round: 'QF', a: { seed: 4 }, b: { from: 'r1a' } },
  { id: 'q3', round: 'QF', a: { seed: 2 }, b: { from: 'r1c' } },
  { id: 'q4', round: 'QF', a: { seed: 3 }, b: { from: 'r1b' } },
  { id: 's1', round: 'SF', a: { from: 'q1' }, b: { from: 'q2' } },
  { id: 's2', round: 'SF', a: { from: 'q3' }, b: { from: 'q4' } },
  { id: 'nc', round: 'NC', a: { from: 's1' }, b: { from: 's2' } },
];
export const GAME_IDS = GAMES.map((g) => g.id);
export const gameById = (id) => GAMES.find((g) => g.id === id);
export const pointsFor = (game, points = POINTS) => points[game.round];
export const MAX_POINTS = (points = POINTS) => GAMES.reduce((n, g) => n + pointsFor(g, points), 0);

const slotTeam = (slot, winners) => (slot.seed != null ? slot.seed : winners[slot.from] ?? null);

// The two teams in a game given a map of winners so far { gameId: seed }.
export function participants(game, winners) {
  return [slotTeam(game.a, winners), slotTeam(game.b, winners)];
}

// Returns an error string, or null when a full set of picks is consistent.
export function validatePicks(picks) {
  if (!picks || typeof picks !== 'object') return 'Missing picks';
  for (const g of GAMES) {
    const [a, b] = participants(g, picks);
    const p = picks[g.id];
    if (p == null) return `Pick every game (missing ${g.id})`;
    if (p !== a && p !== b) return `Pick for ${g.id} is not in that game`;
  }
  return null;
}

// Drops any pick that no longer fits (after an earlier pick changed).
export function cleanPicks(picks) {
  const out = {};
  for (const g of GAMES) {
    const [a, b] = participants(g, out);
    const p = picks[g.id];
    if (p != null && (p === a || p === b)) out[g.id] = p;
  }
  return out;
}

// Score one bracket against actual results { gameId: seed }.
// earned: points already won. possible: points still reachable. status per game.
export function scoreBracket(picks, results, points = POINTS) {
  const lost = new Set();
  for (const g of GAMES) {
    const w = results[g.id];
    if (w == null) continue;
    const [a, b] = participants(g, results);
    if (a != null && a !== w) lost.add(a);
    if (b != null && b !== w) lost.add(b);
  }
  let earned = 0, possible = 0, correct = 0, decided = 0;
  const status = {};
  for (const g of GAMES) {
    const pick = picks[g.id];
    const pts = pointsFor(g, points);
    if (results[g.id] != null) {
      decided++;
      if (pick === results[g.id]) { earned += pts; correct++; status[g.id] = 'right'; }
      else status[g.id] = 'wrong';
    } else if (pick != null && !lost.has(pick)) {
      possible += pts; status[g.id] = 'alive';
    } else status[g.id] = 'dead';
  }
  return { earned, possible, max: earned + possible, correct, decided, status };
}

export function newCode() { return String(Math.floor(1000 + Math.random() * 9000)); }
