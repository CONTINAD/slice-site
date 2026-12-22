/* $SLICE app: sign in, then use, send and pool your credits. */
'use strict';
document.addEventListener('DOMContentLoaded', () => {
  const { $, $$, api, isAddr, short, fmt, esc, clock, mmss, ago, RM } = S;
  const KINDS = ['chat', 'image', 'video'], SAMPLES = ['koi', 'mars', 'pigeon', 'ramen', 'knight', 'robot'], NAME = { chat: 'Chat', image: 'Picture', video: 'Video' };
  let ST = null, ME = null, first = true, hist = [], outs = [], thread = [], kind = 'image', busy = false;

  /* ---------- shell ---------- */
  const loading = $('[data-loading]'), gate = $('[data-gate]'), studio = $('[data-studio]'), banner = $('[data-banner]');
  const signBtn = $('[data-signin]'), meBtn = $('[data-me]');
  async function signIn() {
    try { await S.pickWallet('sign'); S.toast('Signed in'); }
    catch (e) { if (!e.closed) { $('[data-gate-err]').textContent = e.message; S.toast(e.message); } }
  }
  signBtn.addEventListener('click', () => { if (ME) S.logout().then(() => S.toast('Signed out')); else signIn(); });
  $('[data-signin2]').addEventListener('click', signIn);
  meBtn.addEventListener("click", () => { navigator.clipboard && navigator.clipboard.writeText(ME.wallet).catch(() => {}); S.toast("Wallet address copied"); });

  S.onState(st => {
    const was = ME && ME.wallet;
    ST = st; ME = st.me;
    loading.hidden = true;
    banner.hidden = !st.paused;
    if (!banner.hidden) banner.innerHTML = `<div class="wrap"><span class="dot"></span><span><b>Paused.</b> Using, sending and pooling are switched off for a moment. Your credits are safe.</span></div>`;
    gate.hidden = !!ME; studio.hidden = !ME;
    signBtn.textContent = ME ? 'Sign out' : 'Sign in';
    signBtn.classList.toggle('ghost', !!ME);
    meBtn.hidden = !ME; if (ME) meBtn.textContent = short(ME.wallet);
    if (!ME) return;
    if (ME.wallet !== was) { hist = loadHist(); outs = loadOuts(); renderOuts(); renderHist(); thread = []; renderThread(); }
    paintSide(); paintUse(); paintSend(); paintPoolForm();
    if (first) { first = false; boot(); }
  });

  /* ---------- balances ---------- */
  const bal = $('[data-bal]'); let balOdo = null;
  $('[data-f-date]').textContent = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  function paintSide() {
    const c = ME.credits;
    if (!balOdo) { balOdo = S.odometer(bal, { stagger: 80, from: 'zero' }); }
    bal.classList.toggle('long', String(c).length >= 4);
    balOdo.set(fmt(c));
    $('[data-bal-sub]').textContent = (ME.test && !ME.real ? 'test credits' : 'credits') + ' to spend';
    $('[data-f-wal]').textContent = short(ME.wallet);
    $('[data-real]').textContent = fmt(ME.real);
    $('[data-test]').textContent = fmt(ME.test);
    $('[data-test-row]').hidden = !ME.test && ST.live;
    $('[data-share]').textContent = ME.share == null ? 'None yet' : ME.share * 100 < .01 ? 'under 0.01%' : (ME.share * 100).toFixed(2) + '%';
    const ex = $('[data-exp]'), ttl = ST.limits.grantTtlHours * 3600000;
    $('.exp').classList.toggle('one', (ME.expiries || []).length < 2);
    ex.innerHTML = (ME.expiries || []).length ? ME.expiries.map(e => {
      const left = e.until - Date.now();
      return `<li class="${left < 3 * 3600000 ? 'soon' : ''}" style="--left:${Math.max(0, Math.min(1, left / ttl)).toFixed(3)}"><b>${fmt(e.credits)} credits</b><span>in ${left > 3600000 ? Math.floor(left / 3600000) + ' h' : Math.max(1, Math.round(left / 60000)) + ' min'}</span><i></i></li>`;
    }).join('') : '<li><span>No credits yet.</span></li>';
    const ne = (ME.expiries || [])[0];
    $('[data-nextexp]').textContent = ne ? `${fmt(ne.credits)} in ${ne.until - Date.now() > 3600000 ? Math.floor((ne.until - Date.now()) / 3600000) + ' h' : Math.max(1, Math.round((ne.until - Date.now()) / 60000)) + ' min'}` : 'None';
    const h = ME.hold || {};
    $('[data-hold-note]').textContent = !ST.coin ? `Until $SLICE launches, every wallet gets 200 test credits a day and samples back. After that, holders get credits every ${ST.splitEveryMin} minutes.` : h.holding ? 'This wallet gets a slice every time.' : `Hold ${fmt(h.minTokens || ST.minHoldTokens)}+ $SLICE for ${h.minHoldMin || ST.minHoldMin} minutes to get a slice every ${ST.splitEveryMin} minutes.`;
  }
  setInterval(() => {
    if (!ST) return;
    $('[data-next]').textContent = ST.coin ? mmss(ST.nextSplit - Date.now()) : 'At launch';
    if (ST.coin && ST.nextSplit - Date.now() < -15000) S.state(true).catch(() => {});
  }, 1000);

  /* ---------- tabs ---------- */
  const tabs = $('[data-tabs]'), placeTabs = S.seg(tabs);
  function tab(name, focus) {
    $$('[data-tab]', tabs).forEach(b => { const on = b.dataset.tab === name; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    $$('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== name; });
    placeTabs();
    const u = new URL(location.href); u.searchParams.set('tab', name); history.replaceState(null, '', u);
    if (name === 'pool') loadPools();
  }
  $$('[data-tab]', tabs).forEach(b => b.addEventListener('click', () => tab(b.dataset.tab)));
  tabs.addEventListener('keydown', e => {
    const all = $$('[data-tab]', tabs), i = all.findIndex(b => b.getAttribute('aria-selected') === 'true');
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); tab(all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length].dataset.tab, true); }
  });

  /* ---------- history (kept in this browser) ---------- */
  const key = k => `slice:${k}:${ME ? ME.wallet : ''}`;
  const loadHist = () => { try { return JSON.parse(localStorage.getItem(key('hist')) || '[]'); } catch { return []; } };
  const loadOuts = () => { try { return JSON.parse(localStorage.getItem(key('outs')) || '[]'); } catch { return []; } };
  function log(item) { hist.unshift({ at: Date.now(), ...item }); hist = hist.slice(0, 80); try { localStorage.setItem(key('hist'), JSON.stringify(hist)); } catch {} renderHist(); }
  function renderHist() {
    const el = $('[data-hist]');
    el.innerHTML = hist.length ? hist.map(h => `<div class="hrow"><span class="amt">${h.amt > 0 ? '+' : '−'}${fmt(Math.abs(h.amt))}</span><span class="what">${esc(h.what)}${h.test ? ' <span class="tag">test</span>' : ''}</span><span class="when">${clock(h.at)} &middot; ${ago(h.at)}</span></div>`).join('')
      : '<div class="pempty"><b>Nothing yet.</b><span class="small">What you make, send and pool from this browser lands here.</span></div>';
  }

  /* ---------- use ---------- */
  const gen = $('[data-gen]'), gin = $('[data-gin]'), go = $('[data-go]'), gerr = $('[data-gerr]'), kinds = $('[data-kinds]'), placeKinds = S.seg(kinds);
  const PH = { chat: 'Ask anything', image: 'Describe the picture you want', video: 'Describe a short video, one scene' };
  /* a blank box is hard to start from: five pictures made with these exact words, one press fills the prompt */
  const STARTERS = [
    ['pigeon', 'Pigeon', 'A pigeon hailing a yellow taxi on a rainy New York curb, cinematic 35mm'],
    ['ramen', 'Ramen', 'A bowl of ramen with a small volcano erupting in the middle, dramatic food photography'],
    ['mars', 'Mars', 'A glass greenhouse full of tomatoes on Mars at golden hour'],
    ['knight', 'Knight', 'A medieval knight in full armour doing laundry at a 1980s laundromat, film photograph'],
    ['koi', 'Koi', 'A giant koi fish swimming through a flooded Tokyo alley at night, reflections, cinematic'],
  ];
  const starters = $('[data-starters]');
  $('[data-starter-list]').innerHTML = STARTERS.map(([id, name]) => `<button type="button" data-starter="${id}"><img src="img/ex-${id}.webp" alt="" width="200" height="200" loading="lazy"><span>${name}</span></button>`).join('');
  $$('[data-starter]', starters).forEach(b => b.addEventListener('click', () => { gin.value = STARTERS.find(x => x[0] === b.dataset.starter)[2]; gin.dispatchEvent(new Event('input')); gin.focus({ preventScroll: true }); gin.scrollIntoView({ block: 'center', behavior: RM ? 'auto' : 'smooth' }); }));
  function paintStarters() { starters.hidden = kind === 'chat' || !!$('[data-outs]').children.length; }
  function setKind(k) {
    kind = k;
    $$('[data-kind]', kinds).forEach(b => { const on = b.dataset.kind === k; b.setAttribute('aria-checked', on); b.setAttribute('aria-pressed', on); });
    gin.placeholder = PH[k]; placeKinds(); paintUse(); paintStarters();
    $('[data-thread]').hidden = k !== 'chat' || !thread.length;
  }
  $$('[data-kind]', kinds).forEach(b => b.addEventListener('click', () => setKind(b.dataset.kind)));
  function paintUse() {
    if (!ST) return;
    KINDS.forEach(k => { const el = $(`[data-cost="${k}"]`, kinds); if (el) el.textContent = ST.cost[k]; });
    const c = ST.cost[kind];
    $('[data-go-cost]').textContent = `· ${c} credit${c === 1 ? '' : 's'}`;
    const off = ST.live && !ST.ready[kind];
    $('[data-ready]').textContent = ST.paused ? 'Paused' : !ST.live ? 'You get a sample back until launch' : off ? `${NAME[kind]} switches on soon` : `${fmt(ME.credits)} credits to spend`;
    go.disabled = off || ST.paused;
  }
  gin.addEventListener('input', () => { $('[data-gcount]').textContent = gin.value.length; gerr.textContent = ''; });
  gin.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (kind === 'chat' && !e.shiftKey))) { e.preventDefault(); gen.requestSubmit(); } });
  gen.addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return;
    const prompt = gin.value.trim(), cost = ST.cost[kind];
    if (!prompt) { gerr.textContent = kind === 'chat' ? 'Type a message first.' : 'Describe what you want first.'; gin.focus(); return; }
    if (ME.credits < cost) { gerr.textContent = `You have ${fmt(ME.credits)} credit${ME.credits === 1 ? '' : 's'}. ${kind === 'chat' ? 'A reply' : 'One ' + NAME[kind].toLowerCase()} costs ${cost}.`; return; }
    busy = true; go.classList.add('busy'); go.disabled = true; gerr.textContent = '';
    const k = kind;
    let card = null;
    if (k === 'chat') { thread.push({ role: 'user', content: prompt }); renderThread(true); gin.value = ''; $('[data-gcount]').textContent = 0; }
    else { card = pendingOut(k, prompt); }
    try {
      const body = { kind: k, prompt };
      if (k === 'chat') body.history = thread.slice(0, -1).slice(-10);
      const r = await api('/api/app/generate', body);
      const o = { at: Date.now(), kind: k, prompt, cost: r.cost, test: r.test, url: r.url, text: r.text };
      if (k === 'chat') { thread.push({ role: 'assistant', content: r.text, cost: r.cost, test: r.test }); renderThread(); }
      else { outs.unshift(o); outs = outs.slice(0, 12); try { localStorage.setItem(key('outs'), JSON.stringify(outs)); } catch { outs = outs.slice(0, 4); } fillOut(card, o); }
      log({ amt: -r.cost, what: `${k === 'chat' ? 'Chat reply' : NAME[k]}: ${prompt}`, test: r.test });
      if (r.balance) { ME.credits = r.balance.credits; ME.real = r.balance.real; ME.test = r.balance.test; paintSide(); }
      S.state(true).catch(() => {});
    } catch (err) {
      const msg = err.status === 502 || err.status === 503 ? err.message + ' Your credits came back.' : err.message;
      if (k === 'chat') { thread.pop(); renderThread(); gin.value = prompt; gerr.textContent = msg; }
      else if (card) { card.remove(); paintStarters(); gerr.textContent = msg; }
    } finally { busy = false; go.classList.remove('busy'); paintUse(); }
  });
  function pendingOut(k, prompt) {
    const el = document.createElement('article'); el.className = 'out card' + (k === 'video' ? ' wide' : '');
    el.innerHTML = `<div class="out-media pending${k === 'video' ? ' v' : ''}"><span class="wait">${k === 'video' ? 'Making your video. This can take a few minutes.' : 'Making your picture…'}</span></div><div class="out-meta"><p>${esc(prompt)}</p><span>${ST.cost[k]} credits</span></div>`;
    $('[data-outs]').prepend(el); paintStarters(); return el;
  }
  function outHTML(o) {
    const media = o.test ? `<div class="standin">${o.kind === 'video' ? '<video src="img/pool.mp4" poster="img/pool.jpg" muted loop playsinline controls></video>' : `<img src="img/ex-${SAMPLES[o.at % SAMPLES.length]}.webp" alt="A sample picture, not made from your words">`}<p>Sample. Real ones start at launch.</p></div>` : o.kind === 'video' ? `<video src="${esc(o.url)}" controls playsinline loop muted></video>` : `<img src="${esc(o.url)}" alt="${esc(o.prompt)}">`;
    return `<div class="out-media${o.kind === 'video' ? ' v' : ''}">${media}</div><div class="out-meta"><p title="${esc(o.prompt)}">${esc(o.prompt)}</p><span>${o.cost} credit${o.cost === 1 ? '' : 's'} · ${clock(o.at)}</span></div>`;
  }
  function fillOut(el, o) { el.className = 'out card fresh' + (o.kind === 'video' ? ' wide' : ''); el.innerHTML = outHTML(o); }
  function renderOuts() { $('[data-outs]').innerHTML = outs.map(o => `<article class="out card${o.kind === 'video' ? ' wide' : ''}">${outHTML(o)}</article>`).join(''); paintStarters(); }
  function renderThread(typing) {
    const t = $('[data-thread]');
    t.hidden = kind !== 'chat' || !thread.length;
    t.innerHTML = `<div class="thread-head"><span>Chat</span><button class="link-btn" type="button" data-newchat>New chat</button></div>` +
      thread.map(m => `<div class="msg ${m.role === 'user' ? 'me' : 'ai'}">${esc(m.content)}${m.role !== 'user' ? `<span class="m-meta">${m.test ? 'Sample · ' : ''}${m.cost} credit${m.cost === 1 ? '' : 's'}</span>` : ''}</div>`).join('') +
      (typing ? '<div class="msg ai typing">Writing…</div>' : '');
    $('[data-newchat]', t).addEventListener('click', () => { thread = []; renderThread(); gin.focus(); });
    const last = t.lastElementChild; if (last && typing !== undefined) last.scrollIntoView({ block: 'nearest', behavior: RM ? 'auto' : 'smooth' });
  }

  /* ---------- send ---------- */
  const sendForm = $('[data-send]'), toIn = $('[data-to]'), toField = $('[data-to-field]'), amt = $('[data-amt]'), hold = $('[data-hold]'), holdLab = $('[data-hold-lab]'), note = $('[data-send-note]');
  const fromDies = $('[data-from-dies]'), toDies = $('[data-to-dies]');
  const strip = n => { const i = document.createElement('span'); i.className = 'st-strip'; i.style.setProperty('--i', n); return i; };
  // four places on each side, one picture: a strip that leaves yours takes the same place on theirs
  function stack(el, has) { el.innerHTML = [0, 1, 2, 3].map(i => `<span class="st-slot" style="--i:${i}"></span>`).join(''); [0, 1, 2, 3].filter(has).forEach(i => el.appendChild(strip(i))); }
  let toCount = 0, sentLab = 0;
  function paintStacks() { stack(fromDies, i => (!ME || ME.credits > 0) && i < 4 - toCount); stack(toDies, i => i >= 4 - toCount); }
  paintStacks();
  const clampAmt = () => { const v = Math.max(1, Math.min(100000, Math.round(Number(String(amt.value).replace(/[^\d]/g, '')) || 1))); amt.value = v; return v; };
  $$('[data-step]', sendForm).forEach(b => b.addEventListener('click', () => { amt.value = Math.max(1, clampAmt() + Number(b.dataset.step)); paintSend(); }));
  amt.addEventListener('change', () => { clampAmt(); paintSend(); });
  amt.addEventListener('input', paintSend);
  toIn.addEventListener('input', () => { if (toCount) { toCount = 0; paintStacks(); } toField.classList.remove('bad'); const ok = isAddr(toIn.value.trim()) && (!ME || toIn.value.trim() !== ME.wallet); $('[data-to-n]').textContent = ok ? short(toIn.value.trim()) : '\u00a0'; });
  function paintSend() {
    if (!ME) return;
    const n = Number(amt.value) || 0;
    if (!sentLab) holdLab.textContent = n > ME.credits ? `You have ${fmt(ME.credits)} credits` : `Hold to send ${fmt(n)}`;
    $('[data-from-n]').textContent = `${fmt(ME.credits)} credits`;
    $('[data-lim-send]').textContent = ST.limits.sendPerHour;
    paintStacks();
  }
  let holdT = null, sending = false;
  const cancelHold = () => { clearTimeout(holdT); holdT = null; hold.classList.remove('holding'); };
  function startHold(e) {
    if (sending || !ME) return;
    if (sentLab) { clearTimeout(sentLab); sentLab = 0; paintSend(); }
    const to = toIn.value.trim(), n = clampAmt();
    if (!isAddr(to)) { toField.classList.add('bad'); note.textContent = 'Paste the Solana wallet you want to send to.'; toIn.focus(); return; }
    if (to === ME.wallet) { toField.classList.add('bad'); note.textContent = 'That’s your own wallet.'; return; }
    if (n > ME.credits) { note.textContent = `You have ${fmt(ME.credits)} credits.`; return; }
    note.textContent = 'Keep holding…'; hold.classList.add('holding');
    holdT = setTimeout(() => { holdT = null; commitSend(to, n); }, RM ? 400 : 1200);
  }
  const early = () => { if (holdT) { cancelHold(); note.textContent = 'Let go too early. Hold for a second to send.'; } };
  hold.addEventListener('pointerdown', e => { if (e.button !== 0) return; hold.setPointerCapture(e.pointerId); startHold(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => hold.addEventListener(ev, early));
  hold.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startHold(e); } });
  hold.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') early(); });
  async function commitSend(to, n) {
    sending = true; holdLab.textContent = 'Sending…';
    try {
      const r = await api('/api/app/send', { to, credits: n });
      hold.classList.remove('holding'); holdLab.textContent = `Sent ${fmt(r.sent)}`;
      clearTimeout(sentLab); sentLab = setTimeout(() => { sentLab = 0; paintSend(); }, 2200);
      note.textContent = `Sent ${fmt(r.sent)} ${r.test ? 'test ' : ''}credits to ${short(r.to)}.`;
      await flyDie();
      $('[data-to-n]').textContent = `+${fmt(r.sent)}`;
      log({ amt: -r.sent, what: `Sent to ${short(r.to)}`, test: r.test });
      if (r.balance) { ME.credits = r.balance.credits; ME.real = r.balance.real; ME.test = r.balance.test; paintSide(); }
      S.state(true).catch(() => {});
    } catch (e) { hold.classList.remove('holding'); note.textContent = e.message; }
    finally { sending = false; paintSend(); }
  }
  async function flyDie() {
    if (toCount >= 3) toCount = 0;
    paintStacks();
    const box = $('.stacks'), edge = box.getBoundingClientRect().top, clear = parseFloat(getComputedStyle(box).scrollMarginTop) || 0;
    if (edge < clear) { box.scrollIntoView({ block: 'start', behavior: RM ? 'auto' : 'smooth' }); await new Promise(r => setTimeout(r, RM ? 0 : 420)); }
    const i = 3 - toCount, from = $$('.st-strip', fromDies).find(x => x.style.getPropertyValue('--i') === String(i)), slot = $$('.st-slot', toDies)[i];
    if (from) {
      const a = from.getBoundingClientRect(), b = slot.getBoundingClientRect(), dx = b.left - a.left, dy = b.top - a.top;
      const fly = strip(i); fly.className = 'flydie'; fly.style.left = a.left + 'px'; fly.style.top = a.top + 'px'; document.body.appendChild(fly); from.remove();
      await fly.animate([{ transform: 'none' }, { transform: `translate(${dx * .5}px, ${dy - 44}px) rotate(5deg)`, offset: .5 }, { transform: `translate(${dx}px, ${dy}px)` }], { duration: RM ? 1 : 700, easing: 'cubic-bezier(.65,0,.35,1)' }).finished.catch(() => {});
      fly.remove();
    }
    toCount += 1; paintStacks(); landed();
  }
  // "Landed" by Bencho (bencho.dev), the same sound as the home page. It only follows a press.
  let ac = null;
  function landed() {
    try {
      ac = ac || new AudioContext(); ac.resume().catch(() => {});
      [[330, 120, .018, 0], [784, 120, .04, 70], [1047, 130, .04, 140], [1319, 520, .044, 210]].forEach(([hz, ms, vol, at], n) => {
        const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + .005 + at / 1000, e = t + ms / 1000;
        o.type = n ? 'sine' : 'triangle'; o.frequency.setValueAtTime(hz, t); if (!n) o.frequency.exponentialRampToValueAtTime(620, e);
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .006); g.gain.exponentialRampToValueAtTime(.0001, e);
        o.connect(g).connect(ac.destination); o.start(t); o.stop(e + .02);
      });
    } catch { /* no audio here */ }
  }

  /* ---------- pool ---------- */
  const openF = $('[data-open]'), pkinds = $('[data-pkinds]'), placeP = S.seg(pkinds), goal = $('[data-goal]'), oerr = $('[data-oerr]'), oprompt = $('[data-oprompt]');
  let pkind = 'video';
  $$('[data-pkind]', pkinds).forEach(b => b.addEventListener('click', () => {
    pkind = b.dataset.pkind;
    $$('[data-pkind]', pkinds).forEach(x => { const on = x === b; x.setAttribute('aria-checked', on); x.setAttribute('aria-pressed', on); });
    placeP(); goal.value = ST.cost[pkind]; paintPoolForm();
  }));
  const clampGoal = () => { const lo = ST.cost[pkind], hi = ST.limits.poolMaxGoal; const v = Math.max(lo, Math.min(hi, Math.round(Number(String(goal.value).replace(/[^\d]/g, '')) || lo))); goal.value = v; return v; };
  $$('[data-gstep]', openF).forEach(b => b.addEventListener('click', () => { goal.value = (Number(goal.value) || 0) + Number(b.dataset.gstep); clampGoal(); paintPoolForm(); }));
  goal.addEventListener('change', () => { clampGoal(); paintPoolForm(); });
  function paintPoolForm() {
    if (!ST) return;
    if (!goal.value) goal.value = ST.cost[pkind];
    const g = Number(goal.value) || ST.cost[pkind], c = ST.cost[pkind];
    $('[data-goal-note]').textContent = g > c ? `One ${NAME[pkind].toLowerCase()} costs ${c}. The extra ${fmt(g - c)} goes back to everyone when it fills.` : `One ${NAME[pkind].toLowerCase()} costs ${c} credits. Goal: ${c} to ${fmt(ST.limits.poolMaxGoal)}.`;
    $('[data-lim-hours]').textContent = ST.limits.poolHours;
    if (!$('[data-oerr]').classList.contains('neutral')) $('[data-open-go]').disabled = !!(ST.paused || (ST.live && !ST.ready[pkind]));
  }
  openF.addEventListener('submit', async e => {
    e.preventDefault(); oerr.textContent = '';
    const prompt = oprompt.value.trim();
    if (!prompt) { oerr.textContent = 'Say what the pool should make.'; oprompt.focus(); return; }
    const b = $('[data-open-go]'); b.classList.add('busy'); b.disabled = true;
    try {
      const r = await api('/api/app/pool/open', { kind: pkind, prompt, goal: clampGoal() });
      S.toast('Pool open. Add credits or share it.'); oprompt.value = '';
      log({ amt: 0, what: `Opened a ${NAME[pkind].toLowerCase()} pool: ${prompt}`, test: r.pool && r.pool.test });
      lastSig = ''; loadPools();
    } catch (err) { oerr.textContent = err.message; }
    finally { b.classList.remove('busy'); paintPoolForm(); }
  });
  let poolT = null, lastSig = '', seenStatus = {};
  async function loadPools() {
    clearTimeout(poolT);
    let j = null; try { j = await api('/api/app/pools'); } catch (e) { $('[data-pools-note]').textContent = e.message; }
    if (j) {
      const sig = JSON.stringify([j.open, j.filled.slice(0, 6), j.mine]);
      if (sig !== lastSig) { lastSig = sig; renderPools(j); }
    }
    const running = j && [...j.open, ...(j.mine || [])].some(p => p.status === 'running');
    poolT = setTimeout(loadPools, running ? 2500 : 15000);
  }
  function poolRow(p) {
    const pct = Math.min(1, p.raised / p.goal), n = (p.contributors || []).length, left = p.closesAt ? p.closesAt - Date.now() : 0;
    const st = p.status;
    const when = st === 'open' ? (left > 3600000 ? `Closes in ${Math.ceil(left / 3600000)} h` : `Closes in ${Math.max(1, Math.round(left / 60000))} min`) : st === 'running' ? 'Filled. Making it now…' : st === 'filled' ? 'Filled ' + ago(p.closedAt || p.at) : st === 'failed' ? 'It couldn’t be made. Everyone got their credits back.' : 'Didn’t fill in time. Everyone got their credits back.';
    const out = st === 'filled' ? (p.url ? `<div class="pc-out">${p.kind === 'video' ? `<video src="${esc(p.url)}" controls muted loop playsinline></video>` : `<img src="${esc(p.url)}" alt="Output of this pool: ${esc(p.prompt)}">`}</div>` : p.text ? `<p class="small" style="white-space:pre-wrap;color:var(--ink)">${esc(p.text.slice(0, 600))}</p>` : '') : '';
    return `<article class="prow card state-${st}" data-pid="${esc(p.id)}">
      <div class="prow-top"><span class="tag">${NAME[p.kind] || esc(p.kind)}${p.test ? ' · test' : ''}</span><span class="small">${when}</span></div>
      <p class="prow-prompt">“${esc(p.prompt)}”</p>${out}
      <div class="prow-nums"><span><b>${fmt(p.raised)}</b> of ${fmt(p.goal)} credits</span>${p.mine ? `<span>You put in ${fmt(p.mine)}</span>` : ''}</div>
      <div class="bar2"><i style="--p:${pct}"></i></div>
      <div class="pc-who"><div class="faces">${(p.contributors || []).slice(0, 9).map(() => '<span data-face></span>').join('')}</div><span class="pc-count">${n ? `<b>${n}</b>wallet${n === 1 ? '' : 's'} in${p.opener ? ' · you opened it' : ''}` : (p.opener ? 'Opened by you · no credits in yet' : 'No credits in yet')}</span></div>
      ${st === 'open' ? `<div class="prow-act"><div class="stepper" role="group" aria-label="Credits to add"><button type="button" aria-label="Less" data-pstep="-5">&minus;</button><input class="tnum" inputmode="numeric" aria-label="Credits to add" value="${Math.min(10, p.goal - p.raised)}" data-pamt><button type="button" aria-label="More" data-pstep="5">+</button></div><button class="btn soft sm" type="button" data-padd>Add credits</button><span class="small">Needs ${fmt(p.goal - p.raised)} more</span></div><p class="err" data-perr role="alert"></p>` : ''}
      ${st === 'filled' ? '<span class="stamp">FILLED</span>' : ''}
    </article>`;
  }
  function wire(root, list) {
    $$('[data-pid]', root).forEach(el => {
      const p = list.find(x => x.id === el.dataset.pid); if (!p) return;
      $$('[data-face]', el).forEach((f, i) => { const d = S.chip(p.contributors[i].wallet); f.replaceWith(d); });
      const st = $('.stamp', el); if (st && seenStatus[p.id] && seenStatus[p.id] !== 'filled' && !RM) st.classList.add('hit');
      seenStatus[p.id] = p.status;
      const inp = $('[data-pamt]', el);
      $$('[data-pstep]', el).forEach(b => b.addEventListener('click', () => { inp.value = Math.max(1, Math.min(p.goal - p.raised, (Number(inp.value) || 0) + Number(b.dataset.pstep))); }));
      const add = $('[data-padd]', el);
      if (add) add.addEventListener('click', async () => {
        const n = Math.max(1, Math.round(Number(inp.value) || 0)), err = $('[data-perr]', el);
        if (n > ME.credits) { err.textContent = `You have ${fmt(ME.credits)} credits.`; return; }
        add.classList.add('busy'); add.disabled = true; err.textContent = '';
        try {
          const r = await api('/api/app/pool/add', { id: p.id, credits: n });
          log({ amt: -r.added, what: `Added to a ${NAME[p.kind].toLowerCase()} pool: ${p.prompt}`, test: p.test });
          S.toast(r.pool && r.pool.status === 'running' ? 'That filled it. It’s being made.' : `Added ${fmt(r.added)} credits`);
          if (r.balance) { ME.credits = r.balance.credits; ME.real = r.balance.real; ME.test = r.balance.test; paintSide(); }
          S.state(true).catch(() => {}); lastSig = ''; loadPools();
        } catch (e) { err.textContent = e.message; add.classList.remove('busy'); add.disabled = false; }
      });
    });
  }
  function renderPools(j) {
    const pl = $('[data-plist]'), mine = $('[data-mine]');
    $('[data-pools-note]').textContent = j.open.length ? `${j.open.length} open, fullest first` : '';
    const mineOpen = j.open.filter(p => p.opener).length, full = mineOpen >= ST.limits.poolMaxOpen;
    $('[data-open-go]').disabled = full || !!(ST.paused || (ST.live && !ST.ready[pkind]));
    const on = $('[data-oerr]'); if (full) { on.textContent = `You have ${mineOpen} open pools, the most at once. Open another when one fills or closes.`; on.classList.add('neutral'); } else if (on.classList.contains('neutral')) { on.textContent = ''; on.classList.remove('neutral'); }
    pl.innerHTML = j.open.length ? j.open.map(poolRow).join('') : `<div class="card pempty"><b>No open pools.</b><span class="small">Open one for something bigger than your slice. Holders chip in and everyone sees the result.</span></div>`;
    wire(pl, j.open);
    const m = (j.mine || []).filter(p => p.status !== 'open');
    $('[data-mine-head]').hidden = !m.length;
    mine.innerHTML = m.map(poolRow).join(''); wire(mine, m);
  }

  /* ---------- boot: query + draft from the landing page ---------- */
  function boot() {
    const q = new URLSearchParams(location.search);
    let draft = null; try { draft = JSON.parse(sessionStorage.getItem('slice:draft') || 'null'); sessionStorage.removeItem('slice:draft'); } catch {}
    const k = (draft && draft.kind) || q.get('kind');
    setKind(KINDS.includes(k) ? k : 'image');
    if (draft && draft.prompt) { gin.value = draft.prompt.slice(0, 1200); $('[data-gcount]').textContent = gin.value.length; }
    const t = q.get('tab');
    tab(['use', 'send', 'pool', 'hist'].includes(t) ? t : 'use');
    if (draft && draft.prompt) gin.focus();
    renderHist(); renderOuts();
  }
});
