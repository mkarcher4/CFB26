// Shared coach sign-in for the Bracket and Bowls tabs: pick your name, then enter your PIN,
// or create it the first time (one PIN per coach, created once). Classic script.
const PinAuth = {
  KEY: 'cfb26-auth',
  saved() { try { return JSON.parse(localStorage.getItem(PinAuth.KEY) || 'null'); } catch { return null; } },
  save(coach, pin) { try { localStorage.setItem(PinAuth.KEY, JSON.stringify({ coach, pin })); localStorage.setItem('cfb26-bracket-coach', coach); } catch {} },
  clear() { try { localStorage.removeItem(PinAuth.KEY); } catch {} },
  esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),

  // st: { coach, stage: 'pick' | 'enter' | 'create' }. p: id prefix ('br' or 'bw').
  html(p, st, intro) {
    const e = PinAuth.esc, coach = st.coach;
    if (st.stage === 'enter') return `<div class="card br-card"><div class="br-h">Welcome back, ${e(coach)}</div>
      <p class="br-note">Enter the PIN you created.</p>
      <input class="br-input" id="${p}Pin" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" placeholder="Your PIN">
      <button class="br-btn primary" id="${p}Login">Sign in</button> <button class="br-btn" id="${p}Back">Not ${e(coach)}?</button></div>`;
    if (st.stage === 'create') return `<div class="card br-card"><div class="br-h">${e(coach)}: create your PIN</div>
      <p class="br-note">First time here. Make a 4-digit PIN. You can only create it once, and you'll use it to view and edit your picks. The commissioner can see it, so don't reuse a PIN from anywhere else.</p>
      <input class="br-input" id="${p}NewPin" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" placeholder="Create a PIN">
      <input class="br-input" id="${p}NewPin2" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" placeholder="Re-enter your PIN">
      <button class="br-btn primary" id="${p}Create">Create PIN &amp; continue</button> <button class="br-btn" id="${p}Back">Not ${e(coach)}?</button></div>`;
    return `<div class="card br-card"><div class="br-h">Sign in to pick</div>
      <p class="br-note">${intro}</p>
      <select class="sched-week-select" id="${p}Coach"><option value="">Choose your name</option>${PEOPLE.map((n) => `<option ${coach === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <button class="br-btn primary" id="${p}Start">Continue</button></div>`;
  },

  // api(body) posts to the tab's endpoint; signIn(coach, pin) loads the coach's data (throws on a wrong PIN);
  // done() redraws. msg(text) shows an error.
  wire(q, p, st, { api, signIn, redraw, setMsg }) {
    const on = (id, f) => { const n = q('#' + p + id); if (n) n.onclick = f; };
    const run = async (f) => { try { setMsg(''); await f(); } catch (e) { setMsg(e.message); } redraw(); };
    on('Start', () => run(async () => {
      const coach = q('#' + p + 'Coach').value;
      if (!coach) throw new Error('Pick your name.');
      const j = await api({ action: 'pinStatus', coach });
      st.coach = coach; st.stage = j.hasPin ? 'enter' : 'create';
    }));
    on('Back', () => { st.stage = 'pick'; setMsg(''); redraw(); });
    on('Login', () => run(async () => {
      const pin = q('#' + p + 'Pin').value.trim();
      if (!pin) throw new Error('Enter your PIN.');
      await signIn(st.coach, pin); PinAuth.save(st.coach, pin);
    }));
    on('Create', () => run(async () => {
      const a = q('#' + p + 'NewPin').value.trim(), b = q('#' + p + 'NewPin2').value.trim();
      if (!/^[0-9]{4}$/.test(a)) throw new Error('PIN must be exactly 4 digits.');
      if (a !== b) throw new Error('The two PINs do not match.');
      await api({ action: 'createPin', coach: st.coach, pin: a });
      await signIn(st.coach, a); PinAuth.save(st.coach, a);
    }));
    ['Pin', 'NewPin2'].forEach((id) => { const n = q('#' + p + id); if (n) n.onkeydown = (ev) => { if (ev.key === 'Enter') (q('#' + p + (id === 'Pin' ? 'Login' : 'Create')) || {}).click?.(); }; });
  },
};
