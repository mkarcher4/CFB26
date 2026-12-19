// Bracket tab: pick the 12-team College Football Playoff, 1 submission per coach.
// Classic script; shares globals (PEOPLE, commissionerUnlocked, COMMISSIONER_PIN) with index.html.
const BR = { C: null, state: null, tab: 'mine', coach: '', code: '', stage: 'pick', submission: null, draft: {}, tb: '', confirming: false, msg: '', busy: false, open: null, codes: null, error: '' };
const brEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function brApi(body) {
  const res = await fetch('/api/cfp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let j = {}; try { j = await res.json(); } catch {}
  if (!res.ok) throw new Error(j.error || `Request failed (${res.status})`);
  return j;
}
let brLastIngest = 0;
// If the server could not reach ESPN, a signed-in browser fetches it and hands it over.
async function brIngestIfNeeded() {
  const st = BR.state;
  if (!st || !st.needsClientSync || Date.now() - brLastIngest < 120000) return;
  const auth = commissionerUnlocked ? { pin: COMMISSIONER_PIN } : (BR.verified ? { coach: BR.coach, code: BR.code } : null);
  if (!auth) return;
  brLastIngest = Date.now();
  try {
    const { fetchPostseasonEvents } = await import('/js/espn-feed.js');
    await brApi({ action: 'ingest', ...auth, events: await fetchPostseasonEvents('20261215') });
    const res = await fetch('/api/cfp', { cache: 'no-store' }); if (res.ok) BR.state = await res.json();
  } catch (e) { /* leave the manual override available */ }
}
async function brLoad() {
  if (!BR.C) BR.C = await import('/js/cfp-core.js');
  try {
    const res = await fetch('/api/cfp', { cache: 'no-store' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { BR.error = j.error || `Could not load the bracket (${res.status})`; BR.state = null; }
    else { BR.state = j; BR.error = ''; await brIngestIfNeeded(); }
  } catch (e) { BR.error = 'Could not reach the bracket service.'; BR.state = null; }
}
// ---------- team logos (ESPN, fetched in the browser and cached) ----------
const BRL = { map: null, tried: false };
const brNorm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9 ()]/g, '').replace(/\s+/g, ' ').trim();
async function brLoadLogos() {
  if (BRL.tried) return; BRL.tried = true;
  try {
    const c = JSON.parse(localStorage.getItem('cfb26-logos2') || 'null');
    if (c && Date.now() - c.t < 7 * 864e5 && c.list && c.list.length) { BRL.map = c.list; return; }
  } catch {}
  const base = 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/';
  const urls = [base + 'teams?limit=1000', base + 'teams?groups=80&limit=500'];
  const found = {};
  for (const u of urls) {
    try {
      const res = await fetch(u);
      if (!res.ok) { BRL.err = `ESPN ${res.status}`; continue; }
      const j = await res.json();
      const raw = [];
      const walk = (n) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(walk); if (n.team && typeof n.team === 'object' && (n.team.location || n.team.displayName)) raw.push(n.team); else Object.values(n).forEach(walk); };
      walk(j);
      raw.forEach((t) => {
        const href = (t.logos && t.logos[0] && t.logos[0].href) || t.logo || (t.id ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${t.id}.png` : '');
        if (!href) return;
        found[t.id || t.displayName] = { logo: href.replace('http://', 'https://'), keys: [t.location, t.shortDisplayName, t.abbreviation, t.displayName, t.name].map(brNorm).filter(Boolean) };
      });
      if (Object.keys(found).length) break;
      BRL.err = 'ESPN returned no teams';
    } catch (e) { BRL.err = 'browser could not reach ESPN'; }
  }
  const list = Object.values(found);
  if (list.length) { BRL.map = list; BRL.err = ''; try { localStorage.setItem('cfb26-logos2', JSON.stringify({ t: Date.now(), list })); } catch {} }
  if (BR.state) brDraw();
}
// ESPN team ids for the usual playoff contenders. Used first, so common teams never depend on name matching.
const BR_IDS = { 'alabama':333,'arizona':12,'arizona state':9,'arkansas':8,'army':349,'auburn':2,'baylor':239,'boise state':68,'boston college':103,'byu':252,'brigham young':252,'california':25,'cincinnati':2132,'clemson':228,'colorado':38,'duke':150,'florida':57,'florida state':52,'fresno state':278,'georgia':61,'georgia tech':59,'houston':248,'illinois':356,'indiana':84,'iowa':2294,'iowa state':66,'james madison':256,'kansas':2305,'kansas state':2306,'kentucky':96,'liberty':2335,'louisiana':309,'louisville':97,'lsu':99,'maryland':120,'memphis':235,'miami':2390,'miami fl':2390,'miami florida':2390,'miami hurricanes':2390,'michigan':130,'michigan state':127,'minnesota':135,'mississippi state':344,'missouri':142,'navy':2426,'nc state':152,'nebraska':158,'north carolina':153,'north texas':249,'northwestern':77,'notre dame':87,'ohio state':194,'oklahoma':201,'oklahoma state':197,'ole miss':145,'mississippi':145,'oregon':2483,'oregon state':204,'penn state':213,'pittsburgh':221,'pitt':221,'purdue':2509,'rutgers':164,'san diego state':21,'smu':2567,'south carolina':2579,'south florida':58,'stanford':24,'syracuse':183,'tcu':2628,'tennessee':2633,'texas':251,'texas a&m':245,'texas am':245,'texas tech':2641,'toledo':2649,'troy':2653,'tulane':2655,'ucf':2116,'ucla':26,'usc':30,'utah':254,'vanderbilt':238,'virginia':258,'virginia tech':259,'wake forest':154,'washington':264,'washington state':265,'west virginia':277,'wisconsin':275 };
// ---------- where each game is played (2026-27 CFP) ----------
const BR_CAMPUS = { 'texas':'Texas Memorial Stadium, Austin','tennessee':'Neyland Stadium, Knoxville','miami':'Hard Rock Stadium, Miami Gardens','miami fl':'Hard Rock Stadium, Miami Gardens','byu':'LaVell Edwards Stadium, Provo','georgia':'Sanford Stadium, Athens','utah':'Rice-Eccles Stadium, Salt Lake City','notre dame':'Notre Dame Stadium, South Bend','wake forest':'Allegacy Federal Credit Union Stadium, Winston-Salem','indiana':'Memorial Stadium, Bloomington','texas tech':'Jones AT&T Stadium, Lubbock','iowa':'Kinnick Stadium, Iowa City','boise state':'Albertsons Stadium, Boise' };
const BR_SITES = {
  q1: ['Peach Bowl · Jan 1 · 4 PM', 'Mercedes-Benz Stadium, Atlanta'],
  q2: ['Rose Bowl · Jan 1 · 8 PM', 'Rose Bowl, Pasadena'],
  q3: ['Fiesta Bowl · Dec 30 · 7:30 PM', 'State Farm Stadium, Glendale'],
  q4: ['Cotton Bowl · Jan 1 · Noon', 'AT&T Stadium, Arlington'],
  s1: ['Orange Bowl · Jan 14 · 7:30 PM', 'Hard Rock Stadium, Miami Gardens'],
  s2: ['Sugar Bowl · Jan 15 · 7:30 PM', 'Caesars Superdome, New Orleans'],
  nc: ['Jan 25 · 7:30 PM', 'Allegiant Stadium, Las Vegas'],
};
const BR_R1_TIMES = { r1d: 'Fri Dec 18 · 8 PM', r1b: 'Sat Dec 19 · Noon', r1a: 'Sat Dec 19 · 3:30 PM', r1c: 'Sat Dec 19 · 7:30 PM' };
function brVenueHtml(g) {
  let a, b;
  if (g.round === 'R1') {
    const host = brNorm(brTeam(Math.min(g.a.seed, g.b.seed))).replace(/[()]/g, '');
    a = BR_R1_TIMES[g.id] || 'Dec 18-19'; b = BR_CAMPUS[host] || `Campus of the No. ${Math.min(g.a.seed, g.b.seed)} seed`;
  } else if (BR_SITES[g.id]) [a, b] = BR_SITES[g.id];
  else return '';
  return `<div class="bk-venue"><b>${a}</b><span>${b}</span></div>`;
}
const brImg = (src) => `<img class="bk-logo" src="${src}" alt="" loading="lazy" onerror="this.remove()">`;
function brLogo(name) {
  let n = brNorm(name); if (!n) return '';
  const plain = n.replace(/\s*\(fl\)$/, ' fl').replace(/\s*\(florida\)$/, ' fl').replace(/[()]/g, '').replace(/^the /, '').replace(/^university of /, '').trim();
  const id = BR_IDS[plain] || BR_IDS[n];
  if (id) return brImg(`https://a.espncdn.com/i/teamlogos/ncaa/500/${id}.png`);
  if (!BRL.map) return '';
  const hit = BRL.map.find((x) => x.keys[0] === n || x.keys[1] === n || x.keys[3] === n) || BRL.map.find((x) => x.keys.includes(n) || x.keys.includes(plain))
    || BRL.map.find((x) => x.keys.some((k) => k.length > 3 && n.startsWith(k + ' ')));
  return hit ? brImg(hit.logo) : '';
}
const brTeam = (seed) => {
  if (seed == null) return null;
  const t = BR.state && BR.state.config.field.find((x) => x.seed === seed);
  return t ? t.name : `Seed ${seed}`;
};
const brDraftKey = () => `cfb26-bracket-draft-${BR.coach}`;
function brSaveDraft() { try { localStorage.setItem(brDraftKey(), JSON.stringify({ picks: BR.draft, tb: BR.tb })); } catch {} }
function brLoadDraft() {
  BR.draft = {}; BR.tb = '';
  try { const d = JSON.parse(localStorage.getItem(brDraftKey()) || 'null'); if (d) { BR.draft = BR.C.cleanPicks(d.picks || {}); BR.tb = d.tb ?? ''; } } catch {}
}

// ---------- rendering helpers ----------
function brGameLabel(g) {
  const names = { r1a: '5 vs 12', r1b: '6 vs 11', r1c: '7 vs 10', r1d: '8 vs 9' };
  return names[g.id] || '';
}
// Read-only view of one bracket. picks: {game: seed}; status: per-game from scoreBracket (optional).
function brBracketHtml(picks, status, points) {
  const C = BR.C; let h = '';
  C.ROUNDS.forEach((r) => {
    h += `<div class="br-round"><div class="br-round-h"><span>${r.label}</span><span class="br-pts">${points[r.key]} pts each</span></div>`;
    C.GAMES.filter((g) => g.round === r.key).forEach((g) => {
      const [a, b] = C.participants(g, picks);
      const st = status ? status[g.id] : '';
      const pick = picks[g.id];
      const side = (s) => s == null ? `<div class="br-team empty">TBD</div>`
        : `<div class="br-team ${pick === s ? 'picked ' + (st || '') : ''}"><span class="br-seed">${s}</span>${brEsc(brTeam(s))}</div>`;
      const badge = st === 'right' ? `<span class="br-badge ok">+${points[r.key]}</span>` : st === 'wrong' ? `<span class="br-badge bad">&#10005;</span>`
        : st === 'dead' ? `<span class="br-badge dead">out</span>` : st === 'alive' ? `<span class="br-badge pend">pending</span>` : '';
      h += `<div class="br-game">${side(a)}${side(b)}${badge}</div>`;
    });
    h += '</div>';
  });
  return h;
}
function brScoreFor(sub) { return BR.C.scoreBracket(sub.picks, BR.state.results, BR.state.config.points || BR.C.POINTS); }
const brPoints = () => (BR.state && BR.state.config.points) || BR.C.POINTS;

function brStandingsRows() {
  const st = BR.state, C = BR.C; const tot = st.config.titleTotal;
  const rows = [...PEOPLE, ...(st.guests || [])].map((p) => {
    const sub = st.subs[p]; const has = !!st.submitted[p];
    const sc = sub ? brScoreFor(sub) : null;
    return { p, has, sub, sc };
  });
  rows.sort((a, b) => {
    if (!a.sc || !b.sc) return (b.sc ? 1 : 0) - (a.sc ? 1 : 0) || (b.has - a.has);
    if (b.sc.earned !== a.sc.earned) return b.sc.earned - a.sc.earned;
    if (tot != null && a.sub.tiebreaker != null && b.sub.tiebreaker != null) {
      const d = Math.abs(a.sub.tiebreaker - tot) - Math.abs(b.sub.tiebreaker - tot);
      if (d) return d;
    }
    return b.sc.possible - a.sc.possible;
  });
  return rows;
}

// ---------- main render ----------
async function brSignIn(coach, pin) {
  const j = await brApi({ action: 'verify', coach, code: pin });
  BR.coach = coach; BR.code = pin; BR.verified = true; BR.submission = j.submission; brLoadDraft(); BR.msg = '';
}
async function renderBracket() {
  if (!BR.verified) { const a = PinAuth.saved(); if (a) { try { await brSignIn(a.coach, a.pin); } catch { PinAuth.clear(); } } }
  const el = document.getElementById('bracketView');
  if (!BR.C || !BR.state) { el.innerHTML = '<div class="br-note">Loading bracket&hellip;</div>'; await brLoad(); }
  brDraw();
  brLoadLogos();
}
function brDraw() {
  const el = document.getElementById('bracketView');
  if (BR.error || !BR.state) {
    el.innerHTML = `<div class="card br-card"><div class="br-h">Bracket</div><p class="br-note">${brEsc(BR.error || 'Not available.')}</p><button class="br-btn" id="brRetry">Try again</button></div>`;
    document.getElementById('brRetry').onclick = async () => { await brLoad(); brDraw(); };
    return;
  }
  const st = BR.state, cfg = st.config;
  if (!commissionerUnlocked && BR.tab === 'admin') BR.tab = 'mine';
  const tabs = [['mine', 'My Bracket'], ['standings', 'Standings'], ['official', 'Results']];
  if (commissionerUnlocked) tabs.push(['admin', 'Commissioner']);
  let h = `<div class="br-tabs">${tabs.map(([k, l]) => `<button class="${BR.tab === k ? 'active' : ''}" data-brtab="${k}">${l}</button>`).join('')}<button class="br-refresh" id="brRefresh" title="Refresh">&#8635;</button></div>`;
  const lockTxt = st.lockAt ? brEsc(new Date(st.lockAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })) : 'the first kickoff';
  const modeNote = st.closed ? `<div class="br-banner locked"><b>Picks are closed.</b> Brackets locked at the first kickoff, and everyone's bracket is now visible in Standings.</div>`
    : cfg.mode === 'practice'
    ? `<div class="br-banner practice"><b>Practice mode.</b> The field below is a mock based on the Dec. 1 committee rankings. All practice brackets will be cleared when the official field is posted. Picks lock ${lockTxt}.</div>`
    : `<div class="br-banner open"><b>Picks are open.</b> One submission per coach; you can edit it with your PIN until the bracket locks at the first kickoff (${lockTxt}). Everyone's brackets are revealed then.</div>`;
  h += modeNote;
  if (BR.msg) h += `<div class="br-msg">${brEsc(BR.msg)}</div>`;
  if (BR.tab === 'mine') h += brMineHtml();
  else if (BR.tab === 'standings') h += brStandingsHtml();
  else if (BR.tab === 'official') h += brOfficialHtml();
  else h += brAdminHtml();
  el.innerHTML = h;
  brWire(el);
}

function brMineHtml() {
  const st = BR.state, C = BR.C, cfg = st.config;
  if (!BR.verified) return PinAuth.html('br', BR, 'Choose your name to make or view your bracket. You can edit your bracket with your PIN until picks close.');
  if (BR.submission && !BR.editing) {
    const sc = brScoreFor(BR.submission);
    return `<div class="card br-card"><div class="br-h">${brEsc(BR.coach)}'s bracket <span class="br-lock">submitted</span></div>
      <div class="br-sum"><div><b>${sc.earned}</b><span>points</span></div><div><b>${sc.possible}</b><span>possible</span></div><div><b>${sc.max}</b><span>max</span></div></div>
      <p class="br-note">${BR.submission.editedAt ? 'Last edited' : 'Submitted'} ${brEsc(new Date(BR.submission.editedAt || BR.submission.ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}. Tiebreaker (title game total points): ${BR.submission.tiebreaker ?? 'none'}.</p>
      ${brBracketGraphic(BR.submission.picks, { mode: 'view', status: sc.status, points: brPoints(), champLabel: 'Your champion' })}<p class="br-note">${brNote()}</p>
      ${st.closed ? '' : `<button class="br-btn primary" id="brEdit">Edit my bracket</button> `}<button class="br-btn" id="brSignOut">Not you? Switch coach</button></div>`;
  }
  if (st.closed) return `<div class="card br-card"><div class="br-h">Picks are closed</div><p class="br-note">You did not submit a bracket before picks closed.</p><button class="br-btn" id="brSignOut">Switch coach</button></div>`;
  // pick UI
  const picked = Object.keys(BR.draft).length;
  let h = `<div class="card br-card"><div class="br-h">${brEsc(BR.coach)}: ${BR.editing ? 'edit your bracket' : 'pick your bracket'} <span class="br-lock">${picked}/11</span></div>
    <p class="br-note">Tap a team to advance it into the next round. Points per correct pick: ${C.ROUNDS.map((r) => r.label.replace('National ', '') + ' ' + brPoints()[r.key]).join(', ')}. Max ${C.MAX_POINTS(brPoints())}.</p>`;
  h += brBracketGraphic(BR.draft, { mode: 'pick', points: brPoints(), champLabel: 'Your champion' }) + `<p class="br-note">${brNote()}</p>`;
  h += `<div class="br-round"><div class="br-round-h"><span>Tiebreaker</span></div>
    <label class="br-note" for="brTb">Total combined points scored in the National Championship game (used only to break ties).</label>
    <input class="br-input" id="brTb" inputmode="numeric" placeholder="e.g. 52" value="${brEsc(BR.tb)}"></div>`;
  if (BR.confirming) {
    h += `<div class="br-banner locked"><b>${BR.editing ? 'Save changes?' : 'Submit bracket?'}</b> ${BR.editing ? 'This replaces your current bracket.' : 'You can still edit it later with your PIN until picks close.'}</div>
      <button class="br-btn primary" id="brConfirm" ${BR.busy ? 'disabled' : ''}>${BR.editing ? 'Yes, save my changes' : 'Yes, submit my bracket'}</button> <button class="br-btn" id="brCancel">Go back</button>`;
  } else {
    h += `<button class="br-btn primary" id="brSubmit" ${picked < 11 ? 'disabled' : ''}>${BR.editing ? 'Review &amp; save' : 'Review &amp; submit'}</button> ${BR.editing ? '<button class="br-btn" id="brEditCancel">Cancel edit</button>' : '<button class="br-btn" id="brSignOut">Switch coach</button>'}`;
    if (cfg.mode === 'practice') h += `<p class="br-note">Practice mode: submitting now is a test run and will be cleared when the official bracket is set.</p>`;
  }
  return h + '</div>';
}

// Pick breakdown: share of submitted brackets that picked each team to win each game / advance each round.
function brPickBreakdownHtml() {
  const st = BR.state, C = BR.C;
  const subs = Object.values(st.subs).filter((x) => x && x.picks);
  const n = subs.length;
  if (!n) return '';
  const pct = (k) => Math.round((k / n) * 100);
  const nm = (seed) => brTeam(seed);
  const ROUND_NAME = { R1: 'First Round', QF: 'Quarterfinals', SF: 'Semifinals', NC: 'Championship' };
  let h = `<div class="card br-card"><div class="br-h">Pick breakdown</div><p class="br-note">Share of the ${n} submitted brackets that picked each team to win the game. Winners turn green once a game is final.</p>`;
  for (const rd of C.ROUNDS) {
    h += `<div class="br-sub">${ROUND_NAME[rd.key]}</div>`;
    for (const g of C.GAMES.filter((x) => x.round === rd.key)) {
      const counts = {};
      subs.forEach((sb) => { const w = Number(sb.picks[g.id]); counts[w] = (counts[w] || 0) + 1; });
      const res = st.results[g.id];
      const teams = Object.keys(counts).map(Number).sort((a, b) => counts[b] - counts[a] || a - b);
      h += `<div class="br-pb">` + teams.map((sd) => {
        const p = pct(counts[sd]);
        return `<div class="br-pbrow${res === sd ? ' won' : ''}${res != null && res !== sd ? ' lost' : ''}"><span class="br-pbn"><span class="faint">${sd}</span> ${brEsc(nm(sd))}</span><span class="br-pbbar"><i style="width:${p}%"></i></span><span class="br-pbp">${p}%</span></div>`;
      }).join('') + `</div>`;
    }
  }
  const cols = [['R1', 'Win R1'], ['QF', 'Win QF'], ['SF', 'Win SF'], ['NC', 'Champion']];
  const adv = {};
  C.GAMES.forEach((g) => subs.forEach((sb) => { const w = Number(sb.picks[g.id]); (adv[w] = adv[w] || {}); adv[w][g.round] = (adv[w][g.round] || 0) + 1; }));
  const score = (sd) => cols.slice().reverse().map((c) => (adv[sd] || {})[c[0]] || 0);
  const seeds = st.config.field.map((t) => t.seed).sort((a, b) => { const x = score(a), y = score(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return y[i] - x[i]; return a - b; });
  h += `<div class="br-sub">Who advances</div><div class="table-scroll"><table class="data-table br-table"><thead><tr><th>Team</th>${cols.map((c) => `<th class="num">${c[1]}</th>`).join('')}</tr></thead><tbody>`;
  seeds.forEach((sd) => {
    const a = adv[sd] || {};
    h += `<tr><td><span class="faint">${sd}</span> ${brEsc(nm(sd))}</td>${cols.map((c) => `<td class="num">${a[c[0]] ? pct(a[c[0]]) + '%' : '&ndash;'}</td>`).join('')}</tr>`;
  });
  return h + `</tbody></table></div></div>`;
}

function brStandingsHtml() {
  const st = BR.state, rows = brStandingsRows(), reveal = Object.keys(st.subs).length > 0 || st.closed || st.config.mode !== 'open';
  const anyDecided = Object.keys(st.results).length > 0;
  let h = `<div class="card br-card"><div class="br-h">Bracket standings</div>`;
  if (!reveal) {
    h += `<p class="br-note">Picks are hidden until the bracket locks at the first kickoff, then everyone's bracket is revealed. Here is who has submitted:</p>`;
    h += [...PEOPLE, ...(st.guests || [])].map((p) => `<div class="br-row"><span>${p}${(st.guests || []).includes(p) ? ' <span class="faint">(guest)</span>' : ''}</span><span class="${st.submitted[p] ? 'ok' : 'faint'}">${st.submitted[p] ? 'Submitted' : 'Not yet'}</span></div>`).join('');
    return h + '</div>';
  }
  h += `<div class="table-scroll"><table class="data-table br-table"><thead><tr><th>#</th><th>Coach</th><th class="num">Points</th><th class="num">Possible</th><th class="num">Max</th></tr></thead><tbody>`;
  let rank = 0, prev = null;
  rows.forEach((r, i) => {
    if (r.sc) { const key = r.sc.earned + '|' + r.sc.possible; if (key !== prev) { rank = i + 1; prev = key; } }
    const open = BR.open === r.p;
    h += `<tr class="${r.sc ? 'br-click' : ''}${open ? ' br-open' : ''}" data-brrow="${r.p}"><td>${r.sc ? rank : '&ndash;'}</td><td>${r.p}${(BR.state.guests || []).includes(r.p) ? ' <span class="faint">(guest)</span>' : ''}${r.sc ? '' : ' <span class="faint">(no bracket)</span>'}</td>`
      + (r.sc ? `<td class="num pos">${r.sc.earned}</td><td class="num">${r.sc.possible}</td><td class="num">${r.sc.max}</td>` : `<td class="num">&ndash;</td><td class="num">&ndash;</td><td class="num">&ndash;</td>`) + '</tr>';
  });
  h += `</tbody></table></div>`;
  const sel = BR.open && rows.find((r) => r.p === BR.open && r.sc);
  if (sel) h += `<div class="br-sel"><div class="br-h">${brEsc(sel.p)}'s bracket</div>${brBracketHtml(sel.sub.picks, sel.sc.status, brPoints())}<div class="br-note">Tiebreaker: ${sel.sub.tiebreaker ?? 'none'}</div></div>`;
  h += `<p class="br-note">${anyDecided ? '' : 'No games have been played yet. '}Possible = points still reachable from picks whose team is alive. Tap a coach to see their bracket. Ties are broken by the title game total, then by points possible.</p></div>`;
  return h + brPickBreakdownHtml();
}

// A real 12-team bracket: First Round -> Quarterfinals -> Semifinals -> Championship, with connector lines.
// Draws the 12-team bracket. winners: {game: seed}. opts: { mode: 'results' | 'pick' | 'view', status, champLabel }
//  results: official results (won/lost); pick: tappable draft picks; view: a submitted bracket with per-pick status.
function brBracketGraphic(winners, opts = {}) {
  const C = BR.C, mode = opts.mode || 'results', status = opts.status || {};
  const team = (seed, g, side) => {
    if (seed == null) {
      const slot = side === 0 ? g.a : g.b;
      const feeder = slot.from ? C.gameById(slot.from) : null;
      const lbl = feeder && feeder.round === 'R1' ? `Winner ${feeder.a.seed}/${feeder.b.seed}` : 'TBD';
      return `<div class="bk-team tbd"><span class="bk-seed">&ndash;</span><span class="bk-name">${lbl}</span></div>`;
    }
    const bye = g.round === 'QF' && side === 0 ? '<span class="bk-bye">BYE</span>' : '';
    const inner = `<span class="bk-seed">${seed}</span>${brLogo(brTeam(seed))}<span class="bk-name">${brEsc(brTeam(seed))}</span>${bye}`;
    const w = winners[g.id];
    if (mode === 'pick') return `<button class="bk-team pick${w === seed ? ' picked' : ''}" data-game="${g.id}" data-seed="${seed}">${inner}</button>`;
    if (mode === 'view') return `<div class="bk-team${w === seed ? ' picked ' + (status[g.id] || '') : ''}">${inner}${w === seed ? brBadge(status[g.id], g) : ''}</div>`;
    const cls = w == null ? '' : w === seed ? ' won' : ' lost';
    return `<div class="bk-team${cls}">${inner}</div>`;
  };
  const brBadge = (st, g) => {
    const pts = (opts.points || C.POINTS)[g.round];
    return st === 'right' ? `<span class="br-badge ok">+${pts}</span>` : st === 'wrong' ? `<span class="br-badge bad">&#10005;</span>` : st === 'dead' ? `<span class="br-badge dead">out</span>` : '';
  };
  const card = (id, col, row, span, extra = '') => {
    const g = C.gameById(id), [a, b] = C.participants(g, winners);
    return `<div class="bk-slot ${extra}" style="grid-column:${col};grid-row:${row} / span ${span}"><div class="bk-game">${team(a, g, 0)}${team(b, g, 1)}${brVenueHtml(g)}</div></div>`;
  };
  const heads = C.ROUNDS.map((r, i) => `<div class="bk-head" style="grid-column:${i + 1};grid-row:1">${r.label.replace('National ', '')}<small>${(opts.points || C.POINTS)[r.key]} pts</small></div>`).join('');
  let h = `<div class="bk-scroll"><div class="bk-grid">${heads}`;
  ['r1d', 'r1a', 'r1c', 'r1b'].forEach((id, i) => { h += card(id, 1, 2 + i * 2, 2, 'bk-out'); });
  ['q1', 'q2', 'q3', 'q4'].forEach((id, i) => { h += card(id, 2, 2 + i * 2, 2, 'bk-out'); });
  ['s1', 's2'].forEach((id, i) => { h += card(id, 3, 2 + i * 4, 4, 'bk-join bk-out'); });
  h += card('nc', 4, 2, 8, 'bk-join champ');
  const champ = winners.nc != null ? `<div class="bk-champ" style="grid-column:4;grid-row:7 / span 2"><span>${opts.champLabel || 'Champion'}</span><b>${brEsc(brTeam(winners.nc))}</b></div>` : '';
  return h + champ + '</div></div>';
}
const brNote = () => (BRL.err ? `Logos unavailable: ${BRL.err}. ` : '') + 'All times ET. Seeds 1-4 have a bye into the quarterfinals. Swipe sideways on a phone to see every round.';

function brOfficialHtml() {
  const st = BR.state;
  return `<div class="card br-card"><div class="br-h">Playoff bracket</div>${brBracketGraphic(st.results)}<p class="br-note">${brNote()} Winners fill in automatically as games finish.</p></div>`;
}

function brAdminHtml() {
  const st = BR.state, C = BR.C, cfg = st.config;
  const dl = cfg.deadline ? new Date(Date.parse(cfg.deadline) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
  let h = `<div class="card br-card"><div class="br-h">Status</div>
    <select class="sched-week-select" id="adMode"><option value="practice" ${cfg.mode === 'practice' ? 'selected' : ''}>Practice (mock field, test picks)</option><option value="open" ${cfg.mode === 'open' ? 'selected' : ''}>Open (official, picks hidden)</option><option value="locked" ${cfg.mode === 'locked' ? 'selected' : ''}>Locked (picks closed and revealed)</option></select>
    <label class="br-note">Auto-lock deadline (optional, your local time)</label><input class="br-input" type="datetime-local" id="adDeadline" value="${dl}">
    <label class="br-note">Actual title game total points (for tiebreaks, after the game)</label><input class="br-input" id="adTitleTotal" inputmode="numeric" value="${cfg.titleTotal ?? ''}">
    <label class="br-note"><input type="checkbox" id="adAuto" ${cfg.autoScore === false ? '' : 'checked'}> Score games automatically from ESPN (checks every minute once games are final)</label>
    <button class="br-btn primary" id="adSaveStatus">Save status</button></div>`;
  h += `<div class="card br-card"><div class="br-h">Playoff field</div><p class="br-note">Seeds 1-4 get byes. Saving a new field clears all results.</p>`
    + cfg.field.map((t) => `<div class="br-fieldrow"><span class="br-seed">${t.seed}</span><input class="br-input" data-adseed="${t.seed}" value="${brEsc(t.name)}"></div>`).join('')
    + `<label class="br-note"><input type="checkbox" id="adClearSubs"> Also clear all submitted brackets (use when publishing the official field)</label>
    <button class="br-btn primary" id="adSaveField">Save field</button></div>`;
  h += `<div class="card br-card"><div class="br-h">Game results</div><p class="br-note">${cfg.autoScore === false ? 'Automatic scoring is off.' : 'Results fill in automatically from ESPN when each game ends.'} Tap a winner to override, or tap it again to clear.</p>`;
  C.GAMES.forEach((g) => {
    const [a, b] = C.participants(g, st.results);
    const btn = (s) => s == null ? `<span class="br-team empty">TBD</span>` : `<button class="br-team pick ${st.results[g.id] === s ? 'picked' : ''}" data-adgame="${g.id}" data-adwin="${s}"><span class="br-seed">${s}</span>${brEsc(brTeam(s))}</button>`;
    h += `<div class="br-game">${btn(a)}${btn(b)}</div>`;
  });
  h += `</div><div class="card br-card"><div class="br-h">Coach PINs</div><p class="br-note">Each coach creates their own PIN once (used on the Bracket and Bowls tabs). Reset a PIN if a coach forgets it, and they can create a new one.</p>`;
  if (BR.codes) {
    h += PEOPLE.map((p) => `<div class="br-row"><span>${p}</span><span>${BR.codes[p] ? `<b class="mono">${BR.codes[p]}</b> <button class="br-btn sm" data-adresetpin="${p}">Reset</button>` : '<span class="faint">not created</span>'}</span></div>`).join('');
  }
  h += `<button class="br-btn" id="adShowCodes">${BR.codes ? 'Refresh PINs' : 'Show PINs'}</button></div>`;
  h += `<div class="card br-card"><div class="br-h">Submissions</div>`
    + PEOPLE.map((p) => `<div class="br-row"><span>${p}</span><span>${st.submitted[p] ? `<span class="ok">Submitted</span> <button class="br-btn sm" data-adreset="${p}">Reset</button>` : '<span class="faint">None</span>'}</span></div>`).join('')
    + `<button class="br-btn danger" id="adResetAll">Clear all brackets and results</button></div>`;
  return h;
}

// ---------- events ----------
async function brAct(fn) {
  BR.busy = true; BR.msg = '';
  try { await fn(); } catch (e) { BR.msg = e.message; }
  BR.busy = false; await brLoad(); brDraw();
}
function brWire(el) {
  const q = (s) => el.querySelector(s), on = (s, f) => { const n = q(s); if (n) n.onclick = f; };
  el.querySelectorAll('[data-brtab]').forEach((b) => b.onclick = () => { BR.tab = b.dataset.brtab; BR.msg = ''; BR.confirming = false; brDraw(); });
  on('#brRefresh', async () => { await brLoad(); brDraw(); });
  PinAuth.wire(q, 'br', BR, { api: brApi, redraw: brDraw, setMsg: (m) => { BR.msg = m; }, signIn: brSignIn });
  on('#brSignOut', () => { PinAuth.clear(); BR.verified = false; BR.editing = false; BR.submission = null; BR.code = ''; BR.stage = 'pick'; BR.confirming = false; BR.msg = ''; brDraw(); });
  el.querySelectorAll('[data-game]').forEach((b) => b.onclick = () => {
    BR.draft[b.dataset.game] = Number(b.dataset.seed); BR.draft = BR.C.cleanPicks(BR.draft); brSaveDraft(); BR.confirming = false; const y = window.scrollY; brDraw(); window.scrollTo(0, y);
  });
  const tb = q('#brTb'); if (tb) tb.oninput = () => { BR.tb = tb.value; brSaveDraft(); };
  on('#brEdit', () => { BR.editing = true; BR.draft = BR.C.cleanPicks({ ...BR.submission.picks }); BR.tb = BR.submission.tiebreaker ?? ''; BR.confirming = false; BR.msg = ''; brDraw(); window.scrollTo(0, 0); });
  on('#brEditCancel', () => { BR.editing = false; BR.confirming = false; BR.draft = {}; BR.tb = ''; brDraw(); });
  on('#brSubmit', () => { BR.confirming = true; brDraw(); window.scrollTo(0, document.body.scrollHeight); });
  on('#brCancel', () => { BR.confirming = false; brDraw(); });
  on('#brConfirm', () => brAct(async () => {
    const j = await brApi({ action: BR.editing ? 'update' : 'submit', coach: BR.coach, code: BR.code, picks: BR.draft, tiebreaker: BR.tb === '' ? null : Number(BR.tb) });
    BR.submission = j.submission; BR.confirming = false; BR.msg = BR.editing ? 'Bracket updated.' : 'Bracket submitted. Good luck!'; BR.editing = false;
    try { localStorage.removeItem(brDraftKey()); } catch {}
    window.scrollTo(0, 0);
  }));
  el.querySelectorAll('[data-brrow]').forEach((r) => r.onclick = () => { if (!BR.state.subs[r.dataset.brrow]) return; BR.open = BR.open === r.dataset.brrow ? null : r.dataset.brrow; brDraw(); });
  // admin
  const pin = () => COMMISSIONER_PIN;
  on('#adSaveStatus', () => brAct(async () => {
    const d = q('#adDeadline').value; const tt = q('#adTitleTotal').value.trim();
    await brApi({ pin: pin(), action: 'setConfig', mode: q('#adMode').value, deadline: d ? new Date(d).toISOString() : null, titleTotal: tt === '' ? null : Number(tt), autoScore: q('#adAuto').checked });
    BR.msg = 'Status saved.';
  }));
  on('#adSaveField', () => brAct(async () => {
    const field = [...el.querySelectorAll('[data-adseed]')].map((i) => ({ seed: Number(i.dataset.adseed), name: i.value }));
    await brApi({ pin: pin(), action: 'setConfig', field, resetSubmissions: q('#adClearSubs').checked });
    BR.msg = 'Field saved. Results were cleared.';
  }));
  el.querySelectorAll('[data-adgame]').forEach((b) => b.onclick = () => brAct(async () => {
    const same = BR.state.results[b.dataset.adgame] === Number(b.dataset.adwin);
    await brApi({ pin: pin(), action: 'setResult', game: b.dataset.adgame, winner: same ? null : Number(b.dataset.adwin) });
  }));
  on('#adShowCodes', () => brAct(async () => { BR.codes = (await brApi({ pin: pin(), action: 'getCodes' })).codes; }));
  el.querySelectorAll('[data-adresetpin]').forEach((b) => b.onclick = () => { if (confirm(`Reset ${b.dataset.adresetpin}'s PIN? They will be able to create a new one.`)) brAct(async () => { BR.codes = (await brApi({ pin: pin(), action: 'resetPin', coach: b.dataset.adresetpin })).codes; }); });
  el.querySelectorAll('[data-adreset]').forEach((b) => b.onclick = () => { if (confirm(`Reset ${b.dataset.adreset}'s submission? They will be able to submit again.`)) brAct(() => brApi({ pin: pin(), action: 'resetCoach', coach: b.dataset.adreset })); });
  on('#adResetAll', () => { if (confirm('Delete ALL submitted brackets and results?')) brAct(() => brApi({ pin: pin(), action: 'resetAll' })); });
}
