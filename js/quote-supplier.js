/* Reads a supplier's PDF quote in the browser (pdf.js, loaded on demand). The file is never uploaded: only what was read is kept, in the quote itself.
   Rules exist per supplier template. Today: one aluminium template (Klil series, sizes in mm),
   and the priced table of Invoice-Maven documents (air conditioning). Scanned files have no text and cannot be read. */

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/';
const SUP_NOTE = 'המידות הסופיות ייקבעו לאחר מדידה באתר.';

async function supplierPages(file) {
  let lib;
  try { lib = await import(PDFJS + 'pdf.min.mjs'); } catch { throw new Error('רכיב הקריאה לא נטען. בודקים את החיבור לאינטרנט ומנסים שוב.'); }
  lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 });
  try {
    const doc = await task.promise.catch(() => { throw new Error('זה לא קובץ PDF תקין, או שהוא נעול בסיסמה.'); });
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const t = await (await doc.getPage(p)).getTextContent();
      pages.push(t.items.filter((i) => i.str && i.str.trim()).map((i) => ({ x: i.transform[4], y: i.transform[5], w: i.width, s: i.str.trim() })));
    }
    return pages;
  } finally { task.destroy(); }
}

// Letters with positions -> lines, top to bottom; each line is a list of cells, right to left.
function supLines(items, gap = 9) {
  const lines = [];
  [...items].sort((a, b) => b.y - a.y).forEach((i) => { const l = lines.find((k) => Math.abs(k.y - i.y) < 3); if (l) l.it.push(i); else lines.push({ y: i.y, it: [i] }); });
  return lines.map((l) => {
    const cells = [];
    let left = null;
    l.it.sort((a, b) => b.x - a.x).forEach((i) => {
      const space = left === null ? Infinity : left - (i.x + i.w);
      if (space > gap) cells.push({ r: i.x + i.w, s: i.s });
      else cells[cells.length - 1].s += (space > 1.6 ? ' ' : '') + i.s;
      left = i.x;
    });
    return { y: l.y, cells, s: cells.map((c) => c.s).join(' ') };
  }).filter((l) => /[\p{L}\d]/u.test(l.s));
}
// 36.550 is thirty-six thousand in this layout
const supNum = (s) => { const t = String(s).replace(/[₪\s]/g, ''); return parseFloat(/^-?\d{1,3}([.,]\d{3})+$/.test(t) ? t.replace(/[.,]/g, '') : t.replace(/,/g, '')); };
const supTidy = (s) => s.replace(/\s*\+\s*/g, ' + ').replace(/(\p{L})\s*-\s+/gu, '$1 - ').replace(/\s+-(?=\p{L})/gu, ' - ').replace(/\s+/g, ' ').replace(/^[\s+-]+|[\s+-]+$/g, '').replace(/LOW[\s-]*E\b/gi, 'LOW\u00a0E'); // kept on one line

// A plain priced table: פירוט, כמות, מחיר, סה"כ. A description may continue on the lines below its row.
function supplierTable(pages) {
  const isNum = (s) => /^-?₪?-?\d[\d.,]*₪?$/.test(s.replace(/\s/g, '')), items = [], foot = {};
  let on = false, last = null;
  pages.forEach((pg) => {
    supLines(pg).forEach((l) => {
      const c = l.cells.map((x) => x.s), v = supNum(c[c.length - 1]);
      if (c.length === 4 && c[0] === 'פירוט' && c[1] === 'כמות') { on = true; last = null; return; }
      if (!on) return;
      if (/^סה['"״׳]+כ:?$/.test(c[0])) { foot.sum = v; last = null; return; }
      if (/^הנחה/.test(c[0])) { foot.off = Math.abs(v); return; }
      if (/מע['"״׳]+מ$/.test(c[0]) && c.length === 2) { foot.vat = parseFloat(c[0]) || 18; return; }
      if (/^סה['"״׳]+כ לתשלום/.test(c[0])) { foot.gross = v; on = false; return; }
      if (c.length === 4 && c.slice(1).every(isNum)) { last = { t: c[0], q: supNum(c[1]), price: supNum(c[2]), sum: v, y: l.y }; items.push(last); }
      else if (last && c.length === 1 && last.y - l.y < 18) { last.t += ' ' + c[0]; last.y = l.y; }
      else last = null;
    });
    last = null;
  });
  if (!items.length) return null;
  const warn = [], near = (a, b) => Math.abs(a - b) <= 2, f = (n) => Math.round(n).toLocaleString('en-US');
  items.forEach((i) => { if (!near(i.price * i.q, i.sum)) warn.push(`${i.t.slice(0, 40)}: כמות כפול מחיר לא שווה לסכום השורה`); });
  const total = items.reduce((a, i) => a + i.sum, 0), sum = foot.sum ?? total, net = sum - (foot.off || 0);
  if (foot.sum === undefined) warn.push('לא נמצא סיכום בקובץ, ולכן הסכום לא נבדק מולו.');
  else if (!near(total, sum)) warn.push(`סכום השורות ${f(total)} שונה מהסיכום בקובץ ${f(sum)}. צריך לבדוק.`);
  if (foot.gross !== undefined && !near(net * (1 + (foot.vat ?? 0) / 100), foot.gross)) warn.push(`הסכום לתשלום בקובץ (${f(foot.gross)}) לא תואם למחיר שנקרא. צריך לבדוק.`);
  // The models alone say nothing to the client; the document's title does.
  const wall = pages.some((p) => supLines(p).some((l) => /^מזגנים עיליים/.test(l.s)));
  const text = pages.map((p) => supLines(p).map((l) => l.s).join(' ')).join(' ');
  // Warranty is told to the client only when this supplier's own document states it.
  const inst = (text.match(/(\d+) שנות אחריות על עבודות ההתקנה/) || [])[1], maker = (text.match(/האחריות על המזגן[^.\d]{0,30}(\d+) שנים[^.]{0,30}היצרן/) || [])[1];
  const note = [inst && `${inst} שנות אחריות על ההתקנה`, maker && `${maker} שנות אחריות על המזגנים מטעם היצרן`].filter(Boolean).join(', ');
  const days = (text.match(/בתוקף ל[^\d]{0,6}(\d+) י(?:ום|מים)/) || [])[1];
  if (days) warn.push(`הצעת הספק בתוקף ל־${days} יום.`);
  return { kind: 'list', note: note && note + '.', extras: [], sum, off: foot.off || 0, pct: 0, net, warn,
    items: items.map((i) => {
      // "MODEL - room": the room goes to its own column
      const m = i.t.match(/^([A-Z][A-Z\d .\/-]*?)\s*-\s+([\p{Script=Hebrew}][\p{L}\d '"-]*)$/u);
      return { room: m ? m[2].trim() : '', t: (m ? (wall ? 'מזגן עילי ' : '') + m[1] : i.t).replace(/(^|\s)כס(?=\s|$)/g, '$1כ"ס').replace(/\s+,/g, ',').trim(),
        q: i.q.toLocaleString('en-US') + (/פריסת צנרת/.test(i.t) ? ' מטר' : ''), sum: i.sum };
    }) };
}

function supplierParse(pages) {
  if (!pages.some((p) => p.length)) throw new Error('הקובץ סרוק (תמונה בלי טקסט), ולכן אי אפשר לקרוא אותו לבד. מבקשים מהספק את ה־PDF המקורי, או ממלאים ידנית.');
  const list = supplierTable(pages);
  if (list) return list;
  const mm = (s) => { const m = s.match(/^(\d+)\s*מ['"״׳]+מ$/); return m ? +m[1] : 0; };
  const isNum = (s) => /^-?\d[\d.,]*$/.test(s);
  const items = [], extras = [], foot = {};
  pages.forEach((pg) => {
    const all = supLines(pg);
    const end = all.find((l) => l.cells[0].r < 300 && /^(סה['"״׳]+כ|סיכום ביניים)\s*:/.test(l.s));
    if (end) {
      all.filter((l) => l.y <= end.y + 1).forEach((l) => {
        const v = supNum((l.s.match(/-?\d[\d.,]*$/) || [''])[0]);
        if (/^(סה['"״׳]+כ|סיכום ביניים)\s*:/.test(l.s)) foot.sum = v;
        else if (/^הנחה/.test(l.s)) { foot.off = Math.abs(v); foot.pct = parseFloat((l.s.match(/([\d.]+)%/) || [])[1]) || 0; }
        else if (/^לפני מע/.test(l.s)) foot.net = v;
      });
    }
    // A row starts at a line with two sizes (height, then width), or at a line that says "שורה" (an extra without sizes).
    const starts = all.filter((l) => (!end || l.y > end.y) && (l.cells.filter((c) => mm(c.s)).length === 2 || (l.cells[0].s === 'שורה' && l.cells.length > 1)));
    starts.forEach((st, k) => {
      const bottom = starts[k + 1] ? starts[k + 1].y + 2 : end ? end.y + 2 : 0;
      const part = pg.filter((i) => i.y < st.y - 3 && i.y > bottom);
      const right = supLines(part.filter((i) => i.x > 404)), spec = supLines(part.filter((i) => i.x <= 404 && i.x > 200)).map((l) => l.s);
      const size = st.cells.map((c) => mm(c.s)).filter(Boolean), nums = st.cells.map((c) => c.s).filter(isNum).map(supNum);
      const [price, q, sum] = nums.length >= 3 ? nums.slice(-3) : [NaN, 1, NaN];
      if (!size.length) { extras.push({ t: right.map((l) => l.s).filter((s) => s !== 'כולל').join(' '), price: sum }); return; }
      let n = '';
      if (right[0] && /^א\s?\d+$/.test(right[0].s)) n = right.shift().s.replace(/\s/g, '');
      // Room, description and series are separated by a wider gap than the lines of one text.
      const groups = [];
      right.forEach((l, i) => { if (!i || right[i - 1].y - l.y > 16) groups.push([]); groups[groups.length - 1].push(l.s); });
      const g = groups.map((x) => x.join(' '));
      const series = g.length > 1 ? g.pop() : '', room = g.length > 1 ? g.shift() : '';
      const text = spec.join(' ');
      const color = (text.match(/צבע:\s*(.*?)(?=\s*(?:גוון )?זכוכית:|$)/) || [])[1] || '';
      const kind = (text.match(/(?:^|\s)זכוכית:\s*(.*?)(?=\s*גוון זכוכית:|$)/) || [])[1] || '';
      const tint = (text.match(/גוון זכוכית:\s*(.*)$/) || [])[1] || '';
      const pane = kind.split(/\s*(?:^|\s)-(?=\p{L})/u).map((t) => t.trim()).filter((t) => t && !/^רשת/.test(t)).map((t) => t.replace(/^זכוכית\s+/, ''));
      items.push({ n, room, t: supTidy(g.join(' ')), series: series.replace(/\s*-\s*/, ' ').trim(), w: size[1] / 10, h: size[0] / 10, q: q || 1,
        glass: [...pane, supTidy(tint).replace(/^זכוכית\s+/, '')].filter(Boolean).join(', '), color: color.replace(/\bral\b/i, 'RAL').trim(), price, sum });
    });
  });
  if (!items.length) throw new Error('התבנית של הקובץ הזה עוד לא מוכרת, ולכן שום דבר לא השתנה. אפשר למלא ידנית, או לתת ל־Claude את הקובץ כדי שיוסיף אותה.');

  const warn = [], near = (a, b) => Math.abs(a - b) <= 2;
  const total = items.reduce((a, i) => a + (i.sum || 0), 0) + extras.reduce((a, e) => a + (e.price || 0), 0);
  const name = (i) => [i.n, i.room].filter(Boolean).join(' ') || i.t;
  items.forEach((i) => {
    if (!Number.isFinite(i.sum) || !near(i.price * i.q, i.sum)) warn.push(`${name(i)}: המחיר לא נקרא היטב`);
    const miss = [['room', 'מיקום'], ['t', 'תיאור'], ['series', 'סדרה'], ['glass', 'זכוכית']].filter(([k]) => !i[k]).map(([, t]) => t);
    if (miss.length) warn.push(`${name(i)}: חסר ${miss.join(', ')}`);
  });
  const nums = items.map((i) => +i.n.slice(1)).filter(Boolean), skip = [];
  for (let k = 1; k < Math.max(0, ...nums); k++) if (!nums.includes(k)) skip.push('א' + k);
  if (skip.length) warn.push(`המספור של הספק מדלג על ${skip.join(', ')}. כדאי לוודא שלא חסר פתח.`);
  if (foot.sum === undefined) warn.push('לא נמצא סיכום בקובץ, ולכן הסכום לא נבדק מולו.');
  else if (!near(total, foot.sum)) warn.push(`סכום השורות ${Math.round(total).toLocaleString('en-US')} שונה מהסיכום בקובץ ${foot.sum.toLocaleString('en-US')}. צריך לבדוק.`);
  const net = foot.net ?? (foot.sum ?? total) - (foot.off || 0);
  if (foot.sum !== undefined && !near(foot.sum - (foot.off || 0), net)) warn.push('המחיר לפני מע"מ לא תואם לסיכום פחות ההנחה. צריך לבדוק.');
  return { items, extras, sum: foot.sum ?? total, off: foot.off || 0, pct: foot.pct || 0, net, warn };
}

// What is kept in the quote chapter. `sp` (the supplier's price of the row, after the discount) is internal and never reaches the client document.
function supplierToChapter(c, r, file) {
  const colors = [...new Set(r.items.map((i) => i.color).filter(Boolean))], rate = r.sum ? r.net / r.sum : 1;
  const free = r.extras.filter((e) => e.t && !e.price).map((e) => e.t), paid = r.extras.filter((e) => e.t && e.price);
  c.cost = String(r.net);
  if (r.kind === 'list') {
    c.sup = { kind: 'list', file, count: r.items.length, sum: r.sum, off: r.off, pct: 0, net: r.net, warn: r.warn, note: r.note || '',
      items: r.items.map((i) => ({ id: quoteId(), room: i.room, t: i.t, q: i.q, sp: Math.round(i.sum * rate) || 0 })) };
    return;
  }
  c.sup = {
    file, count: r.items.length, sum: r.sum, off: r.off, pct: r.pct, net: r.net, warn: r.warn,
    items: [...r.items.map((i) => ({ id: quoteId(), room: i.room, t: i.t, w: String(i.w), h: String(i.h), series: i.series, glass: i.glass + (colors.length > 1 && i.color ? `, ${i.color}` : ''), q: String(i.q), sp: Math.round(i.sum * rate) || 0 })),
      ...paid.map((e) => ({ id: quoteId(), room: '', t: e.t, w: '', h: '', series: '', glass: '', q: '1', sp: Math.round(e.price * rate) }))],
    note: [colors.length === 1 ? `צבע הפרופילים: ${colors[0]}.` : '', free.length ? `כולל ${free.join(', ')}.` : '', /מדידה/.test(c.extra || '') ? '' : SUP_NOTE].filter(Boolean).join(' '),
  };
}
const supSize = (i) => (qHas(i.w) && qHas(i.h) ? `${i.w}×${i.h}` : '');
// The client's table of a supplier chapter: columns (w = width in Word, of 10,200) and rows. Never prices.
function supplierDoc(s) {
  const items = s.items.filter((i) => i.t.trim());
  if (s.kind === 'list') {
    const rooms = items.some((i) => (i.room || '').trim());
    return { cols: [{ h: 'פריט', w: rooms ? 6500 : 8300 }, ...(rooms ? [{ h: 'מיקום', w: 1800, n: true }] : []), { h: 'כמות', w: 1400, n: true }],
      rows: items.map((i) => ({ t: i.t, cells: [i.t.trim(), ...(rooms ? [i.room || ''] : []), i.q || ''] })) };
  }
  return { cols: [{ h: 'מיקום', w: 1350 }, { h: 'פריט', w: 3550 }, { h: 'רוחב×גובה, ס"מ', w: 1300, n: true, ltr: true }, { h: 'סדרה / פרופיל', w: 1400 }, { h: 'זכוכית', w: 2100 }],
    rows: items.map((i) => ({ t: i.t, cells: [i.room, i.t.trim() + (qNum(i.q) > 1 ? ` (${qNum(i.q)} יח')` : ''), supSize(i), i.series, i.glass] })) };
}

function supplierHtml(c) {
  const s = c.sup, n = (v) => Number(v).toLocaleString('en-US');
  const pick = (label, cls) => `<label class="btn btn-sm ${cls} qt-file">${icon('documents')}${label}<input type="file" accept="application/pdf,.pdf" data-supfile></label>`;
  if (!s) return `<div class="qt-addch" style="margin:0">${pick('קריאת הצעת הספק מ־PDF', 'btn-primary')}<span class="small muted" style="align-self:center">הקובץ נקרא במחשב שלך ולא נשמר.</span></div>`;
  const list = s.kind === 'list';
  const f = (k, label, v, cls = '', attr = '') => `<label class="qt-f ${cls}"><span>${label}</span><input class="input" data-sk="${k}" ${attr} value="${esc(v ?? '')}"></label>`;
  return `<div class="qt-box"><p class="small muted">${icon('shield', 'xs')} פנימי: מה שנקרא מהקובץ</p>
      <div><bdi>${esc(s.file)}</bdi>: ${s.count} ${list ? 'סעיפים' : 'פתחים'}, סה"כ ${n(s.sum)}${s.off ? `, הנחה ${s.pct ? s.pct + '% ' : ''}(${n(s.off)})` : ''}, <b>לפני מע"מ ${n(s.net)}</b></div>
      ${s.warn.length ? `<div class="qt-warn">${s.warn.map((t) => `<div>${esc(t)}</div>`).join('')}</div>` : ''}
      <div class="qt-addch" style="margin:10px 0 0">${pick('קובץ מעודכן', 'btn-ghost')}<button class="btn btn-sm btn-quiet" data-act="supclear">הסרת הרשימה</button></div></div>
    <h4 class="qt-g">הרשימה ללקוח, בלי מחירים</h4>
    ${s.items.map((i, k) => `<div class="qt-sup ${list ? 'list' : ''}" data-si="${esc(i.id)}"><b class="k">${k + 1}</b>
      ${f('room', 'מיקום', i.room, 'r')}<label class="qt-f t"><span>פריט</span><textarea class="input" rows="1" data-sk="t">${esc(i.t)}</textarea></label>
      ${list ? f('q', 'כמות', i.q, 'z') : `${f('w', 'רוחב, ס"מ', i.w, 'z', 'inputmode="decimal"')}${f('h', 'גובה, ס"מ', i.h, 'z', 'inputmode="decimal"')}${f('q', 'כמות', i.q, 'z', 'inputmode="decimal"')}
      ${f('series', 'סדרה / פרופיל', i.series, 's')}${f('glass', 'זכוכית', i.glass, 'g')}`}<button class="link-btn small" data-act="supdel">מחיקה</button></div>`).join('')}
    <div class="qt-addch" style="margin:0"><button class="btn btn-sm btn-ghost" data-act="supadd">${icon('plus')}${list ? 'סעיף' : 'פתח'}</button></div>
    <label class="field"><span>הערה מתחת לרשימה (מופיע ללקוח)</span><textarea class="input" rows="2" data-snote>${esc(s.note)}</textarea></label>`;
}
