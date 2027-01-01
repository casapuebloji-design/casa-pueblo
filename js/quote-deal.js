/* Closing the price of a quote: a discount or an agreed final price, the profit that is left (Jorge only), and the lock.
   The client sees the discount line only. Office costs come from the Excel that was loaded (data.xl, js/quote-excel.js).
   Commission and warranty (Jorge, 31.12.2026): the designer's percent is taken from the chapters at the price that was closed,
   never from the commission itself or from the warranty; the warranty percent is added after it. */

const QUOTE_DISC = { '': 'בלי הנחה', sum: 'הנחה ב־₪', pct: 'הנחה באחוזים', final: 'מחיר סופי לפני מע"מ', gross: 'מחיר סופי כולל מע"מ' };

function qTotals(d) {
  const sum = qNet(d), rate = d.vat ?? QUOTE_VAT, k = d.disc ? d.disc.k : '', v = d.disc ? Math.max(0, qNum(d.disc.v)) : 0;
  let net = sum, gross = null;
  if (v && k === 'sum') net = sum - Math.round(v);
  else if (v && k === 'pct') net = sum - Math.round((sum * v) / 100);
  else if (v && k === 'final') net = Math.round(v);
  else if (v && k === 'gross') { gross = Math.round(v); net = Math.round(gross / (1 + rate)); }
  const over = net > sum || net < 0; // an agreed price above the quote is not a discount: the chapters have to be updated
  if (over) { net = sum; gross = null; }
  const vat = gross === null ? Math.round(net * rate) : gross - net;
  return { sum, disc: sum - net, net, vat, gross: net + vat, rate: Math.round(rate * 100), over };
}

// Office cost of the quote as it is now: what the Excel said, moved by what was changed here since.
function qCost(d) {
  const missing = [];
  let cost = 0;
  d.chs.filter((c) => c.on).forEach((c) => {
    const x = d.xl.chs[c.cid];
    if (c.mode === 'supplier') { cost += qNum(c.cost); return; }
    if (c.mode === 'lump') {
      const own = x ? x.cost : qCalc(c).cost;
      if (!own && qChSum(c)) missing.push(c.name);
      cost += own;
      return;
    }
    const live = c.items.filter((it) => it.on !== false && qNum(it.q));
    live.filter((it) => !qHas(it.c)).forEach((it) => missing.push(`${c.name}: ${it.t || 'סעיף בלי תיאור'}`));
    const now = live.reduce((a, it) => a + qNum(it.q) * qNum(it.c), 0);
    if (!x) cost += now;
    else if (x.pick && x.pick !== 2) cost += x.unit ? (x.cost * now) / x.unit : x.cost + now; // own workers: by the share of the work that is left
    else cost += Math.max(0, x.cost + now - (x.unit || 0));
  });
  return { cost, missing };
}
function qProfit(d, net) {
  if (!d.xl || !d.xl.final) return null;
  const { cost, missing } = qCost(d), base = (d.xl.net * net) / d.xl.final;
  const commission = d.xl.commission ? base * d.xl.commissionPct : 0, warranty = (base + commission) * d.xl.warrantyPct;
  const profit = net - cost - commission - warranty;
  return { cost, commission, warranty, profit, pct: net ? (profit / net) * 100 : 0, missing };
}

function dealProfitHtml(d) {
  const t = qTotals(d), p = qProfit(d, t.net);
  const over = t.over ? '<div class="qt-warn">המחיר שנרשם גבוה מסכום ההצעה, ולכן לא חושב. לתוספת מעדכנים סעיף או מוסיפים אותו בפרק.</div>' : '';
  if (!p) return over + '<p class="small muted">הרווח יופיע כאן אחרי טעינה מאקסל.</p>';
  const line = (a, b, cls = '') => `<div class="qt-line ${cls}"><span>${a}</span><span>${b}</span></div>`;
  const before = t.disc ? qProfit(d, t.sum) : null;
  return `${over}<div class="qt-box"><p class="small muted">${icon('shield', 'xs')} פנימי: רק אתה רואה</p>
    ${line('מחיר ללקוח, לפני מע"מ', ils(t.net))}${line('עלות למשרד', ils(p.cost))}${p.commission ? line('עמלת מעצבת', ils(p.commission)) : ''}${line('אחריות', ils(p.warranty))}
    <div class="qt-line t ${p.profit < 0 ? 'bad' : ''}"><span>רווח שנשאר</span><span>${ils(p.profit)} (${p.pct.toFixed(1)}%)</span></div>
    ${before ? line('לפני ההנחה', `${ils(before.profit)} (${before.pct.toFixed(1)}%)`) : ''}
    ${p.missing.length ? `<div class="qt-warn"><b>חסרה עלות, הרווח נראה גבוה מדי:</b>${p.missing.slice(0, 6).map((m) => `<div>${esc(m)}</div>`).join('')}${p.missing.length > 6 ? `<div>ועוד ${p.missing.length - 6}</div>` : ''}</div>` : ''}</div>`;
}

function dealHtml(d) {
  const k = d.disc ? d.disc.k : '', dis = d.lock ? 'disabled' : '';
  return `<div class="qe"><h3>סגירת מחיר</h3>
    <div class="qt-nums"><label class="qt-f qe-k"><span>הנחה או מחיר סופי</span><select class="input" id="qe-k" ${dis}>${Object.entries(QUOTE_DISC).map(([a, t]) => `<option value="${a}" ${a === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label class="qt-f n" id="qe-vb" ${k ? '' : 'hidden'}><span>${k === 'pct' ? 'אחוז' : 'סכום'}</span><input class="input" id="qe-v" inputmode="decimal" value="${esc(d.disc ? d.disc.v : '')}" ${dis}></label></div>
    <div id="qe-p">${dealProfitHtml(d)}</div>
    ${d.lock ? '' : `<button class="btn btn-accent" id="qe-lock">${icon('check')}סגירה במחיר מוסכם</button>`}</div>`;
}
const dealBanner = (d) => (d.lock ? `<div class="card card-pad qe-ban"><div><b>מחיר מוסכם: ${ils(d.lock.gross)} כולל מע"מ</b><div class="small">${ils(d.lock.net)} לפני מע"מ · נסגר ב־${fmtDate(d.lock.at.slice(0, 10))}. ההצעה נעולה לשינויים.</div></div><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-primary btn-sm" href="#/bo-quotes?id=${esc(Quotes.cur.id)}&view=agree">${icon('documents')}הסכם התקשרות</a><button class="btn btn-ghost btn-sm" id="qe-open">פתיחה לעריכה</button></div></div>` : '');

function dealMount(root, refresh) {
  const r = Quotes.cur, d = r.data, box = root.querySelector('#qt-deal'), kind = root.querySelector('#qe-k'), val = root.querySelector('#qe-v'), vb = root.querySelector('#qe-vb');
  if (!box) return;
  const set = () => { if (kind.value) d.disc = { k: kind.value, v: val.value }; else delete d.disc; Quotes.mark('quote'); refresh(); };
  kind.onchange = () => { vb.hidden = !kind.value; vb.querySelector('span').textContent = kind.value === 'pct' ? 'אחוז' : 'סכום'; val.value = ''; set(); if (kind.value) val.focus(); };
  val.oninput = set;
  const lock = root.querySelector('#qe-lock'), open = root.querySelector('#qe-open');
  if (lock) lock.onclick = dealLock;
  if (open) open.onclick = () => {
    if (!confirm(`${d.path && d.path.signed ? 'ההסכם עם הלקוח כבר נחתם במחיר הזה. ' : ''}לפתוח את ההצעה לשינויים? המחיר המוסכם יבוטל, וצריך יהיה לסגור מחיר מחדש.`)) return;
    delete d.lock;
    r.status = 'sent';
    Quotes.mark('quote');
    App.render();
  };
}

function dealLock() {
  const r = Quotes.cur, d = r.data, t = qTotals(d), m = quoteDocModel(r), p = qProfit(d, t.net), warn = [...new Set(m.warn)];
  if (t.over) return toast('המחיר שנרשם גבוה מסכום ההצעה. מתקנים אותו וסוגרים שוב.');
  if (!t.net) return toast('אין עדיין מחיר בהצעה.');
  openModal({
    title: 'סגירה במחיר מוסכם',
    body: `<div class="qt-line"><span>סכום ההצעה</span><span>${ils(t.sum)}</span></div>${t.disc ? `<div class="qt-line"><span>הנחה</span><span>${ils(t.disc)}</span></div>` : ''}
      <div class="qt-line t"><span>מחיר מוסכם לפני מע"מ</span><span>${ils(t.net)}</span></div><div class="qt-line"><span>מע"מ ${t.rate}%</span><span>${ils(t.vat)}</span></div>
      <div class="qt-line big"><span>מחיר מוסכם כולל מע"מ</span><span>${ils(t.gross)}</span></div>
      ${p ? `<p class="small muted">${icon('shield', 'xs')} פנימי: רווח שנשאר ${ils(p.profit)} (${p.pct.toFixed(1)}%)</p>` : ''}
      ${warn.length ? `<div class="qt-warn"><b>כדאי לבדוק לפני שסוגרים</b>${warn.slice(0, 8).map((w) => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
      <p>ההצעה תינעל לשינויים, כדי שהמחיר לא ישתנה בטעות. אפשר לפתוח אותה שוב בכל זמן.</p>`,
    foot: '<button class="btn btn-primary" id="qe-ok">סגירת המחיר</button><button class="btn btn-ghost" data-close>ביטול</button>',
    onOpen(el) {
      el.querySelector('#qe-ok').onclick = () => {
        d.lock = { at: new Date().toISOString(), net: t.net, vat: t.vat, gross: t.gross };
        r.status = 'approved';
        Quotes.mark('quote');
        closeModal();
        App.render();
        toast('המחיר נסגר וההצעה נעולה');
      };
    },
  });
}

// A locked quote can be read, not changed: chapters still open and close.
function dealFreeze(el) {
  el.querySelectorAll('input, textarea, select').forEach((x) => { if (x.dataset.m !== 'project_id') x.disabled = true; });
  el.querySelectorAll('.qt-tools, .qt-addch, .qt-file, .qt-calc-foot .btn, .qt-chdel, #qt-noteadd, [data-act]:not([data-act="toggle"])').forEach((x) => { x.hidden = true; x.style.display = 'none'; });
}
