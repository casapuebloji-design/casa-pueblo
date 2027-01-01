/* הצעות מחיר (Back Office, Jorge only, real system only).
   The price list (quote_catalog) and the quotes live only in the database, readable by is_admin: they hold office costs and
   margins, and this repo is public. A new quote starts as a copy of the whole price list; Jorge switches off what is not needed.
   Items added to a quote are also kept in the price list. Changing a price in a quote does not touch the price list. */

const QUOTE_VAT = 0.18;
const QUOTE_STATUS = { draft: 'טיוטה', sent: 'נשלחה ללקוח', approved: 'מחיר מוסכם', rejected: 'לא אושרה' };
const QUOTE_MODES = { items: 'מחיר לכל סעיף', lump: 'סכום אחד לכל הפרק', supplier: 'מחיר ספק + רווח' };
const QUOTE_UNITS = ["יח'", 'מ"ר', 'מ"א', 'קומפלט', 'קומפלט לחדר', 'שק'];
const quoteCopy = (x) => JSON.parse(JSON.stringify(x));
const quoteId = () => 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const qNum = (v) => { const n = parseFloat(String(v ?? '').replace(/[,\s₪]/g, '')); return Number.isFinite(n) ? n : 0; };
const qHas = (v) => String(v ?? '').trim() !== '';
const qIsCost = (it) => qHas(it.pct);                                     // priced as supplier cost + margin
const qPrice = (it) => (qIsCost(it) ? Math.round(qNum(it.c) * (1 + qNum(it.pct) / 100)) : qNum(it.p));
const qItemSum = (it) => (it.on === false ? 0 : Math.round(qNum(it.q) * qPrice(it)));
const qSupplier = (c) => Math.round(qNum(c.cost) * (1 + qNum(c.pct) / 100));
const qChSum = (c) => (!c.on ? 0 : c.mode === 'lump' ? Math.round(qNum(c.lump)) : c.mode === 'supplier' ? qSupplier(c) : c.items.reduce((a, it) => a + qItemSum(it), 0));
const qNet = (d) => d.chs.reduce((a, c) => a + qChSum(c), 0);
// The internal calculator of a lump-sum chapter: quantity x office cost + margin; a line may have its own client price (p).
const qCount = (c) => { const n = c.items.filter((it) => it.on !== false && qNum(it.q)).length; return n === 1 ? 'סעיף אחד עם כמות' : `${n} סעיפים עם כמות`; };
const qCalc = (c) => (c.calc || []).reduce((r, l) => {
  const cost = qNum(l.q) * qNum(l.c);
  return { cost: r.cost + cost, price: r.price + (qHas(l.p) ? qNum(l.q) * qNum(l.p) : cost * (1 + qNum(c.pct) / 100)) };
}, { cost: 0, price: 0 });
// Price-list items of this chapter that are not in the quote (deleted from it, or added to the list later).
function qLeft(c) {
  const src = Quotes.cat && Quotes.cat.data.chapters.find((x) => x.id === c.cid);
  return src ? src.items.filter((i) => !c.items.some((it) => it.id === i.id)) : [];
}
// Items that have a quantity but no price: they would silently count as zero.
const qMissing = (d) => d.chs.flatMap((c) => (!c.on ? [] : c.mode === 'items' ? c.items.filter((it) => it.on !== false && qNum(it.q) && !qPrice(it)).map((it) => `${c.name}: ${it.t || 'סעיף בלי תיאור'}`) : []));
// "The client supplies" grows with whatever this quote does not include.
function quoteNoteText(n, d) {
  if (n.auto !== 'client') return n.t;
  const has = (name) => d.chs.some((c) => c.on && c.name === name);
  const more = [['אלומיניום', 'חלונות ודלתות אלומיניום'], ['דלתות פנים וחוץ', 'דלתות ומשקופים'], ['נגרות', 'נגרות']].filter(([name]) => !has(name)).map(([, t]) => t);
  return n.t.replace(/\.$/, '') + (more.length ? ', וגם ' + more.join(', ') : '') + '.';
}

const Quotes = {
  rows: null,
  cat: null,        // { data, version }
  cur: null,        // the open quote row
  err: '',
  open: new Set(),  // ids of expanded chapters
  hideOff: false,
  timers: {},
  dirty: {},
  busy: {},

  load() { if (!this._p) this._p = this._load().finally(() => { this._p = null; }); return this._p; },
  async _load() {
    try {
      const [a, b] = await Promise.all([
        Live.sb.from('quotes').select('id, client, address, status, total, project_id, created_at, updated_at, lock:data->lock, path:data->path, files:data->files, date:data->>date, agrStart:data->agr->>start, xlAt:data->xl->>at').order('updated_at', { ascending: false }),
        Live.sb.from('quote_catalog').select('data, version').eq('id', 1).maybeSingle(),
      ]);
      if (a.error || b.error) throw a.error || b.error;
      this.rows = a.data || [];
      this.cat = b.data;
      this.err = '';
    } catch (e) { this.err = e.message; }
  },
  async openQuote(id) {
    const { data, error } = await Live.sb.from('quotes').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (data) data.data.chs.forEach((c) => c.items.forEach((it) => { delete it.nw; }));
    this.cur = data;
    this.open = new Set();
  },
  async create({ client, address, project_id, from }) {
    const src = this.cat.data;
    const d = from ? quoteCopy(from) : {
      vat: QUOTE_VAT,
      intro: src.intro,
      notes: src.notes.map((n) => ({ ...n, on: true })),
      chs: src.chapters.map((c) => ({ ...quoteCopy(c), cid: c.id, id: quoteId(), on: true, lump: '', cost: '', spec: '',
        items: c.items.map((it) => ({ ...it, on: true, q: '' })), calc: (c.calc || []).map((l) => ({ ...l, q: '' })) })),
    };
    d.date = todayIso();
    if (d.xl) d.xl.path = ''; // the Excel copy belongs to the original quote
    delete d.lock; delete d.disc; delete d.agr; delete d.files; delete d.path; // so do the discount, the agreed price, the agreement and what followed
    const { data, error } = await Live.sb.from('quotes').insert({ client, address, project_id: project_id || null, data: d, total: qTotals(d).net }).select('id').single();
    if (error) throw error;
    this.rows = null;
    return data.id;
  },
  async remove(id) {
    const { data: old } = await Live.sb.from('quotes').select('path:data->xl->>path, files:data->files').eq('id', id).maybeSingle();
    const { error } = await Live.sb.from('quotes').delete().eq('id', id);
    if (error) throw error;
    const gone = old ? [old.path, ...(old.files || []).map((f) => f.path)].filter(Boolean) : [];
    if (gone.length) Live.sb.storage.from('files').remove(gone);
    this.rows = null;
  },

  // Autosave of the open quote ('quote') or of the price list ('cat'), with a version check so two tabs never overwrite each other.
  mark(what) {
    this.dirty[what] = true;
    this.status('שומר…');
    clearTimeout(this.timers[what]);
    this.timers[what] = setTimeout(() => this.flush(what), 900);
  },
  async flush(what) {
    if (this.busy[what]) { await this.busy[what]; return this.flush(what); }
    if (!this.dirty[what]) return;
    clearTimeout(this.timers[what]);
    this.dirty[what] = false;
    const row = what === 'quote' ? this.cur : this.cat;
    const next = row.version + 1;
    const body = what === 'quote'
      ? { client: row.client, address: row.address, status: row.status, project_id: row.project_id, data: row.data, total: qTotals(row.data).net, version: next, updated_at: new Date().toISOString() }
      : { data: row.data, version: next, updated_at: new Date().toISOString() };
    const run = async () => {
      const { data, error } = await Live.sb.from(what === 'quote' ? 'quotes' : 'quote_catalog').update(body).eq('id', what === 'quote' ? row.id : 1).eq('version', row.version).select('version');
      if (error) { this.dirty[what] = true; this.status('השמירה נכשלה. מנסה שוב…', true); this.timers[what] = setTimeout(() => this.flush(what), 5000); return; }
      if (!data.length) { this.status('לא נשמר: פתוח גם בחלון אחר. צריך לרענן את הדף.', true); toast('זה עודכן בחלון אחר. מרעננים את הדף וממשיכים משם.'); return; }
      row.version = next;
      if (what === 'quote') this.rows = null;
      if (!this.dirty.quote && !this.dirty.cat) this.status('הכול נשמר');
    };
    this.busy[what] = run().catch(() => { this.dirty[what] = true; this.status('אין חיבור. השינויים עוד לא נשמרו.', true); this.timers[what] = setTimeout(() => this.flush(what), 5000); });
    await this.busy[what];
    this.busy[what] = null;
  },
  status(text, bad) { const el = document.getElementById('qt-status'); if (el) { el.textContent = text; el.classList.toggle('bad', !!bad); } },

  // A new item written in a quote is kept in the price list too, under the same chapter.
  keepInCatalog(ch, it) {
    if (!it.nw || !it.t.trim() || !this.cat) return;
    let target = this.cat.data.chapters.find((c) => c.id === ch.cid);
    if (!target) {
      target = { id: ch.cid, name: ch.name, desc: ch.desc || '', extra: '', mode: ch.mode, items: [] };
      this.cat.data.chapters.push(target);
    }
    const clean = { id: it.id, g: it.g || '', t: it.t, note: it.note || '', u: it.u, p: it.p, c: qIsCost(it) ? '' : it.c, ...(qIsCost(it) ? { pct: it.pct } : {}) };
    const i = target.items.findIndex((x) => x.id === it.id);
    if (i < 0) { target.items.push(clean); toast('הסעיף נשמר גם במחירון'); } else target.items[i] = clean;
    this.mark('cat');
  },
};
window.addEventListener('beforeunload', (e) => {
  if (Quotes.dirty.quote || Quotes.dirty.cat || Quotes.busy.quote || Quotes.busy.cat) { ['quote', 'cat'].forEach((w) => Quotes.flush(w)); e.preventDefault(); e.returnValue = ''; }
});

function todayIso() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

/* ---------- editor (shared by a quote and by the price list) ---------- */
const qField = (label, attrs, value, cls = '') => `<label class="qt-f ${cls}"><span>${label}</span><input class="input" ${attrs} value="${esc(value ?? '')}"></label>`;

function quoteItemRow(it, mode, cat) {
  const off = !cat && it.on === false;
  const num = (k, label, cls) => qField(label, `inputmode="decimal" data-k="${k}"`, it[k], 'n ' + (cls || ''));
  const price = mode === 'lump' ? '' : qIsCost(it)
    ? `${num('c', 'עלות')}${num('pct', 'רווח %', 'pct')}${cat ? '' : `<div class="qt-f n"><span>מחיר ללקוח</span><b data-price>${ils(qPrice(it))}</b></div>`}`
    : `${num('p', 'מחיר')}${cat ? num('c', 'עלות') : ''}`;
  return `<div class="qt-item ${off ? 'off' : ''}" data-it="${esc(it.id)}">
    ${cat ? '' : `<input type="checkbox" class="qt-chk" data-ion ${off ? '' : 'checked'} aria-label="הסעיף בהצעה">`}
    <div class="qt-txt"><textarea class="input" rows="1" data-k="t" aria-label="תיאור הסעיף" placeholder="תיאור הסעיף">${esc(it.t)}</textarea>
      ${it.note || it._n ? `<input class="input note" data-k="note" value="${esc(it.note || '')}" placeholder="הערה ללקוח, תופיע בשורה קטנה מתחת לסעיף" aria-label="הערה">` : ''}</div>
    <div class="qt-nums">${mode === 'lump' ? '' : `${qField('יחידה', 'data-k="u" list="qt-units"', it.u, 'u')}${cat ? '' : num('q', 'כמות')}${price}${cat ? '' : `<div class="qt-f n sum"><span>סה"כ</span><b data-isum>${ils(qItemSum(it))}</b></div>`}`}</div>
    <div class="qt-tools">
      ${it.note || it._n ? '' : `<button class="link-btn small" data-act="note">הערה</button>`}
      ${cat ? (mode === 'lump' ? '' : `<button class="link-btn small" data-act="kind">${qIsCost(it) ? 'מחיר קבוע' : 'עלות + רווח'}</button>`) : '<button class="link-btn small" data-act="dup">שכפול</button>'}
      <button class="link-btn small" data-act="del">מחיקה</button></div>
  </div>`;
}

function quoteCalcHtml(c, cat) {
  const r = qCalc(c);
  return `<details class="qt-calc" ${!cat && r.cost ? 'open' : ''}><summary>${icon('shield', 'xs')} מחשבון פנימי, רק אתה רואה</summary>
    ${(c.calc || []).map((l, i) => `<div class="qt-cl" data-cl="${i}">
      <input class="input" data-ck="t" value="${esc(l.t)}" aria-label="שם השורה" placeholder="מה מחשבים">
      ${cat ? '' : qField('כמות', 'inputmode="decimal" data-ck="q"', l.q, 'n')}
      ${qField('עלות', 'inputmode="decimal" data-ck="c"', l.c, 'n')}
      ${qHas(l.p) || cat ? qField('מחיר לקוח', 'inputmode="decimal" data-ck="p" placeholder="לפי %"', l.p, 'n') : ''}
      <button class="link-btn small" data-act="cldel">מחיקה</button></div>`).join('')}
    <div class="qt-calc-foot"><button class="btn btn-sm btn-ghost" data-act="cladd">${icon('plus')}שורה</button>
      ${qField('רווח %', 'inputmode="decimal" data-ch="pct"', c.pct, 'n pct')}
      ${cat ? '' : `<span class="qt-calc-sum" data-calc>${quoteCalcSum(c)}</span><button class="btn btn-sm btn-primary" data-act="use">העברה למחיר הפרק</button>`}</div></details>`;
}
const quoteCalcSum = (c) => { const r = qCalc(c); return `עלות ${ils(r.cost)} · ללקוח <b>${ils(r.price)}</b>`; };
const quoteSupplierSum = (c) => `הרווח שלך ${ils(qSupplier(c) - qNum(c.cost))} · ללקוח <b>${ils(qSupplier(c))}</b>`;

function quoteChapterHtml(c, cat) {
  const open = Quotes.open.has(c.id);
  const on = cat || c.on;
  const shown = !cat && Quotes.hideOff ? c.items.filter((it) => it.on !== false) : c.items;
  let g = null;
  const count = cat ? `${c.items.length} סעיפים` : c.mode === 'items' ? qCount(c) : QUOTE_MODES[c.mode];
  return `<section class="card qt-ch ${on ? '' : 'off'}" data-chid="${esc(c.id)}">
    <div class="qt-head">
      ${cat ? '' : `<label class="qt-sw"><input type="checkbox" data-chon ${c.on ? 'checked' : ''} aria-label="הפרק ${esc(c.name)} בהצעה"></label>`}
      <button class="qt-name" data-act="toggle" aria-expanded="${open && on}" ${on ? '' : 'disabled'}><span>${esc(c.name)}</span><small data-count>${on ? count : 'לא בהצעה'}</small></button>
      ${cat ? '' : `<b class="qt-sum" data-chsum>${c.on ? ils(qChSum(c)) : ''}</b>`}
      ${on ? `<span class="qt-arr" aria-hidden="true">${open ? '−' : '+'}</span>` : ''}
    </div>
    ${open && on ? `<div class="qt-body">
      ${cat || !c.cid || c.free ? qField('שם הפרק', 'data-ch="name"', c.name) : ''}
      <label class="field"><span>תיאור הפרק (מופיע ללקוח)</span><textarea class="input" rows="3" data-ch="desc">${esc(c.desc)}</textarea></label>
      <label class="field"><span>הערה או חומרים (מופיע ללקוח, לא חובה)</span><textarea class="input" rows="2" data-ch="extra">${esc(c.extra || '')}</textarea></label>
      <label class="field qt-mode"><span>אופן התמחור</span><select class="input" data-ch="mode">${Object.entries(QUOTE_MODES).map(([k, t]) => `<option value="${k}" ${k === c.mode ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${c.mode === 'supplier' ? (cat ? `<div class="qt-box">${qField('רווח קבוע %', 'inputmode="decimal" data-ch="pct"', c.pct, 'n')}</div>` : `
        <div class="qt-box"><p class="small muted">${icon('shield', 'xs')} פנימי: הלקוח רואה רק את הסכום הסופי</p><div class="qt-nums">
          ${qField('מחיר הספק, לפני מע"מ', 'inputmode="decimal" data-ch="cost"', c.cost, 'w')}${qField('רווח %', 'inputmode="decimal" data-ch="pct"', c.pct, 'n')}
          <span class="qt-calc-sum" data-sup>${quoteSupplierSum(c)}</span></div></div>
        ${supplierHtml(c)}${c.sup ? '' : `<label class="field"><span>רשימת הפריטים, בלי מחירים (מופיע ללקוח)</span><textarea class="input" rows="4" data-ch="spec" placeholder="שורה לכל פריט">${esc(c.spec || '')}</textarea></label>`}`)
        : `${shown.map((it) => { const h = (it.g || '') !== g && (it.g || g) ? `<h4 class="qt-g">${esc(it.g || '')}</h4>` : ''; g = it.g || ''; return h + quoteItemRow(it, c.mode, cat); }).join('')}
        ${c.mode === 'items' && !cat ? '<p class="small muted">סעיף בלי כמות לא יופיע במסמך ללקוח.</p>' : ''}
        <div class="qt-addch" style="margin:0"><button class="btn btn-sm btn-ghost" data-act="add">${icon('plus')}סעיף חדש</button>${!cat && qLeft(c).length ? `<button class="btn btn-sm btn-ghost" data-act="pick">${icon('list')}הוספת סעיף מהמחירון (${qLeft(c).length})</button>` : ''}</div>`}
      ${c.mode === 'lump' ? `${cat ? '' : `<div class="qt-box lump">${qField('מחיר לכל הפרק, לפני מע"מ', 'inputmode="decimal" data-ch="lump"', c.lump, 'w')}</div>`}${quoteCalcHtml(c, cat)}` : ''}
      ${cat || c.free ? `<button class="link-btn small qt-chdel" data-act="chdel">מחיקת הפרק ${cat ? 'מהמחירון' : 'מההצעה'}</button>` : ''}
    </div>` : ''}
  </section>`;
}

function quoteSummaryHtml(d) {
  const t = qTotals(d), miss = qMissing(d);
  const rows = d.chs.filter((c) => qChSum(c));
  return `<h2>סיכום</h2>
    ${rows.map((c) => `<div class="qt-line"><span>${esc(c.name)}</span><span>${ils(qChSum(c))}</span></div>`).join('') || '<p class="small muted">עוד לא מולאו כמויות ומחירים.</p>'}
    ${t.disc ? `<div class="qt-line t"><span>סכום ההצעה</span><span>${ils(t.sum)}</span></div><div class="qt-line"><span>הנחה</span><span>${ils(t.disc)}</span></div>` : ''}
    <div class="qt-line t"><span>סה"כ לפני מע"מ</span><span>${ils(t.net)}</span></div>
    <div class="qt-line"><span>מע"מ ${t.rate}%</span><span>${ils(t.vat)}</span></div>
    <div class="qt-line big"><span>סה"כ כולל מע"מ</span><span>${ils(t.gross)}</span></div>
    ${miss.length ? `<div class="qt-warn"><b>${miss.length === 1 ? 'סעיף אחד עם כמות ובלי מחיר' : `${miss.length} סעיפים עם כמות ובלי מחיר`}</b>${miss.slice(0, 5).map((m) => `<div>${esc(m)}</div>`).join('')}</div>` : ''}`;
}

// Draws the chapters into `box` and handles every edit in them. Typing only updates the sums, so the cursor never jumps.
function mountQuoteEditor(root, { cat = false } = {}) {
  const box = root.querySelector('#qt-chs');
  const side = root.querySelector('#qt-side');
  const list = () => (cat ? Quotes.cat.data.chapters : Quotes.cur.data.chs);
  const save = () => Quotes.mark(cat ? 'cat' : 'quote');
  const chOf = (el) => { const s = el.closest('[data-chid]'); return s ? list().find((c) => c.id === s.dataset.chid) : null; };
  const itOf = (el, c) => { const r = el.closest('[data-it]'); return r ? c.items.find((x) => x.id === r.dataset.it) : null; };
  const supOf = (el, c) => c.sup.items.find((x) => x.id === el.closest('[data-si]').dataset.si);
  const readFile = async (input, c) => {
    const file = input.files[0];
    if (!file) return;
    if (c.sup && !confirm('להחליף את הרשימה ואת מחיר הספק במה שבקובץ החדש? תיקונים ידניים ברשימה יימחקו.')) { input.value = ''; return; }
    toast('קורא את הקובץ…');
    try {
      supplierToChapter(c, supplierParse(await supplierPages(file)), file.name);
      save();
      if (box.isConnected) redraw(c);
      toast(`נקראו ${c.sup.count} ${c.sup.kind === 'list' ? 'סעיפים' : 'פתחים'}. כדאי לעבור על הרשימה.`);
    } catch (e) { input.value = ''; alert(e.message); }
  };
  const grow = (t) => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
  const locked = !cat && !!Quotes.cur.data.lock;
  const growAll = (el) => el.querySelectorAll('.qt-txt textarea, .qt-sup textarea').forEach(grow);
  const draw = () => { box.innerHTML = list().map((c) => quoteChapterHtml(c, cat)).join(''); growAll(box); if (locked) dealFreeze(box); sums(); };
  const redraw = (c) => {
    const el = box.querySelector(`[data-chid="${c.id}"]`);
    el.outerHTML = quoteChapterHtml(c, cat);
    growAll(box.querySelector(`[data-chid="${c.id}"]`));
    if (locked) dealFreeze(box);
    sums();
  };
  const sums = () => {
    if (side) side.innerHTML = quoteSummaryHtml(Quotes.cur.data);
    const deal = root.querySelector('#qe-p');
    if (deal) deal.innerHTML = dealProfitHtml(Quotes.cur.data);
    root.querySelectorAll('[data-autonote]').forEach((el) => (el.textContent = quoteNoteText(Quotes.cur.data.notes[+el.dataset.autonote], Quotes.cur.data)));
  };
  const upd = (el, c, it) => {
    const s = el.closest('[data-chid]');
    const set = (sel, html, from = s) => { const x = from.querySelector(sel); if (x) x.innerHTML = html; };
    if (it) { const r = el.closest('[data-it]'); set('[data-isum]', ils(qItemSum(it)), r); set('[data-price]', ils(qPrice(it)), r); }
    if (cat) return;
    set('[data-chsum]', ils(qChSum(c)));
    set('[data-calc]', quoteCalcSum(c));
    set('[data-sup]', quoteSupplierSum(c));
    if (c.mode === 'items') set('[data-count]', qCount(c));
    sums();
  };
  box.addEventListener('input', (e) => {
    const t = e.target, c = chOf(t);
    if (!c || t.type === 'checkbox' || t.type === 'file' || t.tagName === 'SELECT') return;
    if (t.dataset.k) { const it = itOf(t, c); it[t.dataset.k] = t.value; if (t.tagName === 'TEXTAREA') grow(t); upd(t, c, it); }
    else if (t.dataset.ck) { c.calc[+t.closest('[data-cl]').dataset.cl][t.dataset.ck] = t.value; upd(t, c); }
    else if (t.dataset.sk) { supOf(t, c)[t.dataset.sk] = t.value; if (t.tagName === 'TEXTAREA') grow(t); }
    else if ('snote' in t.dataset) c.sup.note = t.value;
    else if (t.dataset.ch) { c[t.dataset.ch] = t.value; if (t.dataset.ch === 'name') t.closest('[data-chid]').querySelector('.qt-name span').textContent = t.value; upd(t, c); }
    save();
  });
  box.addEventListener('change', (e) => {
    const t = e.target, c = chOf(t);
    if (!c) return;
    if ('supfile' in t.dataset) readFile(t, c);
    else if ('chon' in t.dataset) { c.on = t.checked; if (!c.on) Quotes.open.delete(c.id); redraw(c); save(); }
    else if ('ion' in t.dataset) { const it = itOf(t, c); it.on = t.checked; t.closest('[data-it]').classList.toggle('off', !t.checked); upd(t, c, it); save(); }
    else if (t.dataset.ch === 'mode') { c.mode = t.value; if (c.mode === 'lump' && !c.calc) c.calc = []; if (c.mode !== 'items' && !qHas(c.pct)) c.pct = 30; redraw(c); save(); }
    else if (!cat && t.dataset.k) { const it = itOf(t, c); if (it.nw) Quotes.keepInCatalog(c, it); }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const c = chOf(b), it = itOf(b, c), a = b.dataset.act;
    if (a === 'toggle') { Quotes.open.has(c.id) ? Quotes.open.delete(c.id) : Quotes.open.add(c.id); redraw(c); return; }
    if (a === 'pick') { quotePickItems(c, () => { redraw(c); save(); }); return; }
    const focusItem = (id, k) => { const el = box.querySelector(`[data-it="${id}"] [data-k="${k}"]`); if (el) el.focus(); };
    if (a === 'add') {
      const last = c.items[c.items.length - 1];
      const n = { id: quoteId(), g: last ? last.g || '' : '', t: '', note: '', u: c.mode === 'lump' ? '' : "יח'", p: '', c: '', ...(qHas(c.ipct) ? { pct: c.ipct } : {}), ...(cat ? {} : { on: true, q: '', nw: true }) };
      c.items.push(n); redraw(c); focusItem(n.id, 't');
    } else if (a === 'dup') {
      const n = { ...quoteCopy(it), id: quoteId() }; delete n.nw;
      c.items.splice(c.items.indexOf(it) + 1, 0, n); redraw(c); focusItem(n.id, 't');
    } else if (a === 'note') { it._n = true; redraw(c); delete it._n; focusItem(it.id, 'note'); return; }
    else if (a === 'kind') { if (qIsCost(it)) delete it.pct; else { it.pct = qHas(c.ipct) ? c.ipct : 30; it.p = ''; } redraw(c); }
    else if (a === 'del') {
      if (it.t.trim() && !confirm(cat ? `למחוק את "${it.t}" מהמחירון? הצעות קיימות לא ישתנו.` : `למחוק את "${it.t}" מההצעה? הסעיף יישאר במחירון.`)) return;
      c.items.splice(c.items.indexOf(it), 1); redraw(c);
    } else if (a === 'cladd') { (c.calc = c.calc || []).push({ t: '', c: '', q: '' }); redraw(c); box.querySelector(`[data-chid="${c.id}"] .qt-calc`).open = true; }
    else if (a === 'cldel') { c.calc.splice(+b.closest('[data-cl]').dataset.cl, 1); redraw(c); box.querySelector(`[data-chid="${c.id}"] .qt-calc`).open = true; }
    else if (a === 'use') { c.lump = String(Math.round(qCalc(c).price)); redraw(c); }
    else if (a === 'supdel') {
      const i = supOf(b, c), off = Math.min(qNum(i.sp), qNum(c.cost));
      if ((i.t.trim() || off) && !confirm(`למחוק את "${[i.room, i.t].filter(Boolean).join(': ')}"?${off ? ` מחיר הספק יירד ב־${ils(off)}.` : ''}`)) return;
      c.sup.items.splice(c.sup.items.indexOf(i), 1);
      if (off) c.cost = String(qNum(c.cost) - off);
      redraw(c);
    } else if (a === 'supadd') { const n = { id: quoteId(), room: '', t: '', w: '', h: '', series: '', glass: '', q: '1', sp: 0 }; c.sup.items.push(n); redraw(c); box.querySelector(`[data-si="${n.id}"] input`).focus(); }
    else if (a === 'supclear') { if (!confirm('להסיר את הרשימה שנקראה מהקובץ? מחיר הספק יישאר.')) return; delete c.sup; redraw(c); }
    else if (a === 'chdel') { if (!confirm(`למחוק את הפרק "${c.name}"?`)) return; list().splice(list().indexOf(c), 1); draw(); }
    save();
  });
  draw();
  return { draw, sums };
}

function quotePickItems(c, done) {
  const left = qLeft(c);
  openModal({
    title: `הוספה מהמחירון: ${c.name}`,
    body: `<div class="qt-pick">${left.map((i) => `<label><input type="checkbox" value="${esc(i.id)}"><span>${esc(i.t)}${i.g ? ` <span class="small muted">${esc(i.g)}</span>` : ''}</span></label>`).join('')}</div>`,
    foot: '<button class="btn btn-primary" id="qp-ok">הוספה להצעה</button><button class="btn btn-ghost" data-close>ביטול</button>',
    onOpen(el) {
      el.querySelector('#qp-ok').onclick = () => {
        const ids = [...el.querySelectorAll('.qt-pick input:checked')].map((x) => x.value);
        left.filter((i) => ids.includes(i.id)).forEach((i) => {
          // next to the other items of its group
          const at = c.items.map((it) => it.g || '').lastIndexOf(i.g || '');
          c.items.splice(at < 0 ? c.items.length : at + 1, 0, { ...quoteCopy(i), on: true, q: '' });
        });
        closeModal();
        if (ids.length) done();
      };
    },
  });
}

/* ---------- pages ---------- */
function quoteForm({ title, from, row = {} }) {
  openModal({
    title,
    body: `<form id="qf" class="form-grid">
      <label class="field"><span>שם הלקוח</span><input class="input" name="client" required placeholder="משפחת כהן" value="${esc(row.client || '')}"></label>
      <label class="field"><span>כתובת הנכס</span><input class="input" name="address" value="${esc(row.address || '')}"></label>
      <label class="field"><span>שיוך לפרויקט (לא חובה)</span><select class="input" name="project_id"><option value="">עוד אין פרויקט בפורטל</option>${Live.rows.map((r) => `<option value="${esc(r.id)}" ${r.id === row.project_id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <p class="small muted" style="margin:0">הלקוח לא רואה את ההצעה בפורטל, גם אם היא משויכת לפרויקט שלו.</p></form>`,
    foot: '<button class="btn btn-primary" id="qf-ok" type="submit" form="qf">פתיחת ההצעה</button><button class="btn btn-ghost" data-close>ביטול</button>',
    onOpen(el) {
      el.querySelector('#qf').onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(e.target), btn = el.querySelector('#qf-ok');
        btn.disabled = true;
        try {
          const id = await Quotes.create({ client: f.get('client').trim(), address: f.get('address').trim(), project_id: f.get('project_id'), from });
          closeModal();
          App.go('bo-quotes', { id });
        } catch (ex) { toast('ההצעה לא נפתחה: ' + ex.message); btn.disabled = false; }
      };
    },
  });
}

function quoteListPage() {
  const rows = Quotes.rows;
  const full = (r) => ({ ...r, data: { lock: r.lock, path: r.path, files: r.files, date: r.date, agr: { start: r.agrStart }, xl: { at: r.xlAt } } });
  const next = (r) => (r.status === 'rejected' ? '' : pathNext(full(r)));
  const remind = (r) => { const m = pathRemind(full(r)); return m && m.now ? `<div class="qt-warn">${esc(pathRemindText(r, m))}</div>` : ''; };
  return {
    title: 'הצעות מחיר',
    html: `<div class="page-head"><div><h1>הצעות מחיר</h1><p>ההצעות, המחירון והרווחים גלויים רק לך. הצוות והלקוחות לא רואים אותם.</p></div>
        <div class="head-actions" style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-ghost" href="#/bo-quotes?view=prices">${icon('list')}המחירון</a><button class="btn btn-accent" id="qt-new">${icon('plus')}הצעה חדשה</button></div></div>
      <section class="card card-pad qp-guide"><div class="qp-gt"><b>לקוח חדש? מתחילים מהאקסל</b><p>ממלאים את קובץ האקסל של המשרד ושומרים אותו. אחר כך לוחצים "הצעה חדשה", והפורטל יוביל אותך משם שלב אחרי שלב.</p></div></section>
      ${rows.length ? `<article class="card"><ul class="rows">${rows.map((r) => `<li class="row"><div class="main-col"><a class="title" href="#/bo-quotes?id=${esc(r.id)}">${esc(r.client || 'בלי שם')}</a>
          <div class="sub">${esc([r.address, 'עודכנה ' + fmtDate(r.updated_at.slice(0, 10))].filter(Boolean).join(' · '))}</div>${next(r) ? `<div class="sub"><b>${esc(next(r))}</b></div>` : ''}${remind(r)}</div>
        <div class="end">${pill(r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'red' : r.status === 'sent' ? 'blue' : 'gray', QUOTE_STATUS[r.status])}<b>${ils(r.total)}</b>
          <button class="btn btn-sm btn-ghost" data-qdup="${esc(r.id)}">שכפול</button><button class="btn btn-sm btn-quiet" data-qdel="${esc(r.id)}">מחיקה</button></div></li>`).join('')}</ul></article>
        <p class="small muted" style="margin-top:10px">הסכומים לפני מע"מ.</p>` : '<div class="empty">עוד אין הצעות. לוחצים על "הצעה חדשה", והיא נפתחת עם כל הפרקים מהמחירון.</div>'}`,
    mount(root) {
      if (rows.some((r) => r.lock)) QPath.load().then((changed) => { if (changed && App.route.page === 'bo-quotes' && !App.route.q?.id && !modalStack.length) App.render(); }).catch(() => {});
      root.querySelector('#qt-new').onclick = () => quoteForm({ title: 'הצעה חדשה' });
      root.querySelectorAll('[data-qdup]').forEach((b) => (b.onclick = async () => {
        const { data, error } = await Live.sb.from('quotes').select('data').eq('id', b.dataset.qdup).single();
        if (error) return toast('השכפול נכשל: ' + error.message);
        quoteForm({ title: 'הצעה חדשה מתוך הצעה קיימת', from: data.data });
      }));
      root.querySelectorAll('[data-qdel]').forEach((b) => (b.onclick = async () => {
        const r = rows.find((x) => x.id === b.dataset.qdel);
        if (!confirm(`למחוק את ההצעה של ${r.client}? אי אפשר לשחזר אותה.`)) return;
        try { await Quotes.remove(r.id); App.render(); } catch (e) { toast('המחיקה נכשלה: ' + e.message); }
      }));
    },
  };
}

function quoteEditPage() {
  const r = Quotes.cur, d = r.data;
  const left = Quotes.cat ? Quotes.cat.data.chapters.filter((c) => !d.chs.some((x) => x.cid === c.id)) : [];
  return {
    title: 'הצעת מחיר',
    html: `<div class="page-head"><div><a class="link-btn small" href="#/bo-quotes">כל ההצעות</a><h1 id="qt-title">${esc(r.client || 'הצעת מחיר')}</h1><p class="qt-status" id="qt-status" role="status">הכול נשמר</p></div>
        <div class="head-actions" style="display:flex;gap:14px;flex-wrap:wrap;align-items:center"><label class="qt-sw"><input type="checkbox" id="qt-hide" ${Quotes.hideOff ? 'checked' : ''}> להסתיר מה שכבוי</label>${d.lock ? '' : `${xlPick()}<button class="btn btn-ghost btn-sm" id="qt-off">כיבוי כל הפרקים</button>`}<a class="btn btn-accent" href="#/bo-quotes?id=${esc(r.id)}&view=doc">${icon('documents')}המסמך ללקוח</a></div></div>
      ${pathHtml(r)}${dealBanner(d)}
      <div class="qt-grid"><div>
        <section class="card card-pad qt-meta">
          ${qField('לקוח', 'data-m="client"', r.client)}${qField('כתובת הנכס', 'data-m="address"', r.address)}${qField('תאריך', 'type="date" data-m="date"', d.date)}
          <label class="qt-f"><span>מצב</span><select class="input" data-m="status">${Object.entries(QUOTE_STATUS).map(([k, t]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="qt-f"><span>פרויקט</span><select class="input" data-m="project_id"><option value="">לא משויך</option>${Live.rows.map((p) => `<option value="${esc(p.id)}" ${p.id === r.project_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        </section>${xlInfo(d)}${qfHtml(r)}
        <details class="card card-pad qt-intro"><summary>הקדמה ללקוח (עמוד ראשון)</summary><p class="small muted">[שם] ו־[כתובת] יתמלאו לבד במסמך.</p><textarea class="input" rows="12" id="qt-intro">${esc(d.intro)}</textarea></details>
        <div id="qt-chs"></div>
        <div class="qt-addch">${left.length ? `<select class="input" id="qt-left" aria-label="פרק מהמחירון">${left.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><button class="btn btn-ghost" id="qt-leftadd">${icon('plus')}הוספת פרק מהמחירון</button>` : ''}<button class="btn btn-ghost" id="qt-free">${icon('plus')}פרק חדש</button></div>
        <section class="card card-pad qt-notes"><h3>הערות כלליות</h3><div id="qt-notes"></div><button class="btn btn-sm btn-ghost" id="qt-noteadd">${icon('plus')}הערה</button></section>
      </div><aside class="card card-pad qt-side"><div id="qt-side" aria-live="polite"></div><div id="qt-deal">${dealHtml(d)}</div></aside></div>
      <datalist id="qt-units">${QUOTE_UNITS.map((u) => `<option value="${esc(u)}">`).join('')}</datalist>`,
    mount(root) {
      const ed = mountQuoteEditor(root);
      xlMount(root);
      qfMount(root);
      dealMount(root, ed.sums);
      pathMount(root);
      const nbox = root.querySelector('#qt-notes');
      const drawNotes = () => {
        nbox.innerHTML = d.notes.map((n, i) => `<div class="qt-note"><input type="checkbox" data-non="${i}" ${n.on ? 'checked' : ''} aria-label="ההערה בהצעה">
          ${n.auto ? `<p><span data-autonote="${i}">${esc(quoteNoteText(n, d))}</span> <span class="small muted">(מתעדכן לפי הפרקים)</span></p>` : `<input class="input" data-nt="${i}" value="${esc(n.t)}" aria-label="הערה">`}</div>`).join('');
      };
      drawNotes();
      nbox.addEventListener('input', (e) => { if (e.target.dataset.nt) { d.notes[+e.target.dataset.nt].t = e.target.value; Quotes.mark('quote'); } });
      nbox.addEventListener('change', (e) => { if (e.target.dataset.non) { d.notes[+e.target.dataset.non].on = e.target.checked; Quotes.mark('quote'); } });
      root.querySelector('#qt-noteadd').onclick = () => { d.notes.push({ t: '', on: true }); drawNotes(); nbox.querySelector(`[data-nt="${d.notes.length - 1}"]`).focus(); Quotes.mark('quote'); };
      root.querySelector('#qt-intro').oninput = (e) => { d.intro = e.target.value; Quotes.mark('quote'); };
      root.querySelector('.qt-meta').addEventListener('input', (e) => {
        const k = e.target.dataset.m, v = e.target.value;
        if (k === 'status' && v === 'approved') { e.target.value = r.status; dealLock(); return; } // agreed = locked
        if (k === 'date') d.date = v; else r[k] = k === 'project_id' ? v || null : v;
        if (k === 'client') root.querySelector('#qt-title').textContent = v || 'הצעת מחיר';
        Quotes.mark('quote');
      });
      root.querySelector('#qt-hide').onchange = (e) => { Quotes.hideOff = e.target.checked; root.querySelector('.qt-grid').classList.toggle('hide-off', Quotes.hideOff); ed.draw(); };
      root.querySelector('.qt-grid').classList.toggle('hide-off', Quotes.hideOff);
      if (!d.lock) root.querySelector('#qt-off').onclick = () => {
        if (!confirm('לכבות את כל הפרקים, ולהדליק רק את מה שצריך? מה שמילאת יישמר.')) return;
        d.chs.forEach((c) => (c.on = false)); Quotes.open.clear(); ed.draw(); Quotes.mark('quote');
      };
      const addCh = (c) => { d.chs.push(c); Quotes.open.add(c.id); Quotes.mark('quote'); App.render(); };
      const la = root.querySelector('#qt-leftadd');
      if (la) la.onclick = () => {
        const c = left.find((x) => x.id === root.querySelector('#qt-left').value);
        addCh({ ...quoteCopy(c), cid: c.id, id: quoteId(), on: true, lump: '', cost: '', spec: '', items: c.items.map((it) => ({ ...it, on: true, q: '' })) });
      };
      root.querySelector('#qt-free').onclick = () => { const id = quoteId(); addCh({ id, cid: id, free: true, on: true, name: 'פרק חדש', desc: '', extra: '', mode: 'items', items: [], lump: '', cost: '', spec: '' }); };
      if (d.lock) ['.qt-meta', '.qt-intro', '.qt-notes', '.qt-grid > div > .qt-addch'].forEach((s) => root.querySelectorAll(s).forEach((x) => (x.classList.contains('qt-addch') ? (x.style.display = 'none') : dealFreeze(x))));
    },
  };
}

function quotePricesPage() {
  const d = Quotes.cat.data;
  return {
    title: 'המחירון',
    html: `<div class="page-head"><div><a class="link-btn small" href="#/bo-quotes">כל ההצעות</a><h1>המחירון</h1><p>כל הצעה חדשה נפתחת מכאן. שינוי כאן לא משנה הצעות שכבר נפתחו.</p><p class="qt-status" id="qt-status" role="status">הכול נשמר</p></div>
        <button class="btn btn-accent" id="qt-chnew">${icon('plus')}פרק חדש</button></div>
      <div id="qt-chs"></div>
      <details class="card card-pad qt-intro"><summary>ההקדמה הקבועה</summary><textarea class="input" rows="12" id="qt-intro">${esc(d.intro)}</textarea></details>
      <details class="card card-pad qt-intro"><summary>ההערות הכלליות הקבועות</summary><p class="small muted">שורה לכל הערה. השורה "הלקוח מספק" ממשיכה לבד לפי הפרקים שבכל הצעה.</p><textarea class="input" rows="9" id="qt-cnotes">${esc(d.notes.map((n) => n.t).join('\n'))}</textarea></details>
      <datalist id="qt-units">${QUOTE_UNITS.map((u) => `<option value="${esc(u)}">`).join('')}</datalist>`,
    mount(root) {
      mountQuoteEditor(root, { cat: true });
      root.querySelector('#qt-intro').oninput = (e) => { d.intro = e.target.value; Quotes.mark('cat'); };
      root.querySelector('#qt-cnotes').oninput = (e) => { d.notes = e.target.value.split('\n').map((t) => t.trim()).filter(Boolean).map((t) => (/^הלקוח מספק/.test(t) ? { t, auto: 'client' } : { t })); Quotes.mark('cat'); };
      root.querySelector('#qt-chnew').onclick = () => { const id = quoteId(); d.chapters.push({ id, name: 'פרק חדש', desc: '', extra: '', mode: 'items', items: [] }); Quotes.open.add(id); Quotes.mark('cat'); App.render(); };
    },
  };
}

Pages['bo-quotes'] = (q) => {
  const T = 'הצעות מחיר';
  const plain = (p) => ({ title: T, html: `<div class="page-head"><div><h1>${T}</h1><p>${p}</p></div></div>`, mount() {} });
  const again = () => App.route.page === 'bo-quotes' && App.render();
  if (!isJorge()) return plain('הצעות המחיר פתוחות רק לחורחה.');
  if (!Store.live) return plain('הצעות המחיר פועלות במערכת האמיתית.');
  if (Quotes.err) return { title: T, html: `<div class="empty">לא הצלחתי לטעון את ההצעות: ${esc(Quotes.err)} <button class="btn btn-sm btn-ghost" id="qt-retry">ניסיון נוסף</button></div>`, mount(root) { root.querySelector('#qt-retry').onclick = () => { Quotes.err = ''; Quotes.rows = null; App.render(); }; } };
  // Leaving a quote or the price list: write what is still waiting before anything is loaded again.
  if (Quotes.dirty.quote && q.id !== (Quotes.cur && Quotes.cur.id)) Quotes.flush('quote');
  if (!Quotes.cat || (!q.id && !q.view && !Quotes.rows)) {
    const p = plain('טוען…');
    p.mount = async () => { await Promise.all(['quote', 'cat'].map((w) => Quotes.flush(w))); await Quotes.load(); if (!Quotes.cat && !Quotes.err) Quotes.err = 'המחירון ריק'; again(); };
    return p;
  }
  if (q.view === 'prices') return quotePricesPage();
  if (!q.id) return quoteListPage();
  if (!Quotes.cur || Quotes.cur.id !== q.id) {
    const p = plain('טוען…');
    p.mount = async () => {
      try { await Quotes.flush('quote'); await Quotes.openQuote(q.id); if (!Quotes.cur) { toast('ההצעה לא נמצאה'); App.go('bo-quotes', {}, true); return; } } catch (e) { Quotes.err = e.message; }
      again();
    };
    return p;
  }
  return q.view === 'doc' ? quoteDocPage() : q.view === 'agree' ? quoteAgreePage() : q.view === 'ins' ? quoteInsPage() : quoteEditPage();
};
