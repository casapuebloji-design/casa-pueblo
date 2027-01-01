/* Reading a Word or Excel document inside the portal, without downloading it (Jorge only: office documents and clients' documents).
   The file is drawn in this browser and sent to no outside service. Word: docx-preview, with what it does not know added here
   (right-to-left tables, pictures and text boxes that sit at a fixed place on the page). Excel: SheetJS reads, the table is drawn here.
   Everything is drawn in a shadow root, so the document's styles and the portal's never mix. */

const DV_LIBS = {
  docx: [['https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js', 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG'],
    ['https://cdn.jsdelivr.net/npm/docx-preview@0.4.1/dist/docx-preview.min.js', 'sha384-DifWB1GSGsQgwTegPEbGdEMnGZpmfhUsx9A3WuHv+rfQVCFXMhawW/v4AZcP1FzL']],
  xlsx: [['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.mini.min.js', 'sha384-NG/W3xvO3ynQEcDQYIOcZTXRtwUs83cLv1FIl9PuqWPDuNhsMRF6wutlNLFwlb71']],
};
const dvLoaded = {};
async function dvLibs(kind) {
  await officeLibs();
  for (const [src, integrity] of DV_LIBS[kind]) {
    dvLoaded[src] = dvLoaded[src] || new Promise((ok, no) => {
      const s = Object.assign(document.createElement('script'), { src, integrity, crossOrigin: 'anonymous', onload: ok });
      s.onerror = () => { delete dvLoaded[src]; no(new Error('לא הצלחנו לטעון את רכיב התצוגה. בודקים את החיבור לאינטרנט ומנסים שוב.')); };
      document.head.appendChild(s);
    });
    await dvLoaded[src];
  }
}
const dvCan = (ext) => ['docx', 'xlsx'].includes(String(ext).toLowerCase());

/* ---------- Word ---------- */
const DV_EMU = 9525; // EMU in one CSS pixel
const dvAll = (n, name) => [...n.getElementsByTagNameNS('*', name)];
const dvKid = (n, name) => n && [...n.children].find((c) => c.localName === name);
const dvVal = (n) => (n ? n.getAttribute('w:val') : null);
const dvOn = (n) => !!n && !['0', 'false', 'off'].includes(dvVal(n));

// Changes the file before it is drawn. Returns the objects that are placed on the page afterwards.
function dvPrepare(zip) {
  const xml = (p) => new DOMParser().parseFromString(zip.file(p).asText(), 'application/xml');
  const save = (p, d) => zip.file(p, new XMLSerializer().serializeToString(d));
  const swap = (pPr) => { const jc = dvKid(pPr, 'jc'), v = dvVal(jc); if (v === 'left' || v === 'right') jc.setAttribute('w:val', v === 'left' ? 'right' : 'left'); };

  // In a right-to-left paragraph Word's "left" means its start, the right side.
  const rtl = {};
  let base = false;
  if (zip.file('word/styles.xml')) {
    const d = xml('word/styles.xml'), by = {};
    dvAll(d, 'style').forEach((s) => { by[s.getAttribute('w:styleId')] = s; });
    const isRtl = (s, n = 0) => { const b = s && dvKid(dvKid(s, 'pPr'), 'bidi'); return b ? dvOn(b) : !!s && n < 12 && isRtl(by[dvVal(dvKid(s, 'basedOn'))], n + 1); };
    Object.entries(by).forEach(([id, s]) => { rtl[id] = isRtl(s); if (s.getAttribute('w:type') === 'paragraph' && s.getAttribute('w:default') === '1') base = rtl[id]; });
    Object.entries(by).forEach(([id, s]) => { if (rtl[id] && dvKid(s, 'pPr')) swap(dvKid(s, 'pPr')); });
    save('word/styles.xml', d);
  }

  const objs = [];
  const tables = [];
  Object.keys(zip.files).filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n)).forEach((part) => {
    const d = xml(part);
    dvAll(d, 'pPr').forEach((pPr) => { const b = dvKid(pPr, 'bidi'), st = dvVal(dvKid(pPr, 'pStyle')); if (b ? dvOn(b) : st ? rtl[st] : base) swap(pPr); });
    if (part === 'word/document.xml') dvAll(d, 'tbl').forEach((t) => tables.push(dvOn(dvKid(dvKid(t, 'tblPr'), 'bidiVisual'))));
    const rels = {};
    const rp = part.replace('word/', 'word/_rels/') + '.rels';
    if (zip.file(rp)) dvAll(xml(rp), 'Relationship').forEach((r) => { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });

    dvAll(d, 'anchor').forEach((a) => {
      const box = dvAll(a, 'txbxContent')[0], pics = dvAll(a, 'pic');
      if (a.closest && a.parentElement.closest('txbxContent')) return;
      if (!box && !(pics.length && dvKid(a, 'wrapNone'))) return;
      const px = (n, k) => (n ? +n.getAttribute(k) || 0 : 0) / DV_EMU;
      const pos = (name) => { const p = dvKid(a, name), al = dvKid(p, 'align'), of = dvKid(p, 'posOffset'); return { from: p ? p.getAttribute('relativeFrom') : '', align: al ? al.textContent.trim() : '', off: of ? +of.textContent / DV_EMU : 0 }; };
      const ext = dvKid(a, 'extent');
      const o = { h: pos('positionH'), v: pos('positionV'), w: px(ext, 'cx'), ht: px(ext, 'cy'), pics: [], text: null };
      const grp = dvAll(a, 'grpSpPr')[0], gx = dvKid(grp, 'xfrm');
      const chOff = dvKid(gx, 'chOff'), chExt = dvKid(gx, 'chExt');
      const kx = px(chExt, 'cx') ? o.w / px(chExt, 'cx') : 1, ky = px(chExt, 'cy') ? o.ht / px(chExt, 'cy') : 1;
      pics.forEach((p) => {
        const blip = dvAll(p, 'blip')[0], t = rels[blip && (blip.getAttribute('r:embed') || '')];
        const file = t && zip.file(t.startsWith('/') ? t.slice(1) : 'word/' + t);
        if (!file) return;
        const x = dvAll(p, 'xfrm')[0], off = dvKid(x, 'off'), e = dvKid(x, 'ext'), src = dvAll(p, 'srcRect')[0], cut = (k) => (src ? +src.getAttribute(k) || 0 : 0) / 100000;
        o.pics.push({ file, crop: [cut('l'), cut('t'), cut('r'), cut('b')], ...(grp ? { x: (px(off, 'x') - px(chOff, 'x')) * kx, y: (px(off, 'y') - px(chOff, 'y')) * ky, w: px(e, 'cx') * kx, h: px(e, 'cy') * ky } : { x: 0, y: 0, w: o.w, h: o.ht }) });
      });
      if (box) {
        o.text = [...box.children].filter((p) => p.localName === 'p').map((p) => ({
          center: dvVal(dvKid(dvKid(p, 'pPr'), 'jc')) === 'center',
          runs: dvAll(p, 'r').map((r) => { const f = dvKid(r, 'rPr'), c = dvVal(dvKid(f, 'color')); return { t: dvAll(r, 't').map((t) => t.textContent).join(''), b: dvOn(dvKid(f, 'b')) || dvOn(dvKid(f, 'bCs')), size: +(dvVal(dvKid(f, 'szCs')) || dvVal(dvKid(f, 'sz')) || 22) / 2, color: /^[\dA-F]{6}$/i.test(c || '') ? '#' + c : '', font: (dvKid(f, 'rFonts') && dvKid(f, 'rFonts').getAttribute('w:cs')) || '' }; }),
        }));
      }
      if (!o.pics.length && !(o.text && o.text.some((p) => p.runs.some((r) => r.t.trim())))) return;
      // The place of the object is kept with a private character, found again after drawing.
      const t = d.createElementNS(d.documentElement.namespaceURI, 'w:t');
      t.textContent = `\uE000${objs.length}\uE001`;
      let old = a.parentElement;
      if (old.parentElement.localName === 'Choice') old = old.parentElement.parentElement;
      old.replaceWith(t);
      objs.push(o);
    });
    // An empty line keeps the height it has in Word.
    dvAll(d, 'p').forEach((p) => {
      if (dvAll(p, 't').some((t) => t.textContent) || dvAll(p, 'drawing').length || dvAll(p, 'pict').length) return;
      const ns = d.documentElement.namespaceURI, run = d.createElementNS(ns, 'w:r'), t = d.createElementNS(ns, 'w:t'), look = dvKid(dvKid(p, 'pPr'), 'rPr');
      if (look) run.appendChild(look.cloneNode(true));
      t.textContent = '\u200B';
      run.appendChild(t);
      p.appendChild(run);
    });
    save(part, d);
  });
  return { objs, tables };
}

function dvPlace(box, { objs, tables }) {
  const make = (tag, css, kids = []) => { const e = document.createElement(tag); e.style.cssText = css; kids.forEach((k) => e.appendChild(k)); return e; };
  [...box.querySelectorAll('section.docx table')].filter((t) => !t.closest('header, footer')).forEach((t, i) => { if (tables[i]) t.dir = 'rtl'; });
  box.querySelectorAll('section.docx').forEach((s) => { s.style.position = 'relative'; s.style.isolation = 'isolate'; });
  // The drawing breaks pages only where the writer did. A much longer page is divided here, between paragraphs and tables.
  for (let s = box.querySelector('section.docx'); s; s = s.nextElementSibling) {
    const cs = getComputedStyle(s), pageH = parseFloat(cs.minHeight), art = s.querySelector(':scope > article');
    if (!art || !pageH || s.offsetHeight < pageH * 1.25) continue;
    const kids = [...art.children], room = pageH - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), from = kids[0].getBoundingClientRect().top;
    const i = kids.findIndex((k, n) => n && k.textContent.replace(/\u200B/g, '').trim() && k.getBoundingClientRect().bottom - from > room);
    if (i < 1) continue;
    const next = s.cloneNode(false), body = art.cloneNode(false);
    [...s.children].forEach((c) => next.appendChild(c === art ? body : c.cloneNode(true)));
    kids.slice(i).forEach((k) => body.appendChild(k));
    s.after(next);
  }
  const marks = [], walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const m = walk.currentNode.data.match(/\uE000(\d+)\uE001/); if (m) marks.push([walk.currentNode, objs[+m[1]]]); }
  const todo = marks.map(([node, o]) => {
    node.data = node.data.replace(/\uE000\d+\uE001/, '\u200B');
    return [node.parentElement, o];
  });
  todo.forEach(([at, o]) => {
    const page = at.closest('section.docx'), para = at.closest('p') || at;
    if (!page) return;
    const P = page.getBoundingClientRect(), cs = getComputedStyle(page), mL = parseFloat(cs.paddingLeft), mR = parseFloat(cs.paddingRight), mT = parseFloat(cs.paddingTop), pageH = parseFloat(cs.minHeight) || P.height;
    const paper = o.h.from === 'page', L = paper ? 0 : mL, R = paper ? 0 : mR;
    const el = make('div', `position:absolute;width:${o.w}px;z-index:0;`);
    el.style.left = (o.h.align === 'right' ? P.width - R - o.w : o.h.align === 'center' ? L + (P.width - L - R - o.w) / 2 : L + o.h.off) + 'px';
    if (o.text) {
      // A label beside a paragraph (the "והואיל" of the agreement). A box that starts lower belongs to the next paragraph.
      let p = para;
      if (o.v.off > 20) for (let n = p.nextElementSibling; n; n = n.nextElementSibling) if (n.textContent.trim()) { p = n; break; }
      const r = p.getBoundingClientRect(), right = o.h.align === 'right', over = right ? o.w - (P.right - r.right) : 0;
      if (over > 0) p.style.paddingRight = over + 4 + 'px';
      o.text.forEach((t) => el.appendChild(make('div', `direction:rtl;text-align:${t.center ? 'center' : 'start'};`, t.runs.map((x) => Object.assign(make('span', `font:${x.b ? 700 : 400} ${x.size}pt ${x.font ? `"${x.font.replace(/["\\;]/g, '')}",` : ''} Calibri, Arial, sans-serif;${x.color ? `color:${x.color};` : ''}`), { textContent: x.t })))));
      p.style.position = 'relative';
      el.style.left = '';
      el.style.top = '0';
      if (right) el.style.right = `${-(P.right - r.right)}px`; else el.style.left = `${-(r.left - P.left) + L + o.h.off}px`;
      p.appendChild(el);
      return;
    }
    el.style.height = o.ht + 'px';
    // Near the bottom of the paper: kept at the bottom even if the page on the screen came out longer.
    const top = o.v.from === 'page' ? o.v.off : o.v.from === 'margin' ? mT + o.v.off : null;
    if (o.v.align === 'bottom') el.style.bottom = (o.v.from === 'page' ? 0 : parseFloat(cs.paddingBottom)) + 'px';
    else if (top === null) el.style.top = para.getBoundingClientRect().top - P.top + o.v.off + 'px';
    else if (top > pageH / 2) el.style.bottom = pageH - top - o.ht + 'px';
    else el.style.top = top + 'px';
    o.pics.forEach((p) => {
      const url = URL.createObjectURL(new Blob([p.file.asArrayBuffer()])), [l, t, r, b] = p.crop, w = p.w / (1 - l - r), h = p.h / (1 - t - b);
      const img = Object.assign(make('img', `position:absolute;max-width:none;width:${w}px;height:${h}px;left:${-l * w}px;top:${-t * h}px;`), { src: url, alt: '', onload: () => URL.revokeObjectURL(url) });
      el.appendChild(make('div', `position:absolute;overflow:hidden;left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px;`, [img]));
    });
    // Cut at the edge of the paper, as in print, and under the text, so that text is never hidden. The header and footer are the lowest, as in Word.
    page.appendChild(make('div', 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:' + (at.closest('header, footer') ? -2 : -1), [el]));
  });
}

async function dvWord(buf, root) {
  const zip = new PizZip(buf), extra = dvPrepare(zip);
  root.innerHTML = `<style>.docx-wrapper{background:none!important;padding:0!important;align-items:center!important} .docx-wrapper>section.docx{color:#000;background-color:#fff;box-shadow:0 1px 8px rgba(0,0,0,.25)!important;margin-bottom:16px!important;box-sizing:border-box}</style><div></div><div class="dv-doc"></div>`;
  const [css, box] = root.querySelectorAll('div');
  await docx.renderAsync(zip.generate({ type: 'arraybuffer' }), box, css);
  // Phones do not have Word's fonts: name a close one, or the text turns into the browser's default.
  const near = (v) => (/arial/i.test(v) ? v : v + (/david|times|frank|miriam/i.test(v) ? ', "Times New Roman", serif' : ', Arial, sans-serif'));
  css.querySelectorAll('style').forEach((t) => { t.textContent = t.textContent.replace(/(font-family:\s*)([^;}]+)/g, (m, a, v) => a + near(v.trim())); });
  box.querySelectorAll('[style*="font-family"]').forEach((e) => { e.style.fontFamily = near(e.style.fontFamily); });
  dvPlace(box, extra);
  return box;
}

/* ---------- Excel ---------- */
function dvExcel(buf, root) {
  const wb = XLSX.read(buf, { type: 'array', cellStyles: true }), zip = new PizZip(buf), text = (p) => (zip.file(p) ? zip.file(p).asText() : '');
  const dom = (s) => new DOMParser().parseFromString(s || '<x/>', 'application/xml');
  // Bold, text color and sheet direction are not given by the reader: taken from the file itself.
  const st = dom(text('xl/styles.xml')), fonts = [...((dvAll(st, 'fonts')[0] || {}).children || [])].map((f) => ({ b: !!dvKid(f, 'b'), c: ((dvKid(f, 'color') && dvKid(f, 'color').getAttribute('rgb')) || '').slice(-6) }));
  const xfs = [...((dvAll(st, 'cellXfs')[0] || {}).children || [])].map((x) => fonts[+x.getAttribute('fontId')] || {});
  const rels = {};
  dvAll(dom(text('xl/_rels/workbook.xml.rels')), 'Relationship').forEach((r) => { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
  const sheets = dvAll(dom(text('xl/workbook.xml')), 'sheet').filter((s) => !s.getAttribute('state') || s.getAttribute('state') === 'visible').map((s) => { const t = rels[s.getAttribute('r:id')] || ''; return { name: s.getAttribute('name'), path: t.startsWith('/') ? t.slice(1) : 'xl/' + t }; });
  root.innerHTML = `<style>
    .tabs{display:flex;gap:6px;overflow-x:auto;padding:2px 2px 10px;direction:rtl} .tabs button{flex:none;font:600 14px Assistant,Arial,sans-serif;padding:8px 14px;border:1px solid #c9c2b4;border-radius:999px;background:#fff;color:#1e3554;cursor:pointer} .tabs button[aria-pressed=true]{background:#1e3554;color:#fff}
    .pan{overflow-x:auto;background:#fff;box-shadow:0 1px 8px rgba(0,0,0,.25)} table{border-collapse:collapse;table-layout:fixed;font:14px Calibri,Arial,sans-serif;color:#000;background:#fff} td{border:1px solid #dcdcdc;padding:3px 5px;vertical-align:middle;overflow-wrap:break-word;text-align:start} td.n{text-align:center;white-space:nowrap;direction:ltr;overflow-wrap:normal} .none{padding:24px;font:15px Assistant,Arial,sans-serif;direction:rtl}</style><div class="tabs"></div><div class="pan"></div>`;
  const tabs = root.querySelector('.tabs'), pan = root.querySelector('.pan');
  const draw = (i) => {
    [...tabs.children].forEach((b, j) => b.setAttribute('aria-pressed', i === j));
    const ws = wb.Sheets[sheets[i].name], src = text(sheets[i].path), rtl = /<sheetView[^>]*rightToLeft="(1|true)"/.test(src);
    const fontOf = {};
    for (const m of src.matchAll(/<c\s([^>]*)>/g)) { const r = m[1].match(/\br="([A-Z]+\d+)"/), s = m[1].match(/\bs="(\d+)"/); if (r && s) fontOf[r[1]] = xfs[+s[1]]; }
    const cells = Object.keys(ws).filter((k) => k[0] !== '!' && ws[k].t !== 'z' && String(ws[k].w ?? ws[k].v ?? '').trim() !== '').map((k) => XLSX.utils.decode_cell(k));
    if (!cells.length) { pan.innerHTML = '<div class="none">הגיליון ריק</div>'; return; }
    const merges = ws['!merges'] || [], cols = ws['!cols'] || [], rows = ws['!rows'] || [];
    const lastC = cells.reduce((m, c) => Math.max(m, c.c), 0), lastR = cells.reduce((m, c) => Math.max(m, c.r), 0), full = new Set(cells.map((c) => c.r));
    const show = []; for (let c = 0; c <= lastC; c++) if (!(cols[c] && cols[c].hidden)) show.push(c);
    const width = (c) => Math.max(34, Math.round((cols[c] && cols[c].wpx) || 70));
    const under = new Map(), top = new Map();
    merges.forEach((m) => { for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) under.set(r + ',' + c, m); });
    let out = '', blank = 0;
    for (let r = 0; r <= lastR; r++) {
      if (rows[r] && rows[r].hidden) continue;
      blank = full.has(r) ? 0 : blank + 1;
      if (blank > 1) continue; // the long empty stretches of the office file
      out += '<tr>';
      for (const c of show) {
        const m = under.get(r + ',' + c);
        let span = '', cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (m) { // one cell per row for a merged range: simple, and safe with hidden or skipped rows
          const key = r + ':' + m.s.c;
          if (top.has(key)) continue;
          top.set(key, 1);
          cell = r === m.s.r ? ws[XLSX.utils.encode_cell(m.s)] : null;
          const n = show.filter((x) => x >= m.s.c && x <= m.e.c).length;
          if (n > 1) span = ` colspan="${n}"`;
        }
        const f = fontOf[XLSX.utils.encode_cell(m ? m.s : { r, c })] || {}, s = cell && cell.s, bg = s && s.patternType === 'solid' && s.fgColor && s.fgColor.rgb;
        const css = (/^[\dA-F]{6}$/i.test(bg || '') ? `background:#${bg};` : '') + (f.b ? 'font-weight:700;' : '') + (/^[\dA-F]{6}$/i.test(f.c || '') ? `color:#${f.c};` : '');
        const v = cell && cell.t !== 'z' ? String(cell.w ?? cell.v ?? '').trim() : '';
        out += `<td${span}${cell && cell.t === 'n' ? ' class="n"' : ''}${css ? ` style="${css}"` : ''}>${esc(v)}</td>`;
      }
      out += '</tr>';
    }
    pan.innerHTML = `<table dir="${rtl ? 'rtl' : 'ltr'}" style="width:${show.reduce((t, c) => t + width(c), 0)}px"><colgroup>${show.map((c) => `<col style="width:${width(c)}px">`).join('')}</colgroup>${out}</table>`;
    pan.dir = rtl ? 'rtl' : 'ltr';
  };
  sheets.forEach((s, i) => { const b = document.createElement('button'); b.textContent = s.name; b.onclick = () => draw(i); tabs.appendChild(b); });
  if (sheets.length < 2) tabs.style.display = 'none';
  draw(0);
}

/* ---------- the window ---------- */
// name: with its extension. path: in the private bucket, or blob: a file just made here. download: what the button does.
function openDocView({ name, path, blob, download }) {
  const ext = officeExt(name);
  openModal({
    title: name.replace(/\.[a-z0-9]{1,5}$/i, ''), cls: 'doc-view',
    body: '<div class="dv-msg">פותח את המסמך…</div><div class="dv-host" dir="ltr"></div>',
    onOpen(el) {
      const head = el.querySelector('.modal-head'), x = head.querySelector('[data-close]'), host = el.querySelector('.dv-host'), msg = el.querySelector('.dv-msg');
      const add = (html) => { const t = document.createElement('template'); t.innerHTML = html; return head.insertBefore(t.content.firstElementChild, x); };
      const less = add('<button class="btn btn-sm btn-ghost" aria-label="הקטנה" title="הקטנה">−</button>'), more = add('<button class="btn btn-sm btn-ghost" aria-label="הגדלה" title="הגדלה">+</button>');
      add(`<button class="btn btn-sm btn-ghost dv-dl" aria-label="הורדה" title="הורדה">${icon('download')}<span>הורדה</span></button>`).onclick = download;
      const root = host.attachShadow({ mode: 'open' });
      let fit = 1, k = 1, target = null;
      const zoom = () => { if (target) target.style.zoom = fit * k; less.disabled = k <= 0.6; more.disabled = k >= 4; };
      less.onclick = () => { k = Math.max(0.5, k / 1.25); zoom(); };
      more.onclick = () => { k = Math.min(4, k * 1.25); zoom(); };
      (async () => {
        try {
          const [{ data, error }] = await Promise.all([blob ? { data: blob } : Live.sb.storage.from('files').download(path), dvLibs(ext)]);
          if (error) throw error;
          const buf = await data.arrayBuffer();
          if (!el.isConnected) return;
          if (ext === 'docx') {
            target = await dvWord(buf, root);
            const wide = Math.max(...[...target.querySelectorAll('section.docx')].map((s) => s.offsetWidth));
            fit = Math.min(1, host.clientWidth / wide);
          } else { dvExcel(buf, root); target = root.querySelector('.pan'); fit = Math.max(0.7, Math.min(1, host.clientWidth / target.firstElementChild.offsetWidth)); }
          msg.remove();
          zoom();
        } catch (e) { msg.textContent = 'המסמך לא נפתח לצפייה: ' + (e.message || e) + ' אפשר להוריד אותו בכפתור למעלה.'; }
      })();
    },
  });
}
