// Bowls tab: confidence pick'em. Classic script; shares PEOPLE, commissionerUnlocked, COMMISSIONER_PIN with index.html.
const BW = { C: null, state: null, tab: 'mine', coach: '', code: '', stage: 'pick', verified: false, draft: {}, saved: {}, msg: '', error: '', busy: false, lastIngest: 0 };
const bwEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bwTime = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }) + ' ET';
const bwClock = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }) + ' ET';
const bwDay = (iso) => new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'America/New_York' });

async function bwApi(body) {
  const res = await fetch('/api/bowls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let j = {}; try { j = await res.json(); } catch {}
  if (!res.ok) throw new Error(j.error || `Request failed (${res.status})`);
  return j;
}
async function bwLoad() {
  if (!BW.C) BW.C = await import('/js/bowl-core.js');
  try {
    const res = await fetch('/api/bowls', { cache: 'no-store' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { BW.error = j.error || `Could not load bowl games (${res.status})`; BW.state = null; }
    else { BW.state = j; BW.error = ''; await bwIngestIfNeeded(); }
  } catch (e) { BW.error = 'Could not reach the bowl service.'; BW.state = null; }
}
// When the server can't reach ESPN, a signed-in browser fetches the schedule and hands it over.
async function bwIngestIfNeeded() {
  if (!BW.state || !BW.state.needsClient || Date.now() - BW.lastIngest < 120000) return;
  const auth = commissionerUnlocked ? { pin: COMMISSIONER_PIN } : (BW.verified ? { coach: BW.coach, code: BW.code } : null);
  if (!auth) return;
  BW.lastIngest = Date.now();
  try {
    const { fetchPostseasonEvents } = await import('/js/espn-feed.js');
    await bwApi({ action: 'ingest', ...auth, events: await fetchPostseasonEvents() });
    const res = await fetch('/api/bowls', { cache: 'no-store' }); if (res.ok) BW.state = await res.json();
  } catch (e) { /* try again later */ }
}

async function bwSignIn(coach, pin) {
  const j = await bwApi({ action: 'mine', coach, code: pin });
  BW.coach = coach; BW.code = pin; BW.verified = true; BW.saved = j.picks || {}; BW.draft = JSON.parse(JSON.stringify(BW.saved)); BW.msg = '';
  await bwIngestIfNeeded();
}
async function renderBowls() {
  const el = document.getElementById('bowlsView');
  if (!BW.verified) { const a = PinAuth.saved(); if (a) { try { await bwSignIn(a.coach, a.pin); } catch { PinAuth.clear(); } } }
  if (!BW.C || !BW.state) { el.innerHTML = '<div class="br-note">Loading bowl games&hellip;</div>'; await bwLoad(); }
  bwDraw();
}

const bwGroups = (games) => { const m = new Map(); games.forEach((g) => { const d = bwDay(g.date); if (!m.has(d)) m.set(d, []); m.get(d).push(g); }); return m; };
const bwTeam = (g, id) => g.teams.find((t) => t.id === id);

function bwDraw() {
  const el = document.getElementById('bowlsView');
  if (BW.error || !BW.state) {
    el.innerHTML = `<div class="card br-card"><div class="br-h">Bowl pick'em</div><p class="br-note">${bwEsc(BW.error || 'Not available.')}</p><button class="br-btn" id="bwRetry">Try again</button></div>`;
    document.getElementById('bwRetry').onclick = async () => { await bwLoad(); bwDraw(); };
    return;
  }
  if (!commissionerUnlocked && BW.tab === 'admin') BW.tab = 'mine';
  const tabs = [['mine', 'My Picks'], ['games', 'Games'], ['standings', 'Standings']];
  if (commissionerUnlocked) tabs.push(['admin', 'Commissioner']);
  const st = BW.state, n = st.games.length;
  let h = `<div class="br-tabs">${tabs.map(([k, l]) => `<button class="${BW.tab === k ? 'active' : ''}" data-bwtab="${k}">${l}</button>`).join('')}<button class="br-refresh" id="bwRefresh" title="Refresh">&#8635;</button></div>`;
  h += `<div class="br-banner open"><b>Bowl pick'em.</b> Pick every winner and rank your confidence from 1 (least sure) to ${n || 'N'} (most sure). Each number can be used once. A correct pick earns confidence &times; 10 points. Picks lock at each game's kickoff, and other coaches' picks stay hidden until then. Playoff games are scored in the Bracket tab.</div>`;
  if (BW.msg) h += `<div class="br-msg">${bwEsc(BW.msg)}</div>`;
  if (!n) h += `<div class="card br-card"><p class="br-note">No bowl games have been posted by ESPN yet. They appear here automatically as the schedule is released.${st.feed.err ? ' (' + bwEsc(st.feed.err) + ')' : ''}</p></div>`;
  else if (BW.tab === 'mine') h += bwMineHtml();
  else if (BW.tab === 'games') h += bwGamesHtml();
  else if (BW.tab === 'standings') h += bwStandingsHtml();
  else h += bwAdminHtml();
  if (!n && !BW.verified && !commissionerUnlocked) h += PinAuth.html('bw', BW, 'Sign in so the app can load the bowl schedule from ESPN on your device.');
  if (!n && commissionerUnlocked) h += bwAdminHtml();
  el.innerHTML = h;
  bwWire(el);
}

function bwResultBadge(g, pick) {
  if (!pick) return '';
  if (g.void) return '<span class="br-badge dead">void</span>';
  if (g.completed && g.winner) return pick.team === g.winner ? `<span class="br-badge ok">+${pick.conf * BW.C.POINTS_PER_CONF}</span>` : '<span class="br-badge bad">&#10005;</span>';
  return '';
}
// "7:30 PM ET · Camping World Stadium, Orlando, FL · ESPN"
function bwWhere(g) { return [bwClock(g.date), [g.venue, g.city].filter(Boolean).join(', '), g.tv].filter(Boolean).join(' · '); }
function bwStatus(g) {
  const sc = g.teams.map((t) => t.score).every((x) => x != null) && g.state !== 'pre' ? ` ${g.teams[0].abbr || g.teams[0].name} ${g.teams[0].score}, ${g.teams[1].abbr || g.teams[1].name} ${g.teams[1].score}` : '';
  if (g.void) return 'Canceled / postponed';
  if (g.completed) return 'Final.' + sc;
  if (g.state === 'in') return 'Live.' + sc;
  return bwWhere(g);
}

function bwMineHtml() {
  const st = BW.state, n = st.games.length;
  if (!BW.verified) return PinAuth.html('bw', BW, 'Choose your name to make your picks.');
  const entries = Object.entries(BW.draft);
  const used = new Set(entries.map(([, p]) => p.conf).filter(Boolean));
  const complete = entries.filter(([, p]) => p.team && p.conf).length;
  const dirty = JSON.stringify(BW.draft) !== JSON.stringify(BW.saved);
  let h = `<div class="card br-card"><div class="br-h">${bwEsc(BW.coach)}'s picks <span class="br-lock">${complete}/${n} picked</span></div>
    <p class="br-note">Pick a winner, then choose a confidence number. Each number can be used once, so a number you've already used disappears from the other games' lists. To move it, clear it from its game first (choose Confidence). Unsaved changes are lost if you leave, so tap Save.</p>`;
  for (const [day, games] of bwGroups(st.games)) {
    h += `<div class="br-round"><div class="br-round-h"><span>${day}</span></div>`;
    games.forEach((g) => {
      const p = BW.draft[g.id] || {};
      const locked = g.locked;
      h += `<div class="bw-game"><div class="bw-meta"><b>${bwEsc(g.name)}</b><span>${bwEsc(bwStatus(g))}</span>${g.completed || g.state === 'in' || g.void ? `<span>${bwEsc(bwWhere(g))}</span>` : ''}</div>`;
      if (!g.ready) { h += `<div class="br-note">Matchup not set yet.</div></div>`; return; }
      h += `<div class="br-game">${g.teams.map((t) => `<${locked ? 'div' : 'button'} class="br-team ${locked ? '' : 'pick'} ${p.team === t.id ? 'picked' + (g.completed && g.winner ? (g.winner === t.id ? ' right' : ' wrong') : '') : ''}" ${locked ? '' : `data-bwgame="${g.id}" data-bwteam="${t.id}"`}>${bwEsc(t.name)}${bwSpread(g, t) ? ` <small class="bw-sp">${bwEsc(bwSpread(g, t))}</small>` : ''}</${locked ? 'div' : 'button'}>`).join('')}</div>${bwLineHtml(g)}`;
      if (locked) h += `<div class="bw-conf"><span class="br-note">${p.team ? 'Locked at kickoff: confidence ' + p.conf : 'Locked. You did not pick this game.'}</span> ${bwResultBadge(g, p)}</div>`;
      else {
        // Only numbers not already used on another game (a number you picked elsewhere is hidden here).
        const taken = new Set(Object.entries(BW.draft).filter(([id, q]) => id !== g.id && q.conf).map(([, q]) => q.conf));
        const opts = ['<option value="">Confidence</option>'];
        for (let i = 1; i <= n; i++) if (!taken.has(i)) opts.push(`<option value="${i}" ${p.conf === i ? 'selected' : ''}>${i}</option>`);
        h += `<div class="bw-conf"><select class="sched-week-select" data-bwconf="${g.id}">${opts.join('')}</select> <span class="br-note">${p.conf ? '= ' + p.conf * BW.C.POINTS_PER_CONF + ' pts if right' : ''}</span></div>`;
      }
      h += '</div>';
    });
    h += '</div>';
  }
  h += `<div class="bw-savebar"><button class="br-btn primary" id="bwSave" ${dirty && !BW.busy ? '' : 'disabled'}>${dirty ? 'Save picks' : 'Saved'}</button> <button class="br-btn" id="bwSignOut">Switch coach</button></div></div>`;
  return h;
}

// Betting line: "Georgia -7.5" on the favorite, "+7.5" on the underdog, plus the total.
function bwSpread(g, t) {
  const o = g.odds; if (!o || o.spread == null) return '';
  if (o.spread === 0) return 'PK';
  if (!o.fav) return '';
  return (o.fav === t.id ? '-' : '+') + o.spread;
}
function bwLineHtml(g) {
  if (g.completed || g.void) return '';
  const o = g.odds;
  if (!o || (o.spread == null && o.ou == null)) return '<div class="bw-line faint">Line not posted yet</div>';
  const fav = o.fav && g.teams.find((t) => t.id === o.fav);
  const sp = o.spread === 0 ? 'Pick\'em' : fav ? `${fav.abbr || fav.name} -${o.spread}` : '';
  return `<div class="bw-line">${[sp ? 'Line: ' + sp : '', o.ou != null ? 'O/U ' + o.ou : '', o.provider].filter(Boolean).map(bwEsc).join(' · ')}</div>`;
}
function bwGamesHtml() {
  const st = BW.state; let h = '';
  for (const [day, games] of bwGroups(st.games)) {
    h += `<div class="card br-card"><div class="br-h">${day}</div>`;
    games.forEach((g) => {
      h += `<div class="bw-game"><div class="bw-meta"><b>${bwEsc(g.name)}</b><span>${bwEsc(bwStatus(g))}</span>${g.completed || g.state === 'in' || g.void ? `<span>${bwEsc(bwWhere(g))}</span>` : ''}</div>
        <div class="bw-vs">${g.teams.map((t) => `<span class="${g.winner === t.id ? 'win' : ''}">${bwEsc(t.name)}${t.score != null && g.state !== 'pre' ? ' ' + t.score : ''}</span>`).join('<i>vs</i>')}</div>${bwLineHtml(g)}`;
      if (g.locked && g.ready) {
        const rows = PEOPLE.map((p) => ({ p, pick: (st.picks[p] || {})[g.id] })).sort((a, b) => (b.pick ? b.pick.conf : 0) - (a.pick ? a.pick.conf : 0));
        h += `<div class="bw-picks">${rows.map(({ p, pick }) => {
          const t = pick && bwTeam(g, pick.team);
          const cls = !pick ? '' : g.completed && g.winner ? (pick.team === g.winner ? 'ok' : 'bad') : '';
          return `<div class="bw-pick ${cls}"><span>${p}</span><span>${pick ? `${bwEsc(t ? t.abbr || t.name : '?')} <b>${pick.conf}</b>` : '<span class="faint">no pick</span>'}</span></div>`;
        }).join('')}</div>`;
      } else h += `<div class="br-note">Picks stay hidden until kickoff.</div>`;
      h += '</div>';
    });
    h += '</div>';
  }
  return h;
}

function bwStandingsHtml() {
  const st = BW.state, n = st.games.length;
  const rows = PEOPLE.map((p) => ({ p, s: st.standings[p], c: st.counts[p] })).sort((a, b) => b.s.earned - a.s.earned || b.s.possible - a.s.possible);
  let rank = 0, prev = null, h = `<div class="card br-card"><div class="br-h">Bowl standings</div><div class="table-scroll"><table class="data-table br-table"><thead><tr><th>#</th><th>Coach</th><th class="num">Points</th><th class="num">Possible</th><th class="num">W-L</th><th class="num">Picks</th></tr></thead><tbody>`;
  rows.forEach((r, i) => {
    const key = r.s.earned + '|' + r.s.possible; if (key !== prev) { rank = i + 1; prev = key; }
    h += `<tr><td>${rank}</td><td>${r.p}</td><td class="num pos">${r.s.earned}</td><td class="num">${r.s.possible}</td><td class="num">${r.s.right}-${r.s.wrong}</td><td class="num">${r.c}/${n}</td></tr>`;
  });
  return h + `</tbody></table></div><p class="br-note">Points = confidence &times; 10 for each correct pick. Possible = points still reachable on games not yet final. Results update automatically from ESPN.</p></div>`;
}

function bwAdminHtml() {
  const st = BW.state;
  let h = `<div class="card br-card"><div class="br-h">Schedule feed</div>
    <p class="br-note">${st.games.length} bowl games. Last ESPN update: ${st.feed.okTs ? bwEsc(new Date(st.feed.okTs).toLocaleString()) : 'never'}${st.feed.source ? ' (' + st.feed.source + ')' : ''}.${st.feed.err ? ' Last error: ' + bwEsc(st.feed.err) : ''}</p>
    <button class="br-btn primary" id="bwAdRefresh">Refresh from ESPN now</button></div>
    <div class="card br-card"><div class="br-h">Games</div><p class="br-note">Untick a game to remove it from the pick'em (for example a playoff game that slipped in). Winners come from ESPN; use the buttons only to correct one.</p>`;
  st.games.forEach((g) => {
    const ov = st.overrides[g.id];
    h += `<div class="bw-game"><div class="bw-meta"><b>${bwEsc(g.name)}</b><span>${bwEsc(bwTime(g.date))}</span></div>
      <div class="br-game">${g.teams.map((t) => t.id ? `<button class="br-team pick ${(ov && ov.winner) === t.id ? 'picked' : ''}" data-bwwin="${g.id}" data-bwwt="${t.id}">${bwEsc(t.name)}</button>` : '<div class="br-team empty">TBD</div>').join('')}</div>
      <label class="br-note"><input type="checkbox" checked data-bwex="${g.id}"> Included in pick'em</label></div>`;
  });
  h += `</div><div class="card br-card"><div class="br-h">Reset a coach's picks</div>` + PEOPLE.map((p) => `<div class="br-row"><span>${p} <span class="faint">(${st.counts[p]} picks)</span></span><button class="br-btn sm" data-bwreset="${p}">Reset</button></div>`).join('') + '</div>';
  return h;
}

async function bwAct(fn) { BW.busy = true; BW.msg = ''; try { await fn(); } catch (e) { BW.msg = e.message; } BW.busy = false; await bwLoad(); bwDraw(); }

function bwWire(el) {
  const q = (s) => el.querySelector(s), on = (s, f) => { const n = q(s); if (n) n.onclick = f; };
  el.querySelectorAll('[data-bwtab]').forEach((b) => b.onclick = () => { BW.tab = b.dataset.bwtab; BW.msg = ''; bwDraw(); });
  on('#bwRefresh', async () => { await bwLoad(); bwDraw(); });
  on('#bwRetry', async () => { await bwLoad(); bwDraw(); });
  PinAuth.wire(q, 'bw', BW, { api: bwApi, redraw: bwDraw, setMsg: (m) => { BW.msg = m; }, signIn: bwSignIn });
  on('#bwSignOut', () => { PinAuth.clear(); BW.verified = false; BW.code = ''; BW.stage = 'pick'; BW.draft = {}; BW.saved = {}; bwDraw(); });
  el.querySelectorAll('[data-bwgame]').forEach((b) => b.onclick = () => {
    const id = b.dataset.bwgame, d = BW.draft[id] || {};
    BW.draft[id] = { ...d, team: b.dataset.bwteam }; const y = window.scrollY; bwDraw(); window.scrollTo(0, y);
  });
  el.querySelectorAll('[data-bwconf]').forEach((s) => s.onchange = () => {
    const id = s.dataset.bwconf, v = s.value === '' ? null : Number(s.value), mine = BW.draft[id] || {};
    if (v != null) { // taking a number already used on another unlocked game swaps it
      const other = Object.entries(BW.draft).find(([oid, p]) => p.conf === v && oid !== id);
      if (other) { if (mine.conf) BW.draft[other[0]] = { ...other[1], conf: mine.conf }; else { const { conf, ...rest } = other[1]; BW.draft[other[0]] = rest; } }
    }
    if (v == null) { const { conf, ...rest } = mine; BW.draft[id] = rest; } else BW.draft[id] = { ...mine, conf: v };
    const y = window.scrollY; bwDraw(); window.scrollTo(0, y);
  });
  on('#bwSave', () => bwAct(async () => {
    const payload = {}, incomplete = [];
    const ids = new Set([...Object.keys(BW.draft), ...Object.keys(BW.saved)]);
    ids.forEach((id) => {
      const d = BW.draft[id];
      if (d && d.team && d.conf) payload[id] = { team: d.team, conf: d.conf };
      else if (BW.saved[id]) payload[id] = null; // cleared
      if (d && (!!d.team !== !!d.conf)) incomplete.push(id);
    });
    const j = await bwApi({ action: 'save', coach: BW.coach, code: BW.code, picks: payload });
    BW.saved = j.picks; BW.draft = JSON.parse(JSON.stringify(j.picks));
    BW.msg = 'Picks saved.' + (incomplete.length ? ` ${incomplete.length} game(s) still need both a winner and a number.` : '') + (j.skipped.length ? ` Already locked (not changed): ${j.skipped.join(', ')}.` : '');
    // keep half-finished rows so the coach can finish them
    incomplete.forEach((id) => {});
  }));
  const pin = () => COMMISSIONER_PIN;
  on('#bwAdRefresh', () => bwAct(async () => { const j = await bwApi({ pin: pin(), action: 'refresh' }); BW.msg = j.err ? 'ESPN: ' + j.err : `Loaded ${j.games} games.`; }));
  el.querySelectorAll('[data-bwex]').forEach((c) => c.onchange = () => bwAct(() => bwApi({ pin: pin(), action: 'exclude', game: c.dataset.bwex, excluded: !c.checked })));
  el.querySelectorAll('[data-bwwin]').forEach((b) => b.onclick = () => bwAct(() => { const cur = (BW.state.overrides[b.dataset.bwwin] || {}).winner; return bwApi({ pin: pin(), action: 'setWinner', game: b.dataset.bwwin, team: cur === b.dataset.bwwt ? null : b.dataset.bwwt }); }));
  el.querySelectorAll('[data-bwreset]').forEach((b) => b.onclick = () => { if (confirm(`Reset all of ${b.dataset.bwreset}'s bowl picks?`)) bwAct(() => bwApi({ pin: pin(), action: 'resetCoach', coach: b.dataset.bwreset })); });
}
