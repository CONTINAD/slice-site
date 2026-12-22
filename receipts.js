/* $SLICE receipts: totals, wallets and the live log. Real data only; clean empty states before launch. */
'use strict';
document.addEventListener('DOMContentLoaded', () => {
  const { $, $$, api, fmt, esc, clock, short, ago, RM } = S;
  const kpis = $('[data-kpis]'), logEl = $('[data-log]'), wallets = $('[data-wallets]'), status = $('[data-status]');
  const NAMES = { Claim: 'Fees in', 'Top-up': 'AI bought', Split: 'Split', Send: 'Send', Pool: 'Pool' };
  let filter = 'all', data = null, seen = null, shown = 30;

  const K = [
    { label: 'Fees claimed', v: t => t.claimedSol, d: 2, unit: 'SOL', s: (t, j) => t.claims ? `<b>${fmt(t.claims)}</b> claims, <b>$${fmt(t.claimedUsd, 2)}</b>` : j.coin ? 'No claims yet' : 'The first one lands at launch', series: j => j.claims.map(x => x.sol) },
    { label: 'Splits', v: t => t.splits, d: 0, s: (t, j) => j.splits[0] ? `Last one ${clock(j.splits[0].at)}, <b>${fmt(j.splits[0].wallets)}</b> wallets` : j.coin ? `One every ${j.splitEveryMin} minutes` : `One every ${j.splitEveryMin} minutes after launch`, series: j => j.splits.map(x => x.wallets) },
    { label: 'Credits given out', v: t => t.creditsSplit, d: 0, s: (t, j) => t.creditsSplit ? `<b>$${fmt(t.creditsSplit / 100, 2)}</b> of AI` : '1 credit is $0.01 of AI', series: j => j.splits.map(x => x.credits) },
    { label: 'Sent and pooled', v: t => t.creditsSent + t.creditsPooled, d: 0, s: t => (t.sends || t.pools) ? `<b>${fmt(t.sends)}</b> sends, <b>${fmt(t.pools)}</b> pools` : t.coin === false ? 'Holders move credits after launch' : 'No sends or pools yet', series: j => [...j.sends, ...j.pools].sort((a, b) => b.at - a.at).map(x => x.credits) },
  ];
  kpis.innerHTML = K.map(k => `<div class="kpi"><span class="label">${k.label}</span><span class="k-v zero"><span data-kv></span>${k.unit ? `<small>${k.unit}</small>` : ''}</span><span class="k-s" data-ks></span><span class="ticks" aria-hidden="true">${'<i></i>'.repeat(12)}</span></div>`).join('');
  const odos = $$('[data-kv]', kpis).map(el => S.odometer(el, { stagger: 50, from: 'zero' }));

  function paintKpis(j) {
    const t = j.totals;
    K.forEach((k, i) => {
      const cell = kpis.children[i], v = k.v(t) || 0;
      odos[i].set(fmt(v, v ? k.d : 0));
      $('.k-v', cell).classList.toggle('zero', !v);
      $('.k-v', cell).classList.toggle('pre', !j.coin);
      $('.ticks', cell).hidden = !k.series(j).length;
      $('[data-ks]', cell).innerHTML = k.s(t, j);
      // the last 12 events, oldest left; the newest one is ink
      const ser = k.series(j).slice(0, 12).reverse(), max = Math.max(1, ...ser);
      $$('.ticks i', cell).forEach((tick, n) => {
        const x = ser[n - (12 - ser.length)];
        tick.className = x != null ? 'on' + (n === 11 ? ' last' : '') : '';
        tick.style.height = x != null ? (30 + 70 * x / max).toFixed(0) + '%' : '30%';
      });
    });
  }

  function paintWallets(j) {
    const row = (name, addr, note) => `<div class="wcard card"><span class="label">${name}</span>${addr ? `<span class="w-act"><button class="btn sm ghost copy" type="button" data-copy="${esc(addr)}"><span class="ic">${S.ICON.copy}${S.ICON.ok}</span><span data-lab>Copy</span></button><a class="btn sm ghost" href="https://solscan.io/account/${esc(addr)}" target="_blank" rel="noopener">Solscan</a></span>` : ''}<span class="w-addr${addr ? '' : ' empty'}">${addr ? esc(addr) : note}</span></div>`;
    wallets.innerHTML = row('Fee wallet', j.feeWallet, 'Shown once $SLICE launches') + row(`AI wallet${j.aiBalanceUsd != null && j.aiWallet ? ` · $${fmt(j.aiBalanceUsd, 2)} of AI left` : ''}`, j.aiWallet, 'Shown once the first top-up runs');
    $$('[data-copy]', wallets).forEach(b => b.addEventListener('click', () => S.copyText(b, b.dataset.copy)));
  }

  function rows(j) {
    const out = [];
    j.claims.forEach(c => out.push({ at: c.at, k: 'Claim', w: `<b>${fmt(c.sol, 3)} SOL</b> creator fees claimed${c.usd ? ` ($${fmt(c.usd, 2)})` : ''}`, link: c.signature && 'https://solscan.io/tx/' + c.signature, id: 'c' + c.signature }));
    j.topups.forEach(c => out.push({ at: c.at, k: 'Top-up', w: `<b>$${fmt(c.usd, 2)}</b> of AI bought${c.provider ? ' from ' + esc(c.provider) : ''}${c.sol ? ` for ${fmt(c.sol, 3)} SOL` : ''}`, link: c.signature && 'https://solscan.io/tx/' + c.signature, id: 't' + (c.signature || c.at) }));
    j.splits.forEach(c => out.push({ at: c.at, k: 'Split', w: `<b>${fmt(c.credits)} credits</b> split between ${fmt(c.wallets)} wallet${c.wallets === 1 ? '' : 's'}${c.returned ? `, ${fmt(c.returned)} returned by sellers` : ''}`, id: 's' + c.at }));
    j.sends.forEach(c => out.push({ at: c.at, k: 'Send', w: `<b>${fmt(c.credits)} credits</b> ${esc(c.from)} to ${esc(c.to)}`, id: 'd' + c.at + c.from }));
    j.pools.forEach(c => out.push({ at: c.at, k: 'Pool', w: `<b>${fmt(c.credits)} credits</b> from ${fmt(c.wallets)} wallets made a ${esc(c.kind)}`, id: 'p' + c.pool }));
    return out.sort((a, b) => b.at - a.at);
  }
  // before the first move: what will print here and where its proof lives, instead of a table of dashes
  const KINDS = [['Claim', 'Creator fees claimed from pump.fun, in SOL', 'Solscan link'], ['Top-up', 'AI bought with those fees', 'Solscan link'], ['Split', 'How many credits went out, and to how many wallets', 'Listed here'], ['Send', 'Credits one wallet sent another', 'Listed here'], ['Pool', 'What a pool made, and how many wallets paid', 'Listed here']];
  function paintLog() {
    const all = rows(data), list = all.filter(r => filter === 'all' || r.k === filter);
    document.body.classList.toggle('noreceipts', !all.length);
    $('[data-log-h]').textContent = all.length ? 'Live log' : 'What shows up here';
    if (!all.length) {
      logEl.innerHTML = `<div class="lhead lkinds"><span>Receipt</span><span>What it shows</span><span>Proof</span></div>` + KINDS.map(k => `<div class="lrow lkinds"><span class="l-k">${NAMES[k[0]]}</span><span class="l-w">${k[1]}</span><span class="l-p">${k[2]}</span></div>`).join('');
      return;
    }
    if (!list.length) { logEl.innerHTML = `<div class="lempty"><b>None of these yet.</b></div>`; return; }
    const fresh = seen ? list.filter(r => !seen.has(r.id)).slice(0, 1) : [];
    const page = list.slice(0, shown);
    logEl.innerHTML = '<div class="lhead"><span>Time</span><span>Receipt</span><span>What happened</span><span>Proof</span></div>' + page.map((r, i) => {
      const o = i < 8 ? 1 : Math.max(.45, 1 - (i - 8) * .04); // older rows fade
      return `<div class="lrow${fresh.includes(r) && !RM ? ' typing' : ''}" style="--o:${o.toFixed(2)}"><span class="l-t" title="${new Date(r.at).toLocaleString('en-GB')}">${clock(r.at)}</span><span class="l-k">${NAMES[r.k]}</span><span class="l-w">${r.w}</span>${r.link ? `<a href="${r.link}" target="_blank" rel="noopener">Solscan ${S.ICON.out}</a>` : '<span class="l-t" style="justify-self:end">' + ago(r.at) + '</span>'}</div>`;
    }).join('') + (list.length > shown ? `<div class="more"><button class="btn sm ghost" type="button" data-more>Show ${Math.min(30, list.length - shown)} more</button></div>` : '');
    const m = $('[data-more]', logEl); if (m) m.addEventListener('click', () => { shown += 30; paintLog(); });
  }

  const fseg = $('[data-filter]'), placeF = S.seg(fseg);
  $$('[data-f]', fseg).forEach(b => b.addEventListener('click', () => {
    filter = b.dataset.f; shown = 30;
    $$('[data-f]', fseg).forEach(x => x.setAttribute('aria-selected', x === b)); placeF();
    if (data) paintLog();
  }));

  async function load() {
    try {
      const j = await api('/api/app/receipts');
      data = j;
      status.innerHTML = !j.coin ? '<span class="dot"></span>Nothing to show yet. It starts at launch.' : !j.live ? '<span class="dot"></span>Launched, still in test mode. Real receipts start when it goes live.' : `<span class="dot"></span>Live. Updated ${clock(Date.now())}.`;
      status.classList.toggle('live', !!(j.coin && j.live));
      paintKpis(j); paintWallets(j); paintLog();
      seen = new Set(rows(j).map(r => r.id));
    } catch (e) { status.textContent = e.message; if (!data) logEl.innerHTML = `<div class="lempty"><b>Couldn’t load the receipts.</b><span class="small">${esc(e.message)}</span></div>`; }
    setTimeout(load, 20000);
  }
  load();
});
