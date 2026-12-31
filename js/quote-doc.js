/* The client's document of a quote (page bo-quotes?id=…&view=doc, Jorge only): preview, PDF (the browser's print) and Word (docx, loaded on demand).
   Both are drawn from quoteDocModel, which carries only what the client may see: no office costs, margins or supplier prices. */

const QUOTE_FIRM = { address: 'זרחין 7, רעננה', phone: '052-6248756', email: 'ji@casa-pueblo.co.il', site: 'www.casa-pueblo.co.il' };
const QUOTE_DOCX = 'https://cdn.jsdelivr.net/npm/docx@9.22.0/dist/index.iife.js';
const qMoney = (n) => Math.round(n).toLocaleString('en-US') + ' ₪';

function quoteDocModel(r) {
  const d = r.data;
  const family = (r.client || '').trim().replace(/^(ל?משפחת|משפ')\s+/, '');
  let intro = (d.intro || '').replaceAll('[שם]', family || '[שם]');
  intro = (r.address || '').trim() ? intro.replaceAll('[כתובת]', r.address.trim()) : intro.replace(/ ב\[כתובת\]/g, '');
  const empty = [];
  const chapters = d.chs.filter((c) => {
    if (!c.on) return false;
    if (qChSum(c)) return true;
    // A chapter left on without quantities or a price is not part of the offer.
    empty.push(c.name);
    return false;
  }).map((c, i) => ({
    n: i + 1, name: c.name, desc: (c.desc || '').trim(), extra: [c.mode === 'supplier' && c.sup ? c.sup.note : '', c.extra].map((t) => (t || '').trim()).filter(Boolean).join('\n'), cols: c.mode === 'supplier' && c.sup ? supplierDoc(c.sup).cols : null, mode: c.mode, total: qChSum(c),
    rows: c.mode === 'supplier' && c.sup ? supplierDoc(c.sup).rows.map((x) => ({ g: '', note: '', ...x }))
      : c.mode === 'supplier' ? (c.spec || '').split('\n').map((t) => t.trim()).filter(Boolean).map((t) => ({ g: '', t, note: '' }))
      : c.items.filter((it) => it.on !== false && it.t.trim() && (c.mode === 'lump' || qNum(it.q)))
        .map((it) => ({ g: it.g || '', t: it.t.trim(), note: (it.note || '').trim(), ...(c.mode === 'items' ? { u: it.u || '', q: qNum(it.q).toLocaleString('en-US'), p: qMoney(qPrice(it)), s: qMoney(qItemSum(it)) } : {}) })),
  }));
  const t = qTotals(d);
  const m = {
    client: r.client || '', address: r.address || '', date: fmtDate(d.date), intro: intro.trim(), chapters, sum: t.sum, disc: t.disc, net: t.net, vat: t.vat, gross: t.gross, rate: t.rate,
    notes: d.notes.filter((n) => n.on && n.t.trim()).map((n) => quoteNoteText(n, d)),
  };
  // What to look at before it goes to the client.
  const warn = [];
  const holes = (where, t) => (t.match(/\[[^\]]+\]/g) || []).forEach((h) => warn.push(`${where}: נשאר ${h}`));
  holes('הקדמה', m.intro);
  chapters.forEach((c) => { holes(c.name, c.desc + ' ' + c.extra); c.rows.forEach((x) => holes(c.name, x.t + ' ' + x.note)); });
  if (t.over) warn.push('המחיר הסופי שנרשם גבוה מסכום ההצעה, ולכן לא נכנס');
  qMissing(d).forEach((t) => warn.push(`${t}: יש כמות ואין מחיר`));
  chapters.filter((c) => c.mode === 'supplier' && !c.rows.length).forEach((c) => warn.push(`${c.name}: אין רשימת פריטים, הלקוח יראה רק סכום`));
  return { ...m, warn, empty };
}
const qMinus = (n) => `\u202a−${Math.round(n).toLocaleString('en-US')}\u202c ₪`; // the minus stays left of the number
const quoteDocName = (m) => `הצעת מחיר${m.client ? ' - ' + m.client : ''} - ${m.date}`.replace(/[\\/:*?"<>|]+/g, '-');

/* ---------- HTML: the preview, and what is printed to PDF ---------- */
function quoteDocHtml(m) {
  const logo = '<img class="qd-logo" src="assets/img/logo-doc.png" alt="CASA PUEBLO, מקבוצת אופטימו ק. בע&quot;מ">';
  const table = (c) => {
    if (c.cols) return `<table class="open"><thead><tr><th class="i">#</th>${c.cols.map((k) => `<th${k.n ? '' : ` style="width:${c.cols.filter((x) => !x.n).length === 1 ? 100 : Math.round(k.w / 102)}%"`}>${esc(k.h)}</th>`).join('')}</tr></thead><tbody>${c.rows.map((x, i) => `<tr><td class="i">${i + 1}</td>${x.cells.map((t, k) => `<td${c.cols[k].n ? ' class="n"' : ''}><bdi${c.cols[k].ltr ? ' dir="ltr"' : ''}>${esc(t)}</bdi></td>`).join('')}</tr>`).join('')}</tbody></table>
      <div class="qd-sum"><span>סה"כ ${esc(c.name)}</span><b>${qMoney(c.total)}</b></div>`;
    const items = c.mode === 'items', cols = items ? 5 : c.rows.length ? 2 : 1;
    let g = '';
    const body = c.rows.map((x, i) => {
      const head = x.g !== g ? `<tr class="g"><td colspan="${cols}">${esc(x.g)}</td></tr>` : '';
      g = x.g;
      const text = `${esc(x.t)}${x.note ? `<small>${esc(x.note)}</small>` : ''}`;
      return head + (items ? `<tr><td>${text}</td><td class="n">${esc(x.u)}</td><td class="n">${x.q}</td><td class="n">${x.p}</td><td class="n">${x.s}</td></tr>` : `<tr><td class="i">${i + 1}</td><td>${text}</td></tr>`);
    }).join('');
    return `<table class="${items ? '' : 'list'}">${items ? '<thead><tr><th>תיאור העבודה</th><th>יחידה</th><th>כמות</th><th>מחיר יחידה</th><th>סה"כ</th></tr></thead>' : c.rows.length ? '<thead><tr><th class="i">#</th><th>תיאור</th></tr></thead>' : ''}<tbody>${body}</tbody></table>
      <div class="qd-sum"><span>סה"כ ${esc(c.name)}</span><b>${qMoney(c.total)}</b></div>`;
  };
  return `<article class="qd" dir="rtl">
    ${m.intro ? `<section class="qd-page qd-intro">${logo}<div class="qd-when">${esc(m.date)}</div><div class="qd-letter">${esc(m.intro)}</div>
      <footer>${esc(QUOTE_FIRM.address)} · <bdi>${QUOTE_FIRM.phone}</bdi> · <bdi>${QUOTE_FIRM.email}</bdi> · <bdi>${QUOTE_FIRM.site}</bdi></footer></section>` : ''}
    <section class="qd-page">${logo}
      <h1>הצעת מחיר לעבודות שיפוץ</h1>
      <div class="qd-when">${esc([m.client, m.address, m.date].filter(Boolean).join(' · '))}</div>
      ${m.chapters.map((c) => `<section class="qd-ch"><h2>${c.n}. ${esc(c.name)}</h2>${c.desc ? `<p>${esc(c.desc)}</p>` : ''}${table(c)}${c.extra.split('\n').filter(Boolean).map((t) => `<p class="x">${esc(t)}</p>`).join('')}</section>`).join('')}
      <section class="qd-total"><h2>סיכום ההצעה</h2><table><tbody>${m.chapters.map((c) => `<tr><td>${c.n}. ${esc(c.name)}</td><td class="n">${qMoney(c.total)}</td></tr>`).join('')}
        ${m.disc ? `<tr class="t"><td>סה"כ עבודות</td><td class="n">${qMoney(m.sum)}</td></tr><tr><td>הנחה</td><td class="n">${qMinus(m.disc)}</td></tr>` : ''}
        <tr class="t"><td>סה"כ לפני מע"מ</td><td class="n">${qMoney(m.net)}</td></tr><tr><td>מע"מ ${m.rate}%</td><td class="n">${qMoney(m.vat)}</td></tr>
        <tr class="t big"><td>סה"כ כולל מע"מ</td><td class="n">${qMoney(m.gross)}</td></tr></tbody></table></section>
      ${m.notes.length ? `<section class="qd-notes"><h2>הערות כלליות</h2><ul>${m.notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>` : ''}
    </section></article>`;
}

function quoteDocPage() {
  const r = Quotes.cur, m = quoteDocModel(r), back = `#/bo-quotes?id=${esc(r.id)}`;
  const warn = [...new Set(m.warn)];
  return {
    title: 'המסמך ללקוח',
    // @page lives inside this view, so it never affects printing from other screens.
    html: `<style>@page { size: A4; margin: 14mm 14mm 17mm; @bottom-center { content: "CASA PUEBLO  ·  " counter(page) " / " counter(pages); font: 9pt Assistant, Arial, sans-serif; color: #1f4e79; } }</style>
      <div class="qd-bar"><div class="page-head"><div><a class="link-btn small" href="${back}">חזרה לעריכה</a><h1>המסמך ללקוח</h1><p>כך הלקוח יראה את ההצעה, בלי עלויות ובלי רווחים.</p></div>
        <div class="head-actions" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-accent" id="qd-pdf" ${m.chapters.length ? '' : 'disabled'}>${icon('download')}PDF</button><button class="btn btn-ghost" id="qd-word" ${m.chapters.length ? '' : 'disabled'}>${icon('download')}Word</button></div></div>
        ${warn.length ? `<div class="qt-warn"><b>כדאי לבדוק לפני ששולחים</b>${warn.map((t) => `<div>${esc(t)}</div>`).join('')}</div>` : ''}
        ${m.empty.length ? `<p class="small muted">דלוקים בלי מחיר, ולכן לא במסמך: ${esc(m.empty.join(', '))}.</p>` : ''}</div>
      ${m.chapters.length ? quoteDocHtml(m) : '<div class="empty">עוד אין פרק עם מחיר. ממלאים כמויות או סכום, והמסמך נבנה לבד.</div>'}`,
    mount(root) {
      const sure = () => !warn.length || confirm(`יש ${warn.length === 1 ? 'דבר אחד' : warn.length + ' דברים'} שכדאי לבדוק:\n\n${warn.slice(0, 8).join('\n')}\n\nלהמשיך בכל זאת?`);
      root.querySelector('#qd-pdf').onclick = async () => {
        if (!sure()) return;
        await Promise.all([document.fonts.ready, ...[...root.querySelectorAll('.qd img')].map((i) => i.decode().catch(() => {}))]);
        const old = document.title;
        document.title = quoteDocName(m); // the browser proposes it as the file name
        window.addEventListener('afterprint', () => { document.title = old; }, { once: true });
        window.print();
      };
      const w = root.querySelector('#qd-word');
      w.onclick = async () => {
        if (!sure()) return;
        w.disabled = true;
        try {
          const url = URL.createObjectURL(await quoteDocWord(m));
          const a = Object.assign(document.createElement('a'), { href: url, download: quoteDocName(m) + '.docx' });
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (e) { toast('קובץ ה־Word לא נוצר: ' + e.message); }
        w.disabled = false;
      };
    },
  };
}

/* ---------- Word ---------- */
let quoteDocxP = null;
function quoteDocxLib() {
  return quoteDocxP || (quoteDocxP = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = QUOTE_DOCX;
    s.onload = ok;
    s.onerror = () => { quoteDocxP = null; no(new Error('בודקים את החיבור לאינטרנט ומנסים שוב.')); };
    document.head.appendChild(s);
  }));
}

async function quoteDocWord(m) {
  const [logo] = await Promise.all([fetch('assets/img/logo-doc.png').then((r) => { if (!r.ok) throw new Error('הלוגו לא נטען'); return r.arrayBuffer(); }), quoteDocxLib()]);
  const D = window.docx, NAVY = '1E3554', BLUE = '1F4E79', FULL = 10200;
  const png = new DataView(logo), LOGO_H = Math.round(210 * png.getUint32(20) / png.getUint32(16));
  const run = (text, o = {}) => new D.TextRun({ text, rightToLeft: true, ...o });
  const para = (text, { r = {}, ...o } = {}) => new D.Paragraph({ bidirectional: true, children: Array.isArray(text) ? text : [run(text, r)], ...o });
  const none = { style: D.BorderStyle.NONE, size: 0, color: 'auto' }, line = { style: D.BorderStyle.SINGLE, size: 4, color: 'E5E7EB' }, thick = { style: D.BorderStyle.SINGLE, size: 12, color: NAVY };
  const cell = (text, w, { r = {}, fill, bottom = line, span, note, keep } = {}) => new D.TableCell({
    width: { size: w, type: D.WidthType.DXA }, columnSpan: span, borders: { top: none, left: none, right: none, bottom },
    margins: { top: 60, bottom: 60, left: 90, right: 90 }, ...(fill ? { shading: { type: D.ShadingType.CLEAR, color: 'auto', fill } } : {}),
    children: [para(text, { r, keepNext: keep }), ...(note ? [para(note, { keepNext: keep, r: { size: 17, color: BLUE } })] : [])],
  });
  const row = (cells, o = {}) => new D.TableRow({ cantSplit: true, children: cells, ...o });
  const table = (cols, rows) => new D.Table({ visuallyRightToLeft: true, layout: D.TableLayoutType.FIXED, borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none }, width: { size: FULL, type: D.WidthType.DXA }, columnWidths: cols, rows });
  const head = (cols, names) => row(names.map((t, i) => cell(t, cols[i], { fill: NAVY, r: { bold: true, color: 'FFFFFF', size: 19 } })), { tableHeader: true });
  const sum = (cols, label, total) => row([cell(label, FULL - cols.at(-1), { span: cols.length - 1, fill: 'F8F6F2', bottom: thick, r: { bold: true } }), cell(total, cols.at(-1), { fill: 'F8F6F2', bottom: thick, r: { bold: true } })]);
  const h2 = (t) => para(t, { heading: D.HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 360, after: 80 }, r: { size: 28, color: BLUE } });
  const mark = () => new D.Paragraph({ bidirectional: true, children: [new D.ImageRun({ type: 'png', data: logo, transformation: { width: 210, height: LOGO_H } })], spacing: { after: 200 } });

  const extra = (c) => c.extra.split('\n').filter(Boolean).map((t) => para(t, { spacing: { before: 100 }, r: { size: 19, color: BLUE } }));
  const chapter = (c) => {
    const out = [h2(`${c.n}. ${c.name}`)];
    if (c.desc) out.push(para(c.desc, { keepNext: true, spacing: { after: 120 }, r: { size: 20, color: BLUE } }));
    if (c.cols) {
      const w = [500, ...c.cols.map((k) => k.w)], r = { size: 19 };
      out.push(table(w, [head(w, ['#', ...c.cols.map((k) => k.h)]),
        ...c.rows.map((x, i) => row([String(i + 1), ...x.cells].map((t, k) => cell(t, w[k], { r: k && c.cols[k - 1].ltr ? { ...r, rightToLeft: false } : r, keep: i === c.rows.length - 1 })))),
        sum(w, `סה"כ ${c.name}`, qMoney(c.total))]));
      return [...out, ...extra(c)];
    }
    const items = c.mode === 'items', cols = items ? [4700, 1600, 1000, 1400, 1500] : [600, 7900, 1700];
    const rows = [];
    if (c.rows.length) rows.push(items ? head(cols, ['תיאור העבודה', 'יחידה', 'כמות', 'מחיר יחידה', 'סה"כ']) : row([cell('#', cols[0], { fill: NAVY, r: { bold: true, color: 'FFFFFF', size: 19 } }), cell('תיאור', cols[1] + cols[2], { span: 2, fill: NAVY, r: { bold: true, color: 'FFFFFF', size: 19 } })], { tableHeader: true }));
    let g = '';
    c.rows.forEach((x, i) => {
      const keep = i === c.rows.length - 1; // the last row stays with the total
      if (x.g !== g) rows.push(row([cell(x.g, FULL, { span: cols.length, keep: true, r: { bold: true, color: BLUE } })]));
      g = x.g;
      rows.push(row(items ? [cell(x.t, cols[0], { note: x.note, keep }), cell(x.u, cols[1]), cell(x.q, cols[2]), cell(x.p, cols[3]), cell(x.s, cols[4])]
        : [cell(String(i + 1), cols[0], { r: { color: BLUE } }), cell(x.t, cols[1] + cols[2], { span: 2, note: x.note, keep })]));
    });
    rows.push(sum(cols, `סה"כ ${c.name}`, qMoney(c.total)));
    out.push(table(cols, rows));
    return [...out, ...extra(c)];
  };
  const tc = [7800, 2400];
  const total = table(tc, [...m.chapters.map((c) => row([cell(`${c.n}. ${c.name}`, tc[0]), cell(qMoney(c.total), tc[1])])),
    ...(m.disc ? [sum(tc, 'סה"כ עבודות', qMoney(m.sum)), row([cell('הנחה', tc[0]), cell(qMinus(m.disc), tc[1])])] : []),
    sum(tc, 'סה"כ לפני מע"מ', qMoney(m.net)), row([cell(`מע"מ ${m.rate}%`, tc[0]), cell(qMoney(m.vat), tc[1])]), sum(tc, 'סה"כ כולל מע"מ', qMoney(m.gross))]);

  const letter = m.intro ? [mark(), para(m.date, { spacing: { after: 240 }, r: { color: BLUE } }),
    ...m.intro.split('\n').map((t) => para(t, { spacing: { after: 60, line: 340 }, r: { size: 24 } })),
    para([run(`${QUOTE_FIRM.address} · `, { color: BLUE, size: 18 }), new D.TextRun({ text: `${QUOTE_FIRM.phone} · ${QUOTE_FIRM.email} · ${QUOTE_FIRM.site}`, color: BLUE, size: 18 })], { spacing: { before: 480 } })] : [];
  const doc = new D.Document({
    creator: 'CASA PUEBLO', title: quoteDocName(m),
    styles: { default: { document: { run: { font: 'Arial', size: 21, color: BLUE } } } },
    numbering: { config: [{ reference: 'n', levels: [{ level: 0, format: D.LevelFormat.BULLET, text: '•', alignment: D.AlignmentType.START, style: { paragraph: { indent: { start: 360, hanging: 240 } } } }] }] },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 850, bottom: 900, left: 850, right: 850 } } },
      footers: { default: new D.Footer({ children: [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun({ children: ['CASA PUEBLO  ·  ', D.PageNumber.CURRENT, ' / ', D.PageNumber.TOTAL_PAGES], size: 17, color: BLUE })] })] }) },
      children: [...letter,
        new D.Paragraph({ bidirectional: true, pageBreakBefore: !!m.intro, children: [new D.ImageRun({ type: 'png', data: logo, transformation: { width: 210, height: LOGO_H } })], spacing: { after: 200 } }),
        para('הצעת מחיר לעבודות שיפוץ', { heading: D.HeadingLevel.HEADING_1, spacing: { after: 60 }, r: { size: 38, color: BLUE, bold: true } }),
        para([m.client, m.address, m.date].filter(Boolean).join(' · '), { r: { color: BLUE } }),
        ...m.chapters.flatMap(chapter), h2('סיכום ההצעה'), total,
        ...(m.notes.length ? [h2('הערות כלליות'), ...m.notes.map((t) => para(t, { numbering: { reference: 'n', level: 0 }, spacing: { after: 60 } }))] : [])],
    }],
  });
  return D.Packer.toBlob(doc);
}
