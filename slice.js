/* $SLICE shared front end: API, wallet sign-in, odometer, live clock, CA panel. Classic script, exposes window.S. */
'use strict';
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const CFG = window.SITE_CONFIG || { ca: '', buyUrl: '', xUrl: '', telegramUrl: '', discordUrl: '', chartUrl: '', appUrl: '', minHoldTokens: 50000, minHoldMin: 30 };
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const b58 = bytes => { let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b); let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b === 0) s = '1' + s; else break; } return s; };
  const isAddr = s => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(s || '').trim());
  const short = a => a ? a.slice(0, 4) + '…' + a.slice(-4) : '';
  const fmt = (n, d = 0) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000); if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago'; };

  async function api(p, body) {
    let r;
    try {
      r = await fetch(p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' } : { credentials: 'same-origin', cache: 'no-store' });
    } catch { throw Object.assign(new Error('Can’t reach the server. Check your connection and try again.'), { status: 0 }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Try again.'), { status: r.status, body: j });
    return j;
  }

  // ---- state (engine settings + me), shared by every page ----
  let ST = null, stP = null;
  const subs = [];
  function state(force) {
    if (!force && stP) return stP;
    stP = api('/api/app/state').then(j => { ST = j; subs.forEach(f => { try { f(j); } catch (e) { console.error(e); } }); return j; }).catch(e => { stP = null; throw e; });
    return stP;
  }
  const onState = f => { subs.push(f); if (ST) f(ST); };

  // ---- odometer: digits roll in columns, other characters swap ----
  function odometer(el, opts = {}) {
    el.classList.add('odo');
    let cur = null;
    const sr = document.createElement('span'); sr.className = 'sr';
    function set(text, o = {}) {
      text = String(text);
      if (text === cur) return;
      const prev = cur; cur = text;
      const instant = RM || o.instant || prev === null && opts.instantFirst;
      el.textContent = '';
      const chars = [...text];
      let digitIdx = 0; const nDigits = chars.filter(c => /\d/.test(c)).length;
      chars.forEach((c, i) => {
        if (/\d/.test(c)) {
          const col = document.createElement('span'); col.className = 'col'; col.setAttribute('aria-hidden', 'true');
          const strip = document.createElement('span');
          for (let k = 0; k < 10; k++) { const d = document.createElement('i'); d.textContent = k; strip.appendChild(d); }
          col.appendChild(strip); el.appendChild(col);
          const target = Number(c);
          const from = prev && /\d/.test(prev[i] || '') && prev.length === text.length ? Number(prev[i]) : (opts.from === 'zero' ? 0 : (target + 6) % 10);
          const fromIdx = instant ? target : from;
          strip.style.transition = 'none';
          strip.style.transform = `translateY(-${fromIdx}em)`;
          if (!instant) {
            const order = nDigits - 1 - digitIdx;
            strip.style.setProperty('--odo-delay', (order * (opts.stagger || 70)) + 'ms');
            requestAnimationFrame(() => requestAnimationFrame(() => { strip.style.transition = ''; strip.style.transform = `translateY(-${target}em)`; }));
          }
          digitIdx++;
        } else {
          const s = document.createElement('span'); s.className = 'ch'; s.textContent = c; s.setAttribute('aria-hidden', 'true'); el.appendChild(s);
        }
      });
      sr.textContent = text; el.appendChild(sr);
    }
    return { set, get value() { return cur; } };
  }

  // ---- toast ----
  let toastEl, toastT;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 3200);
  }

  // ---- tiny die chip tinted from a wallet (thin-film hue band 250-320) ----
  function hue(w) { let h = 0; for (const c of String(w)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 250 + (h % 90); }
  function chip(w) {
    const d = document.createElement('span'); d.className = 'chipdie'; d.style.setProperty('--h', hue(w));
    d.textContent = String(w).replace(/[^A-Za-z0-9]/g, '').slice(0, 2); d.title = w; return d;
  }

  // ---- wallets ----
  const WALLETS = [
    ['Phantom', () => (window.phantom && window.phantom.solana) || (window.solana && window.solana.isPhantom ? window.solana : null), 'https://phantom.com/download'],
    ['Solflare', () => window.solflare && window.solflare.isSolflare ? window.solflare : null, 'https://solflare.com/download'],
    ['Backpack', () => (window.backpack && window.backpack.solana) || null, 'https://backpack.app/download'],
  ];
  const mobile = /iphone|ipad|android/i.test(navigator.userAgent);
  let sheet;
  function ensureSheet() {
    if (sheet) return sheet;
    sheet = document.createElement('dialog'); sheet.className = 'sheet'; sheet.setAttribute('aria-labelledby', 'sheet-h');
    sheet.innerHTML = `<div class="sheet-in"><div class="sheet-head"><div><h2 class="h3" id="sheet-h">Choose a wallet</h2><p class="small" data-sheet-sub style="margin-top:6px"></p></div>
      <button class="sheet-close" type="button" aria-label="Close" data-sheet-x><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>
      <div class="wallet-list" data-sheet-list></div><p class="err" data-sheet-err role="alert"></p></div>`;
    document.body.appendChild(sheet);
    $('[data-sheet-x]', sheet).addEventListener('click', () => sheet.close());
    sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
    return sheet;
  }
  // mode 'connect': read the address only. mode 'sign': Sign-In With Solana (one signature, no transaction).
  function pickWallet(mode) {
    return new Promise((resolve, reject) => {
      const d = ensureSheet(); const list = $('[data-sheet-list]', d); list.innerHTML = ''; $('[data-sheet-err]', d).textContent = '';
      $('[data-sheet-sub]', d).textContent = mode === 'sign' ? 'You sign one message to prove the wallet is yours. It is not a transaction and costs nothing.' : 'We only read your address. Nothing is signed.';
      let any = false, settled = false;
      for (const [name, get, dl] of WALLETS) {
        const p = get(); const el = document.createElement(p ? 'button' : 'a');
        if (p) {
          any = true; el.type = 'button'; el.className = 'det';
          el.innerHTML = `<span>${name}</span><small>Detected</small>`;
          el.addEventListener('click', async () => {
            try {
              const wallet = await connect(p);
              if (mode === 'sign') await signIn(p, wallet);
              settled = true; d.close(); resolve(wallet);
            } catch (e) {
              $('[data-sheet-err]', d).textContent = e && (e.code === 4001 || /reject|declin|cancel/i.test(e.message || '')) ? 'Cancelled in the wallet.' : (e.message || 'That didn’t work. Try again.');
            }
          });
        } else { el.href = dl; el.target = '_blank'; el.rel = 'noopener'; el.innerHTML = `<span>${name}</span><small>Get it</small>`; }
        list.appendChild(el);
      }
      if (!any && mobile) {
        const here = encodeURIComponent(location.href), ref = encodeURIComponent(location.origin);
        for (const [label, href] of [['Open in Phantom', `https://phantom.app/ul/browse/${here}?ref=${ref}`], ['Open in Solflare', `https://solflare.com/ul/v1/browse/${here}?ref=${ref}`]]) {
          const a = document.createElement('a'); a.href = href; a.innerHTML = `<span>${label}</span><small>Opens the wallet app</small>`; list.prepend(a);
        }
      }
      d.addEventListener('close', () => { if (!settled) reject(Object.assign(new Error('closed'), { closed: true })); }, { once: true });
      d.showModal();
    });
  }
  async function connect(p) {
    const r = await p.connect(); const pk = (r && r.publicKey) || p.publicKey; const wallet = pk && pk.toString();
    if (!wallet) throw new Error('The wallet didn’t share an address.');
    return wallet;
  }
  async function signIn(p, wallet) {
    const { nonce, message } = await api('/api/app/nonce', { wallet });
    const signed = await p.signMessage(new TextEncoder().encode(message), 'utf8');
    const sig = signed && (signed.signature || signed);
    await api('/api/app/login', { wallet, nonce, signature: b58(new Uint8Array(sig)) });
    await state(true);
    return wallet;
  }
  async function logout() { await api('/api/app/logout', {}).catch(() => {}); await state(true); }

  // ---- brand mark: the cut-die S on its wafer (small master; /img/logo.svg is the large one) ----
  const MARK = `<img src="/favicon.svg" width="24" height="24" alt="">`;
  const ICON = {
    copy: '<svg class="cp" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/></svg>',
    ok: '<svg class="ok" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>',
    out: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5H3.5v9h9V10M9 3h4v4M13 3L7.5 8.5"/></svg>',
    arrow: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"/></svg>',
    wallet: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2.5 4.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-7zm0 0l8-2v2M10.5 9h1.5"/></svg>',
  };

  async function copyText(btn, text) {
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    btn.classList.add('done'); const lab = btn.querySelector('[data-lab]'); const old = lab && lab.textContent; if (lab) lab.textContent = 'Copied';
    setTimeout(() => { btn.classList.remove('done'); if (lab) lab.textContent = old; }, 1600);
  }

  // ---- nav: live next-slice clock + CA chip + scrolled hairline ----
  function nav() {
    const n = $('.nav'); if (!n) return;
    const onScroll = () => n.classList.toggle('scrolled', scrollY > 4);
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
    const chipEl = $('[data-clock]', n); const b = chipEl && $('b', chipEl); const long = chipEl && $('.long', chipEl);
    let odo = b && odometer(b, { stagger: 0 });
    const tick = () => {
      if (!ST || !chipEl) return;
      if (!ST.coin) { chipEl.classList.remove('live'); long.textContent = ''; b.textContent = 'Launching on pump.fun'; odo = null; b.classList.remove('odo'); return; }
      if (!odo) odo = odometer(b, { stagger: 0 });
      chipEl.classList.toggle('live', !ST.paused);
      long.textContent = ST.paused ? 'Paused' : 'Next slice in';
      const per = (ST.splitEveryMin || 5) * 60000; let nx = ST.nextSplit; while (nx <= Date.now()) nx += per;
      odo.set(mmss(nx - Date.now()), { instant: true });
      if (ST.nextSplit - Date.now() < -15000 && !tick.busy) { tick.busy = true; state(true).catch(() => {}).finally(() => { tick.busy = false; }); }
    };
    onState(tick); setInterval(tick, 1000);
    const ca = $('[data-cachip]', n);
    if (ca) {
      if (CFG.ca) { ca.hidden = false; ca.innerHTML = `<span>CA</span><b>${short(CFG.ca)}</b><span class="copy" style="display:inline-flex"><span class="ic">${ICON.copy}${ICON.ok}</span></span>`; ca.setAttribute('aria-label', 'Copy contract address ' + CFG.ca); ca.addEventListener('click', () => copyText(ca.querySelector('.copy'), CFG.ca)); }
      else { ca.hidden = true; ca.addEventListener('click', () => { const t = document.getElementById('launch'); if (t) t.scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }); else location.href = '/#launch'; }); }
    }
    $$('[data-app-link]').forEach(a => { a.href = CFG.appUrl || '/app'; });
    // phones: the section links move into a menu sheet
    const links = $('.nav-links', n);
    let mb = $('.menubtn', n), sh = $('.navsheet', n);
    if (links && !mb) {
      mb = document.createElement('button'); mb.className = 'menubtn'; mb.type = 'button'; mb.setAttribute('aria-expanded', 'false'); mb.setAttribute('aria-controls', 'navsheet'); mb.innerHTML = '<span class="sr">Menu</span><i></i><i></i>';
      sh = document.createElement('div'); sh.className = 'navsheet'; sh.id = 'navsheet'; sh.hidden = true; sh.innerHTML = [...links.querySelectorAll('a')].map(a => `<a href="${a.getAttribute('href')}">${a.textContent}</a>`).join('');
      $('.nav-right', n).appendChild(mb); n.appendChild(sh);
    }
    if (mb && sh) {
      const set = o => { mb.setAttribute('aria-expanded', o); sh.hidden = !o; n.classList.toggle('open', o); };
      mb.addEventListener('click', () => set(sh.hidden));
      sh.addEventListener('click', e => { if (e.target.closest('a')) set(false); });
      addEventListener('keydown', e => { if (e.key === 'Escape' && !sh.hidden) { set(false); mb.focus(); } });
    }
  }

  // ---- "Launching on pump.fun" CA panel ----
  function caPanel(root) {
    if (!root) return;
    const ic = $('.ic', root); if (ic) ic.innerHTML = ICON.copy + ICON.ok;
    const addr = $('[data-ca-addr]', root), cp = $('[data-ca-copy]', root), sol = $('[data-ca-sol]', root), buy = $('[data-ca-buy]', root), head = $('[data-ca-head]', root);
    if (CFG.ca) {
      head.textContent = '$SLICE is live on pump.fun';
      addr.textContent = CFG.ca; addr.classList.remove('empty');
      cp.removeAttribute('aria-disabled'); cp.addEventListener('click', () => copyText(cp, CFG.ca));
      sol.href = 'https://solscan.io/token/' + CFG.ca; sol.removeAttribute('aria-disabled'); sol.removeAttribute('tabindex');
      if (buy && CFG.buyUrl) { buy.href = CFG.buyUrl; buy.hidden = false; }
    } else {
      cp.setAttribute('aria-disabled', 'true'); sol.setAttribute('aria-disabled', 'true'); sol.setAttribute('tabindex', '-1'); sol.removeAttribute('href');
    }
  }

  function footer() {
    const f = $('[data-socials]'); if (!f) return;
    $$('a[data-soc]', f).forEach(a => a.remove());   // safe to run again when the config changes
    for (const [k, label] of [['xUrl', 'X'], ['telegramUrl', 'Telegram'], ['discordUrl', 'Discord'], ['chartUrl', 'Chart']]) {
      if (CFG[k]) { const a = document.createElement('a'); a.href = CFG[k]; a.target = '_blank'; a.rel = 'noopener'; a.textContent = label; a.dataset.soc = ''; f.appendChild(a); }
    }
  }

  // segmented control thumb follows the selected button
  function seg(el) {
    let thumb = $('.thumb', el); if (!thumb) { thumb = document.createElement('span'); thumb.className = 'thumb'; el.prepend(thumb); }
    const place = () => { const on = $('[aria-selected="true"],[aria-pressed="true"]', el); if (!on) return; thumb.style.width = on.offsetWidth + 'px'; thumb.style.transform = `translateX(${on.offsetLeft - 3}px)`; };
    place(); new ResizeObserver(place).observe(el); document.fonts && document.fonts.ready.then(place);
    return place;
  }

  window.S = { $, $$, CFG, RM, api, b58, isAddr, short, fmt, esc, clock, mmss, ago, state, onState, get ST() { return ST; }, odometer, toast, chip, hue, pickWallet, logout, MARK, ICON, copyText, caPanel, seg };
  document.addEventListener('DOMContentLoaded', () => {
    $$('[data-mark]').forEach(m => { if (!m.firstElementChild) m.innerHTML = MARK; });
    nav(); footer(); caPanel(document.querySelector('[data-ca]'));
    state().catch(() => {});
    // Launch day: the server shows the CA within ~10 s of the coin existing on chain. Open pages check every 15 s
    // so it appears without a manual reload. The app is updated in place, so nothing typed there is lost.
    if (!CFG.ca) {
      const poll = setInterval(async () => {
        try {
          const t = await (await fetch('/config.js', { cache: 'no-store' })).text();
          const c = JSON.parse(t.slice(t.indexOf('=') + 1).trim().replace(/;$/, ''));
          if (!c || !isAddr(c.ca)) return;
          clearInterval(poll);
          if (!/^\/app/.test(location.pathname)) return location.reload();
          Object.assign(CFG, c);
          const old = $('[data-cachip]');
          if (old) {
            const chipEl = old.cloneNode(false); old.replaceWith(chipEl); chipEl.hidden = false;
            chipEl.innerHTML = `<span>CA</span><b>${short(CFG.ca)}</b><span class="copy" style="display:inline-flex"><span class="ic">${ICON.copy}${ICON.ok}</span></span>`;
            chipEl.setAttribute('aria-label', 'Copy contract address ' + CFG.ca);
            chipEl.addEventListener('click', () => copyText(chipEl.querySelector('.copy'), CFG.ca));
          }
          footer();
          state(true).catch(() => {});
        } catch { /* next tick */ }
      }, 15000);
    }
  });
})();
