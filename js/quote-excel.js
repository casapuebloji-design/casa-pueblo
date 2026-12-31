/* Loads Jorge's bill of quantities (.xlsx) into the open quote. The file is read in the browser (PizZip, from office.js) and a copy is kept
   for the office only, under files/quotes/internal/. Which Excel row is which portal item lives in the database (quote_catalog.data.xl), not here.
   Rules (Jorge, 31.12.2026): nothing is ever switched off by a load; chapters priced per item always show the client unit prices,
   also when the Excel total was taken from his own workers; lump-sum and supplier chapters take the final price of the summary sheet. */

const xlTidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const xlBase = (s) => xlTidy(s).replace(/^סה["״]כ\s*/, '').replace(/\s*\(([^()]*)\)\s*$/, '').trim();
const xlUnit = (s) => { const u = (xlTidy(s).match(/\(([^()]*)\)$/) || [])[1] || ''; if (u === 'שקים') return 'שק'; return QUOTE_UNITS.includes(u) ? u : ''; };
const xlKey = (s) => xlBase(s).replace(/[^\p{L}\d]+/gu, '');
const xlN = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// The saved values of every sheet: [{ name, rows: Map(row number -> { A: value, ... }), last }]
function xlSheets(zip) {
  const text = (p) => { const f = zip.file(p); return f ? f.asText() : ''; };
  const un = (s) => s.replace(/&#x([\da-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const attr = (tag, name) => { const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`)); return m ? un(m[1]) : ''; };
  const words = (x) => [...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => un(m[1])).join('');
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => words(m[1]));
  const rel = {};
  for (const m of text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s([^>]*)>/g)) rel[attr(m[1], 'Id')] = attr(m[1], 'Target');
  return [...text('xl/workbook.xml').matchAll(/<sheet\s([^>]*)>/g)].map((m) => {
    const path = rel[attr(m[1], 'r:id')] || '', rows = new Map();
    let last = 0;
    for (const c of text(path.startsWith('/') ? path.slice(1) : 'xl/' + path).matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, col, r] = attr(c[1], 'r').match(/^([A-Z]+)(\d+)$/) || [], t = attr(c[1], 't'), body = c[2] || '';
      if (!col || col.length > 1) continue;
      const v = (body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/) || [])[1];
      const val = t === 'inlineStr' ? words(body) : v === undefined || v === '' ? undefined : t === 's' ? shared[+v] : t === 'str' ? un(v) : t === 'e' ? { err: un(v) } : +v;
      if (val === undefined || val === '') continue;
      if (!rows.has(+r)) rows.set(+r, {});
      rows.get(+r)[col] = val;
      last = Math.max(last, +r);
    }
    return { name: attr(m[1], 'name'), rows, last };
  });
}

function xlParse(sheets) {
  const A = (s, r) => { const c = s.rows.get(r); return c && typeof c.A === 'string' ? xlTidy(c.A) : ''; };
  const sumSheet = sheets.find((s) => [1, 2, 3].some((r) => A(s, r).startsWith('סיכום פנימי')));
  if (!sumSheet) throw new Error('זה לא כתב הכמויות החדש. הטעינה עובדת עם הטמפלייט מ־31-12-26 והלאה, עם לשונית "סיכום" המעודכנת.');
  const out = { chs: {}, warn: [], net: 0, final: 0, commission: 0, warranty: 0, left: 0 };
  for (const [r, c] of sumSheet.rows) {
    const a = A(sumSheet, r), no = (a.match(/^סעיף (\d\d)/) || [])[1];
    if (no) out.chs[no] = { no, name: a, cost: xlN(c.B), price: xlN(c.C), add: xlN(c.G), final: xlN(c.H), rows: [] };
    else if (a.startsWith('סה"כ כל הפרקים')) { out.net = xlN(c.C); out.final = xlN(c.H); }
    else if (a.startsWith('עמלת מעצבת')) { out.commission = xlN(c.C); out.commissionPct = xlN(c.E); }
    else if (a === 'אחריות') { out.warranty = xlN(c.C); out.warrantyPct = xlN(c.E); }
    else if (a.startsWith('לא חולק')) out.left = xlN(c.B);
  }
  sheets.forEach((s) => {
    if (s === sumSheet) return;
    const no = [1, 2, 3, 4].map((r) => (A(s, r).match(/^סעיף (\d\d)/) || [])[1]).find(Boolean), ch = out.chs[no];
    if (!ch) return;
    for (const [r, c] of s.rows) for (const k of 'BCDEFG') if (c[k] && c[k].err) out.warn.push(`${s.name}, תא ${k}${r}: יש שגיאה באקסל (${c[k].err})`);
    let pick = 0, upper = 0, end = s.last;
    for (let r = 1; r <= s.last; r++) {
      const a = A(s, r);
      if (a.startsWith('מה נכנס לסה')) pick = xlN(s.rows.get(r).B);
      if (a === 'סה"כ' && !upper) upper = r;
      if (/^סה"כ סעיף/.test(a)) end = r;
    }
    ch.pick = pick;
    if (pick && upper) ch.upper = xlN(s.rows.get(upper).D);
    let sec = '';
    for (let r = pick && upper ? upper + 1 : 3; r < end; r++) {
      const c = s.rows.get(r), a = A(s, r);
      if (!c || /^(תיאור|תאור):/.test(a) || /^סה"כ( קבלני משנה.*| עבודות ריצוף וחיפוי| עבודות פרקט ודק)?$/.test(a)) continue;
      if (c.D === undefined && c.G === undefined) { if (a) sec = a; continue; }
      if (c.G === undefined && c.E === undefined) continue; // a cost-only row (materials)
      const q = xlN(c.E) || (c.E === undefined ? xlN(c.B) : 0);
      if (!q) continue;
      ch.rows.push({ r, sec, a, q: Math.round(q * 1000) / 1000, c: xlN(c.C), nc: c.C === undefined, p: xlN(c.F), sum: xlN(c.G) });
    }
  });
  return out;
}

/* Puts what was read into the quote data `d` (changed in place). `skip`: keys of new items Jorge did not approve. */
function xlApply(d, x, cat, skip = new Set()) {
  const map = cat.xl, rep = { chs: [], add: [], cleared: [], warn: [...x.warn] };
  const seen = {};
  Object.values(x.chs).sort((a, b) => a.no.localeCompare(b.no)).forEach((e) => {
    const cid = map.ch[e.no], src = cat.chapters.find((k) => k.id === cid);
    let c = d.chs.find((k) => k.cid === cid);
    const has = e.final > 0.5 || e.rows.length > 0;
    if (!c && has && src) { c = { ...quoteCopy(src), cid, id: quoteId(), on: true, lump: '', cost: '', spec: '', items: src.items.map((it) => ({ ...it, on: true, q: '' })), calc: (src.calc || []).map((l) => ({ ...l, q: '' })) }; d.chs.push(c); }
    if (!c) { if (has) rep.warn.push(`${e.name}: הפרק לא נמצא בהצעה, והסכום לא נטען`); return; }
    if (has) c.on = true;
    const notes = [];
    let round = 0;
    if (c.mode === 'lump') { if (has || c.xl) c.lump = has ? String(Math.round(e.final)) : ''; c.xl = has; }
    else if (c.mode === 'supplier') {
      if (has) {
        c.cost = String(Math.round(e.cost * 100) / 100);
        if (e.cost) c.pct = Math.round((e.final / e.cost - 1) * 1e6) / 1e4;
        else notes.push('אין עלות באקסל');
        const list = e.rows.map((w) => xlBase(w.a)).filter((t) => t && !/לפי הצעת ספק/.test(t));
        if (!c.sup && list.length && (!(c.spec || '').trim() || c.xl)) c.spec = list.join('\n');
      } else if (c.xl) c.cost = '';
      c.xl = has;
    } else {
      const before = c.items.filter((it) => it.xk), live = new Set(), used = new Set();
      const look = map.items[e.no] || {};
      const groups = new Map();
      let g = '';
      e.rows.forEach((w) => {
        const k = xlKey(w.a), id = look[xlKey(w.sec) + '>' + k] || look[k] || '';
        const base = id && src.items.find((i) => i.id === id);
        if (base) g = base.g || '';
        const p = Math.round(w.p);
        round += Math.round(w.q * p) - w.sum;
        // Rows of the same portal item and the same price are one line for the client.
        const key = base ? `${id}|${p}` : `${e.no}|${w.sec}|${k || 'row' + w.r}`;
        const o = groups.get(key);
        if (o) { o.cost += w.q * w.c; o.nc = o.nc || w.nc; o.q += w.q; o.p = p; return; }
        groups.set(key, { key, base, g, p, q: w.q, cost: w.q * w.c, nc: w.nc, a: w.a, r: w.r });
      });
      groups.forEach((o) => {
        const name = xlBase(o.a), first = o.base && !used.has(o.base.id);
        let it = c.items.find((i) => i.xk === o.key && !live.has(i)) || (first ? c.items.find((i) => i.id === o.base.id && !live.has(i)) : null);
        if (!o.base) {
          const t = name || 'סעיף נוסף';
          rep.add.push({ key: o.key, ch: c.name, t, q: o.q, p: o.p, bare: !name });
          if (skip.has(o.key)) return;
          if (!it) it = { id: quoteId(), t, note: '', u: xlUnit(o.a) || (o.q === 1 ? 'קומפלט' : "יח'") };
        } else if (!it) it = first ? quoteCopy(o.base) : { ...quoteCopy(o.base), id: quoteId(), t: name };
        if (o.base) used.add(o.base.id);
        if (!c.items.includes(it)) {
          it.g = o.g;
          const at = c.items.map((i) => i.g || '').lastIndexOf(o.g);
          c.items.splice(at < 0 ? c.items.length : at + 1, 0, it);
        }
        live.add(it);
        const cost = o.q ? Math.round((o.cost / o.q) * 100) / 100 : 0;
        delete it.pct;
        Object.assign(it, { on: true, q: String(Math.round(o.q * 1000) / 1000), p: o.p ? String(o.p) : '', c: o.nc ? '' : String(cost), xk: o.key });
      });
      before.filter((it) => !live.has(it)).forEach((it) => { if (qNum(it.q)) rep.cleared.push(`${c.name}: ${it.t}`); it.q = ''; delete it.xk; });
      const mine = c.items.filter((it) => !it.xk && qItemSum(it));
      if (mine.length) notes.push(`יש בפרק ${mine.length === 1 ? 'סעיף אחד' : `${mine.length} סעיפים`} עם כמות שמילאת בפורטל ולא באקסל (${ils(mine.reduce((a, it) => a + qItemSum(it), 0))})`);
      if (e.pick && e.pick !== 2 && e.upper) {
        if (!e.rows.length) rep.warn.push(`${c.name}: באקסל מולאו רק פועלים, בלי כמויות, ולכן אין מחיר ללקוח. ממלאים כמויות בחלק התחתון וטוענים שוב`);
        else if (Math.abs(qChSum(c) - e.price - round) >= 1) notes.push('באקסל נבחר חישוב עם הפועלים שלך. הלקוח רואה מחיר ליחידה');
      }
      if (e.add > 0.5) notes.push(`באקסל נוספו לפרק ${ils(e.add)} מהעמלה והאחריות. הם לא נכנסו, כי הפרק לפי מחיר ליחידה`);
    }
    const now = qChSum(c), diff = Math.round(now - e.final);
    if (has || now) rep.chs.push({ name: c.name, xl: e.final, now, diff, round: !!diff && Math.abs(now - e.final - round) < 1, notes });
    if (has || e.cost > 0.5) seen[cid] = { cost: Math.round(e.cost), price: Math.round(e.price), final: Math.round(e.final), pick: e.pick || 0, unit: Math.round(c.items.filter((it) => it.xk).reduce((a, it) => a + qNum(it.q) * qNum(it.c), 0)) };
  });
  d.chs.filter((c) => !Object.values(map.ch).includes(c.cid) && qChSum(c)).forEach((c) => rep.chs.push({ name: c.name, xl: 0, now: qChSum(c), diff: qChSum(c), notes: ['פרק שקיים רק בהצעה'] }));
  if (x.left > 0.5) rep.warn.push(`${ils(x.left)} מהעמלה והאחריות לא חולקו באקסל, וירדו מהרווח`);
  rep.xl = x.final; rep.now = qNet(d); rep.missing = qMissing(d);
  d.xl = { ...(d.xl || {}), chs: seen, net: Math.round(x.net), final: Math.round(x.final), commission: Math.round(x.commission), commissionPct: x.commissionPct || 0, warranty: Math.round(x.warranty), warrantyPct: x.warrantyPct || 0 };
  return rep;
}

function xlReportHtml(rep) {
  const off = (n) => (n > 0 ? `${ils(n)} יותר` : `${ils(-n)} פחות`);
  const total = Math.round(rep.now - rep.xl);
  return `<div class="qx-sum ${Math.abs(total) > 0 && !rep.chs.every((c) => !c.diff || c.round) ? 'bad' : ''}"><span>באקסל <b>${ils(rep.xl)}</b></span><span>בהצעה <b>${ils(rep.now)}</b></span><span>${total ? `הפרש: <b>${off(total)}</b>${rep.chs.every((c) => !c.diff || c.round) ? ' (עיגול לשקלים)' : ''}` : '<b>אותו סכום</b>'}</span></div>
    <p class="small muted">הסכומים לפני מע"מ.</p>
    ${rep.chs.length ? `<table class="qx-t"><thead><tr><th>פרק</th><th>באקסל</th><th>בהצעה</th><th>הפרש</th></tr></thead><tbody>${rep.chs.map((c) => `<tr class="${c.diff && !c.round ? 'bad' : ''}"><td>${esc(c.name)}${c.notes.map((n) => `<small>${esc(n)}</small>`).join('')}</td><td>${ils(c.xl)}</td><td>${ils(c.now)}</td><td>${!c.diff ? '✓' : c.round ? 'עיגול' : off(c.diff)}</td></tr>`).join('')}</tbody></table>` : '<p>לא נמצאו כמויות בקובץ. בודקים שהקובץ נשמר אחרי המילוי.</p>'}
    ${[...rep.warn, ...rep.missing.map((t) => `${t}: יש כמות ואין מחיר`), ...rep.cleared.map((t) => `${t}: כבר לא באקסל, הכמות נמחקה`)].map((t) => `<div class="qt-warn">${esc(t)}</div>`).join('')}`;
}

async function xlLoadFile(file, done) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('אפשר לטעון רק קובץ אקסל מסוג xlsx.');
  await officeLibs();
  let zip;
  try { zip = new PizZip(await file.arrayBuffer()); } catch { throw new Error('הקובץ לא נפתח. אם הוא פתוח באקסל, שומרים וסוגרים אותו ומנסים שוב.'); }
  const x = xlParse(xlSheets(zip)), row = Quotes.cur, cat = Quotes.cat.data;
  if (!cat.xl) throw new Error('טבלת ההתאמה בין האקסל לפורטל חסרה במחירון.');
  const skip = new Set();
  const dry = () => xlApply(quoteCopy(row.data), x, cat, skip);
  const rep = dry(), again = !!(row.data.xl && row.data.xl.at);
  openModal({
    title: 'טעינה מאקסל', wide: true,
    body: `<p class="small muted"><bdi>${esc(file.name)}</bdi></p><div id="qx-rep">${xlReportHtml(rep)}</div>
      ${rep.add.length ? `<h3 class="qx-h">סעיפים שלא קיימים במחירון</h3><p class="small muted">מה שמסומן ייכנס להצעה הזאת בלבד. הלקוח יראה את השם כמו שהוא כתוב כאן.</p>
        <div class="qt-pick">${rep.add.map((a, i) => `<label><input type="checkbox" checked data-qx="${i}"><span>${esc(a.ch)}: <b>${esc(a.t)}</b>, ${a.q.toLocaleString('en-US')} × ${ils(a.p)}${a.bare ? '<small class="qx-bare">באקסל אין שם לשורה הזאת</small>' : ''}</span></label>`).join('')}</div>` : ''}
      ${again ? '<div class="qt-warn"><b>כבר נטען אקסל להצעה הזאת.</b> טעינה חוזרת תחליף את הכמויות והמחירים שנטענו, גם אם תיקנת אותם בפורטל.</div>' : ''}`,
    foot: `<button class="btn btn-primary" id="qx-ok" ${rep.chs.length ? '' : 'disabled'}>טעינה להצעה</button><button class="btn btn-ghost" data-close>ביטול</button>`,
    onOpen(el) {
      el.querySelectorAll('[data-qx]').forEach((b) => (b.onchange = () => { const k = rep.add[+b.dataset.qx].key; b.checked ? skip.delete(k) : skip.add(k); el.querySelector('#qx-rep').innerHTML = xlReportHtml(dry()); }));
      el.querySelector('#qx-ok').onclick = async (e) => {
        e.target.disabled = true;
        if (Quotes.cur !== row) { closeModal(); return; }
        const next = quoteCopy(row.data);
        xlApply(next, x, cat, skip);
        const old = row.data.xl && row.data.xl.path, path = `quotes/internal/${row.id}/${Date.now()}.xlsx`;
        const { error } = await Live.sb.storage.from('files').upload(path, file, { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        Object.assign(next.xl, { file: file.name, at: new Date().toISOString(), path: error ? '' : path });
        row.data = next;
        Quotes.mark('quote');
        closeModal();
        done();
        await Quotes.flush('quote');
        if (old && !error && !Quotes.dirty.quote) Live.sb.storage.from('files').remove([old]);
        toast(error ? 'האקסל נטען להצעה, אבל העותק שלו לא נשמר בפורטל.' : 'האקסל נטען להצעה');
      };
    },
  });
}

const xlPick = () => `<label class="btn btn-primary btn-sm qt-file">${icon('documents')}טעינה מאקסל<input type="file" id="qx-file" accept=".xlsx"></label>`;
const xlInfo = (d) => (d.xl && d.xl.at ? `<p class="small muted qx-info">${icon('shield', 'xs')} נטען מאקסל: <bdi>${esc(d.xl.file)}</bdi>, ${fmtDate(d.xl.at.slice(0, 10))}${d.xl.path ? ' <button class="link-btn small" id="qx-get">הורדת הקובץ</button>' : ''}</p>` : '');
function xlMount(root) {
  const input = root.querySelector('#qx-file'), get = root.querySelector('#qx-get');
  if (input) input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try { await xlLoadFile(file, () => App.render()); } catch (e) { alert(e.message); }
    input.value = '';
  };
  if (get) get.onclick = async () => {
    const x = Quotes.cur.data.xl, { data, error } = await Live.sb.storage.from('files').createSignedUrl(x.path, 60, { download: x.file });
    if (error) return toast('ההורדה נכשלה: ' + error.message);
    location.href = data.signedUrl;
  };
}
