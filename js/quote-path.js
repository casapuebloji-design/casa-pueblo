/* "מסלול הלקוח": from the agreed price to the start of the works, on the quote's pages (Jorge only).
   Excel → quote sent → agreed price → agreement signed → project in the portal → signed agreement uploaded → customer in Caspit → work order → letter to the insurance agent.
   Most steps are read from what already exists. Jorge writes the work order in Caspit himself; the hourly import (caspit edge
   function) brings it, and here it is found and compared with the agreed price.
   data.path = { signed: date, order: date (marked by hand), ins: { start, dur, client, address, net, text, sent: [{ at, to, start, path }] } }.
   The agent's name and email are quote_catalog.data.ins, never in this public code. Nothing is sent without Jorge's click. */

const QPath = {
  links: null,   // project id → Caspit customer
  orders: {},    // project id → its work orders in Caspit
  at: 0,
  // Returns true when something changed since the last look.
  async load() {
    if (Date.now() - this.at < 1500) return false;
    this.at = Date.now();
    const before = JSON.stringify([this.links, this.orders]);
    const [a, b] = await Promise.all([
      Live.sb.from('caspit_links').select('project_id, customer_name'),
      Live.sb.from('caspit_docs').select('project_id, number, doc_date, total, imported').eq('trx_type', 14),
    ]);
    if (a.error || b.error) return false;
    this.links = Object.fromEntries((a.data || []).map((l) => [l.project_id, l]));
    this.orders = {};
    (b.data || []).forEach((o) => (this.orders[o.project_id] = this.orders[o.project_id] || []).push(o));
    return before !== JSON.stringify([this.links, this.orders]);
  },
  // This job's work order: not older than the quote; one with the agreed sum comes before any other.
  order(r) {
    const all = (this.orders[r.project_id] || []).filter((o) => !r.data.date || String(o.doc_date) >= r.data.date).sort((a, b) => String(b.doc_date).localeCompare(String(a.doc_date)));
    return all.find((o) => Math.abs(Number(o.total) - r.data.lock.gross) <= 1) || all[0] || null;
  },
};
const pathOf = (r) => (r.data.path = r.data.path || {});
const pathAgreeFile = (r) => (r.data.files || []).find((f) => /^הסכם התקשרות/.test(f.name));

// The signed agreement in the family's documents: uploaded from here or by hand in the project. Not older than the quote.
function pathSignedDoc(r) {
  const pid = r.project_id, row = Live.rows.find((x) => x.id === pid);
  const docs = (Store.data && Store.data.project.id === pid ? Store.data.documents : row && row.data && row.data.documents) || [];
  return docs.find((x) => x.cat === 'הסכם התקשרות' && (!r.data.date || String(x.date) >= r.data.date));
}

/* Every step has: t (name), done, sub (one line), how (what to do now), end (buttons), view (the page where it is done), part (progress inside the step). */
function pathSteps(r) {
  const d = r.data, lock = d.lock, p = d.path || {}, ins = p.ins || {}, sent = (ins.sent || [])[0], file = pathAgreeFile(r);
  const proj = Live.rows.find((x) => x.id === r.project_id), link = proj && QPath.links && QPath.links[proj.id], ord = proj && lock ? QPath.order(r) : null, rem = pathRemind(r);
  const btn = (act, text, main) => `<button class="btn btn-sm ${main ? 'btn-primary' : 'btn-ghost'}" data-qp="${act}">${text}</button>`;
  const small = (act, text) => `<button class="link-btn small" data-qp="${act}">${text}</button>`;
  const go = (view, text, main) => `<a class="btn btn-sm ${main ? 'btn-primary' : 'btn-ghost'}" data-qpv="${view}" href="#/bo-quotes?id=${esc(r.id)}&view=${view}">${text}</a>`;
  const out = lock || r.status === 'sent', steps = [];

  const priced = d.chs ? qTotals(d).net > 0 : r.total > 0;
  steps.push(d.xl && d.xl.at ? { t: 'טעינת האקסל', done: true, sub: `נטען ב־${fmtDate(d.xl.at.slice(0, 10))}` } : out || priced ? { t: 'טעינת האקסל', done: true, sub: 'המחירים מולאו בפורטל' }
    : { t: 'טעינת האקסל', sub: 'ממלאים את האקסל במחשב וטוענים אותו לכאן', how: 'ממלאים את קובץ האקסל של המשרד ושומרים אותו במחשב. אחר כך לוחצים כאן על "טעינה מאקסל" ובוחרים אותו.', end: btn('xl', 'טעינה מאקסל', true) });

  steps.push(out ? { t: 'שליחת ההצעה ללקוח', done: true, sub: lock ? 'הלקוח אישר' : 'נשלחה, מחכים לתשובת הלקוח' }
    : { t: 'שליחת ההצעה ללקוח', sub: 'מורידים את המסמך ושולחים', how: 'פותחים את המסמך ללקוח, בודקים אותו, מורידים PDF או Word ושולחים ללקוח. אחרי ששלחת, לוחצים "ההצעה נשלחה".', end: steps[0].done ? go('doc', 'למסמך ללקוח', true) + btn('sent', 'ההצעה נשלחה') : '' });

  steps.push(lock ? { t: 'מחיר מוסכם', done: true, sub: `${ils(lock.gross)} כולל מע"מ, נסגר ב־${fmtDate(lock.at.slice(0, 10))}` }
    : { t: 'מחיר מוסכם', sub: 'אחרי שהלקוח אישר', how: 'כשהלקוח מאשר: ב"סגירת מחיר" רושמים הנחה, אם סיכמתם על הנחה, ולוחצים "סגירה במחיר מוסכם". אם הוא ביקש שינויים, מעדכנים את ההצעה ושולחים שוב.', end: r.status === 'sent' ? btn('deal', 'לסגירת המחיר', true) : '' });

  steps.push(p.signed ? { t: 'הסכם התקשרות', done: true, sub: `נחתם ב־${fmtDate(p.signed)}`, end: small('unsign', 'ביטול הסימון') }
    : file ? { t: 'חתימה על ההסכם', part: 1, sub: `ההסכם הוכן ב־${fmtDate(file.at.slice(0, 10))}, מחכה לחתימת הלקוח`, how: 'ההסכם מוכן. שולחים אותו ללקוח לחתימה, וכשהוא חותם לוחצים "ההסכם נחתם".', end: lock ? btn('sign', 'ההסכם נחתם', true) + go('agree', 'להסכם') : '' }
      : { t: 'הכנת ההסכם', sub: 'אחרי שיש מחיר מוסכם', how: 'ממלאים את פרטי הלקוח, את תאריך ההתחלה ואת הסכומים של אבני הדרך, ולוחצים "הורדת ההסכם".', end: lock ? go('agree', 'הכנת ההסכם', true) + btn('sign', 'ההסכם נחתם') : '' });

  const moved = d.agr && d.agr.moved && proj && d.agr.moved.pid === proj.id;
  steps.push(proj ? { t: 'פרויקט בפורטל', done: true, sub: `${esc(proj.name)}${moved ? '. התשלומים מההסכם נמצאים בפרויקט' : ''}`, end: p.signed && d.agr && !moved ? btn('move', 'העברת התשלומים לפרויקט') : '' }
    : { t: 'פתיחת פרויקט בפורטל', sub: 'נפתח אחרי שההסכם נחתם', how: 'לוחצים "פתיחת פרויקט". הפרטים, המחיר והתשלומים עוברים מההסכם. חשוב לרשום את המייל של הלקוח, כדי שתהיה לו כניסה לפורטל.', end: p.signed ? btn('project', 'פתיחת פרויקט', true) + btn('pick', 'כבר יש פרויקט') : '' });

  const doc = proj && pathSignedDoc(r);
  steps.push(doc ? { t: 'ההסכם החתום אצל הלקוח', done: true, sub: `${esc(doc.title)}, ${fmtDate(doc.date)}` }
    : { t: 'העלאת ההסכם החתום', sub: 'הלקוח יראה אותו ב"מסמכים והסכמים"', how: 'סורקים או מצלמים את ההסכם החתום ומעלים אותו כאן. הלקוח יראה אותו בפורטל, ב"מסמכים והסכמים".', end: proj && p.signed ? btn('upload', 'העלאת ההסכם החתום', true) : '' });

  steps.push(link ? { t: 'לקוח בכספית', done: true, sub: `<bdi>${esc(link.customer_name || '')}</bdi>` }
    : { t: 'שיוך הלקוח בכספית', sub: 'לפני שמפיקים את הזמנת העבודה', how: 'אם הלקוח חדש, פותחים אותו קודם בכספית. אחר כך לוחצים "שיוך לקוח" ובוחרים אותו. עושים את זה לפני הזמנת העבודה, כדי שהיא תגיע לבד ללקוח.', end: proj ? btn('caspit', 'שיוך לקוח', true) : '' });

  const sums = lock ? `<span class="qp-sums">לפני מע"מ <b>${ils(lock.net)}</b> · מע"מ <b>${ils(lock.vat)}</b> · כולל מע"מ <b>${ils(lock.gross)}</b></span>` : '';
  if (ord) {
    const gap = Number(ord.total) - lock.gross, off = Math.abs(gap) > 1;
    steps.push({ t: 'הזמנת עבודה', done: true, sub: `הזמנה ${esc(caspitNo(ord.number))} מ־${fmtDate(ord.doc_date)}, ${ils(Number(ord.total))}${off ? '' : '. הסכום תואם למחיר המוסכם'}`,
      warn: off ? `הסכום בהזמנה ${gap > 0 ? 'גבוה' : 'נמוך'} ב־${ils(Math.abs(gap))} מהמחיר המוסכם (${ils(lock.gross)}). כדאי לבדוק בכספית.` : !ord.imported ? 'ההזמנה הופקה לפני השיוך, ולכן לא עלתה לפרויקט. אפשר להעלות אותה שם ידנית, ב"מסמכים והסכמים".' : '' });
  } else if (p.order) steps.push({ t: 'הזמנת עבודה', done: true, sub: `סומנה ידנית ב־${fmtDate(p.order)}`, end: small('unorder', 'ביטול הסימון') });
  else steps.push({ t: 'הזמנת עבודה בכספית', sub: 'מפיקים בכספית, והפורטל קולט אותה לבד תוך שעה', how: `מפיקים בכספית הזמנת עבודה בסכום הזה. הפורטל קולט אותה לבד תוך שעה ושולח אותה ללקוח.${sums}`, end: lock ? (link ? btn('sync', 'בדיקה עכשיו') : '') + small('order', 'סימון ידני') : '' });

  steps.push(sent ? { t: 'מכתב לסוכנת הביטוח', done: true, sub: `נשלח ב־${fmtDate(sent.at.slice(0, 10))}. תחילת הביטוח: ${fmtDate(sent.start)}`, end: go('ins', 'פתיחה') }
    : { t: 'מכתב לסוכנת הביטוח', wait: !ins.start, part: ins.start ? 1 : 0,
      sub: (ins.start ? `תחילת העבודות בפועל: ${fmtDate(ins.start)}. המכתב עוד לא נשלח` : 'מחכה לתאריך תחילת העבודות בפועל') + (rem && !rem.now ? (rem.at ? `. תזכורת תופיע ב־${fmtDate(rem.at)}` : '. אין תאריך בהסכם, ולכן אין תזכורת') : ''),
      how: ins.start ? `תחילת העבודות בפועל: ${fmtDate(ins.start)}. בודקים את המכתב ולוחצים "שליחה".` : `כשתדע את התאריך הוודאי של תחילת העבודות, פותחים את המכתב, רושמים אותו ושולחים.${rem && !rem.now ? (rem.at ? ` תזכורת תופיע ב־${fmtDate(rem.at)}.` : ' אין תאריך בהסכם, ולכן אין תזכורת.') : ''}`,
      warn: rem && rem.now ? esc(pathRemindText(r, rem)) : '', end: lock ? go('ins', 'הכנת המכתב', true) + (rem ? small('due', rem.now ? 'דחיית התזכורת' : rem.at ? 'שינוי התזכורת' : 'קביעת תזכורת') : '') : '' });
  const next = steps.find((s) => !s.done);
  if (next) next.next = true;
  return steps;
}
const pathNext = (r) => { const s = pathSteps(r).find((x) => x.next); return !s ? 'כל השלבים הושלמו' : s.wait ? 'הכול מוכן, מחכה לתאריך תחילת העבודות' : `השלב הבא: ${s.t}`; };

/* The reminder about the insurance letter: two weeks before the works start, until the letter is sent.
   The start is the actual one if known, else the agreement's (used only for this). data.path.due = a day Jorge chose instead. */
const INS_REMIND_DAYS = 14;
function pathRemind(r) {
  const p = r.data.path || {}, ins = p.ins || {}, start = ins.start || (r.data.agr || {}).start || '';
  if (!r.data.lock || r.status !== 'approved' || !p.signed || (ins.sent || []).length) return null;
  let at = p.due || '';
  if (!at && start) { const t = new Date(start + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - INS_REMIND_DAYS); at = t.toISOString().slice(0, 10); }
  return { at, start, real: !!ins.start, now: !!at && at <= todayIso() };
}
const pathRemindText = (r, m) => `המכתב לביטוח של ${r.client || 'הלקוח'} עוד לא נשלח. ${m.start ? `תחילת העבודות ${m.real ? 'בפועל' : 'לפי ההסכם'}: ${fmtDate(m.start)}.` : 'תאריך תחילת העבודות עוד לא נרשם.'}`;
// On "כל הפרויקטים", the first page Jorge sees.
async function pathRemindHome(box) {
  const { data, error } = await Live.sb.from('quotes').select('id, client, status, lock:data->lock, path:data->path, agrStart:data->agr->>start').eq('status', 'approved');
  if (error || !box.isConnected) return;
  box.innerHTML = (data || []).map((q) => ({ ...q, data: { lock: q.lock, path: q.path, agr: { start: q.agrStart } } })).map((r) => [r, pathRemind(r)]).filter(([, m]) => m && m.now)
    .map(([r, m]) => `<div class="qt-warn qp-rem"><span>${esc(pathRemindText(r, m))}</span><a class="btn btn-sm btn-ghost" href="#/bo-quotes?id=${esc(r.id)}">למסלול הלקוח</a></div>`).join('');
}


/* The guide (Jorge, 1.1.2027): on every page of the quote, what to do now. When a step is completed, a short window names the next one,
   until Jorge turns the windows off. What was last seen is kept in this browser. */
const PATH_OFF = 'casa-path-quiet';
const pathQuiet = () => { try { return localStorage.getItem(PATH_OFF) === '1'; } catch (e) { return false; } };
const pathGuideText = (s, i, n) => `<b>${s.wait ? 'הכול מוכן, מחכה לתאריך תחילת העבודות' : `השלב הבא: ${s.t}`}</b><span class="small qp-of">שלב ${i + 1} מתוך ${n}</span>`;
// view: the page it is shown on ('' = the quote itself). There, no button leads to the page already open.
function pathGuideHtml(r, view = '') {
  if (r.status === 'rejected') return '';
  const steps = pathSteps(r), i = steps.findIndex((s) => s.next), s = steps[i];
  const body = s ? `<div class="qp-gt">${pathGuideText(s, i, steps.length)}<p>${s.how}</p>${s.warn ? `<div class="qt-warn">${s.warn}</div>` : ''}</div><div class="qp-end">${s.end || ''}</div>` : '<div class="qp-gt"><b>כל השלבים הושלמו</b></div>';
  return `<div class="qp-wrap" data-view="${view}"><section class="card card-pad qp-guide ${s ? '' : 'all'}" aria-label="השלב הבא">${body}</section>${view ? '' : `<details class="card card-pad qp" ${r.data.lock ? 'open' : ''}><summary><h3>מסלול הלקוח</h3></summary><ol>${steps.map((x, k) => `<li class="${x.done ? 'done' : x.next ? 'next' : ''}"><span class="qp-no" aria-hidden="true">${x.done ? icon('check', 'xs') : k + 1}</span>
    <div class="qp-t"><b>${x.t}</b>${x.done ? '<span class="sr-only"> (בוצע)</span>' : ''}<div class="small">${x.sub}</div>${x.warn && !x.next ? `<div class="qt-warn">${x.warn}</div>` : ''}</div><div class="qp-end">${x.next ? '' : (x.end || '').replace(/btn-primary/g, 'btn-ghost')}</div></li>`).join('')}</ol>
    ${pathQuiet() ? '<button class="link-btn small" data-qp="loud">להציג שוב חלון בסוף כל שלב</button>' : ''}</details>`}</div>`;
}
const pathHtml = (r) => pathGuideHtml(r);

function pathPopup(r, box) {
  if (modalStack.length || !box.isConnected || (r.project_id && !QPath.links)) return; // the Caspit steps are not known yet
  const steps = pathSteps(r), i = steps.findIndex((s) => s.next), s = steps[i], rank = s ? i * 10 + (s.part || 0) : steps.length * 10, key = 'casa-path-' + r.id;
  let last = null;
  try { last = localStorage.getItem(key); localStorage.setItem(key, rank); } catch (e) { return; }
  const first = last === null && rank === 0; // a new quote starts from step 1
  if ((!first && (last === null || rank <= Number(last))) || pathQuiet()) return;
  const was = first ? null : steps[Math.min(steps.length - 1, Math.floor(Number(last) / 10))], here = box.dataset.view;
  openModal({
    title: s ? (s.wait ? 'הכול מוכן' : `השלב הבא: ${s.t}`) : 'כל השלבים הושלמו',
    body: `${was && was.done ? `<p class="qp-was">${icon('check', 'xs')} הושלם: ${was.t}</p>` : ''}${s ? `<p class="small muted">שלב ${i + 1} מתוך ${steps.length}</p><p>${s.how}</p>` : '<p>המסלול של הלקוח הושלם.</p>'}
      <button class="link-btn small" id="qp-quiet">לא להציג חלון בסוף כל שלב</button>`,
    foot: `<button class="btn btn-primary" data-close>הבנתי</button>${here ? '<button class="btn btn-ghost" id="qp-home">למסלול הלקוח</button>' : ''}`,
    onOpen(el) {
      el.querySelector('#qp-quiet').onclick = () => { try { localStorage.setItem(PATH_OFF, '1'); } catch (e) { /* ignore */ } closeModal(); App.render(); };
      const h = el.querySelector('#qp-home');
      if (h) h.onclick = () => { closeModal(); App.go('bo-quotes', { id: r.id }); };
    },
  });
}

// The signed agreement goes straight into the family's documents. The project that was open before comes back.
function pathUpload(r) {
  const pid = r.project_id;
  openModal({
    title: 'העלאת ההסכם החתום',
    body: `<label class="field"><span>קובץ (סריקה או צילום)</span><input class="input" type="file" id="qp-file" accept=".pdf,.docx,image/*"></label><p class="small">הלקוח יראה אותו בפורטל, ב"מסמכים והסכמים", ויקבל על כך התראה בפעמון.</p><p class="small" id="qp-err" role="alert"></p>`,
    foot: `<button class="btn btn-primary" id="qp-ok">${icon('upload')}העלאה</button><button class="btn btn-ghost" data-close>ביטול</button>`,
    onOpen(el) {
      const ok = el.querySelector('#qp-ok'), err = el.querySelector('#qp-err');
      ok.onclick = async () => {
        const f = el.querySelector('#qp-file').files[0];
        if (!f) { err.textContent = 'צריך לבחור קובץ.'; return; }
        ok.disabled = true; err.textContent = 'מעלה…';
        const prev = Store.data && Store.data.project.id;
        let said = '', path = '';
        try {
          await Live.flush(); await Live.open(pid);
          if (!Store.data || Store.data.project.id !== pid) throw new Error('הפרויקט לא נמצא');
          path = await storeFile(f);
          const id = 'd' + Date.now(), title = 'הסכם התקשרות חתום';
          Store.data.documents.unshift({ id, cat: 'הסכם התקשרות', title, date: todayIso(), type: (f.name.split('.').pop() || 'PDF').toUpperCase().slice(0, 4), size: (f.size / 1048576).toFixed(1) + 'MB', path });
          Store.notify('ההסכם החתום נמצא ב"מסמכים והסכמים"', 'documents');
          Store.log(`העלה מסמך: ${title}`);
          Store.save();
          await Live.flush();
          if (!Store.data.documents.some((x) => x.id === id)) throw new Error('השמירה לא הצליחה'); // a failed save reloads the project
        } catch (e) { said = e.message || 'תקלה'; }
        if (prev && prev !== pid) await Live.open(prev).catch(() => {}); else await Live.loadRows().catch(() => {});
        if (said) { ok.disabled = false; err.textContent = `ההסכם לא הועלה: ${said}. אפשר לנסות שוב.`; return; }
        closeModal(); App.render(); toast('ההסכם החתום נמצא אצל הלקוח');
      };
    },
  });
}

function pathAskDate(title, text, done) {
  openModal({
    title, body: `<p>${text}</p><label class="field"><span>תאריך</span><input class="input" type="date" id="qp-date" value="${todayIso()}"></label>`,
    foot: '<button class="btn btn-primary" id="qp-ok">שמירה</button><button class="btn btn-ghost" data-close>ביטול</button>',
    onOpen(el) { el.querySelector('#qp-ok').onclick = () => { const v = el.querySelector('#qp-date').value; if (!v) return; closeModal(); done(v); }; },
  });
}

function pathMount(root) {
  const r = Quotes.cur, box = root.querySelector('.qp-wrap');
  if (!box) return;
  const p = pathOf(r), save = () => { Quotes.mark('quote'); App.render(); };
  QPath.load().catch(() => false).then((changed) => { if (changed && box.isConnected && !modalStack.length && !box.dataset.view) App.render(); else pathPopup(r, box); });
  const toQuote = () => App.go('bo-quotes', { id: r.id });
  const acts = {
    sign: () => pathAskDate('ההסכם נחתם', 'באיזה תאריך ההסכם נחתם?', (v) => { p.signed = v; save(); }),
    unsign: () => { if (confirm('לבטל את הסימון שההסכם נחתם?')) { delete p.signed; save(); } },
    project: () => App.go('bo-new', { quote: r.id }),
    pick: () => openModal({
      title: 'בחירת פרויקט קיים', body: `<label class="field"><span>הפרויקט של ${esc(r.client || 'הלקוח')}</span><select class="input" id="qp-proj"><option value="">בחירה…</option>${Live.rows.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>`,
      foot: '<button class="btn btn-primary" id="qp-ok">שמירה</button><button class="btn btn-ghost" data-close>ביטול</button>',
      onOpen(el) { el.querySelector('#qp-ok').onclick = () => { const v = el.querySelector('#qp-proj').value; if (!v) return; r.project_id = v; closeModal(); save(); }; },
    }),
    move: () => agreeMove(r),
    caspit: () => { QPath.at = 0; openCaspitPicker(r.project_id); },
    order: () => pathAskDate('סימון ידני', 'מסמנים ידנית רק אם ההזמנה הופקה ולא נקלטה לבד. באיזה תאריך היא הופקה?', (v) => { p.order = v; save(); }),
    unorder: () => { delete p.order; save(); },
    xl: () => { const f = root.querySelector('#qx-file'); if (f) f.click(); else toQuote(); },
    sent: () => { r.status = 'sent'; save(); },
    deal: () => { const k = root.querySelector('#qt-deal'); if (!k) return toQuote(); k.scrollIntoView({ behavior: 'smooth', block: 'center' }); k.querySelector('#qe-lock').focus({ preventScroll: true }); },
    upload: () => pathUpload(r),
    loud: () => { try { localStorage.removeItem(PATH_OFF); } catch (e) { /* ignore */ } App.render(); },
    due: () => pathAskDate('תזכורת למכתב הביטוח', 'באיזה תאריך להזכיר? התזכורת תופיע בפורטל עד שהמכתב יישלח.', (v) => { p.due = v; save(); }),
    async sync(b) {
      b.disabled = true; b.textContent = 'בודק…';
      try { await Caspit.call('sync'); QPath.at = 0; await QPath.load(); toast(QPath.order(r) ? 'הזמנת העבודה נמצאה' : 'עוד אין הזמנת עבודה חדשה בכספית ללקוח הזה'); } catch (e) { toast('הבדיקה לא הצליחה: ' + e.message); }
      App.render();
    },
  };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-qp]'); if (b) acts[b.dataset.qp](b); });
}

/* ---------- a project opened from the quote ---------- */
// What the "new project" form starts with. Same shape as an item of "על הפרק".
function pathLead(r) {
  const a = r.data.agr || {}, client = (a.client || r.client || '').trim(), start = a.start || '', weeks = qNum(a.weeks);
  let end = '';
  if (start && weeks) { const t = new Date(start + 'T12:00:00'); t.setDate(t.getDate() + Math.round(weeks * 7)); end = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; }
  return { quote: r.id, client, city: a.address || r.address || '', amount: r.data.lock ? r.data.lock.gross : '', start, end };
}
// After the project was created: join it to the quote, and bring the payments of a signed agreement.
async function pathJoin(r, pid) {
  r.project_id = pid;
  Quotes.mark('quote');
  const c = r.data.agr && r.data.lock ? agreeCheck(r) : null;
  if (!(r.data.path && r.data.path.signed) || !c || c.left || c.bad.length) return 'התשלומים עוד לא הועברו: אבני הדרך בהסכם לא מסתכמות למחיר המוסכם.';
  const plan = agreePlan(r);
  Store.data.casaMilestones = plan;
  Store.data.project.contract = c.gross;
  Store.log(`העביר את תשלומי ההסכם מהצעת המחיר: ${plan.length} תשלומים, ${ils(c.gross)}`);
  Store.save();
  await Live.flush();
  if (Store.data.casaMilestones !== plan) return 'הפרויקט נפתח, אבל התשלומים לא נשמרו. אפשר להעביר אותם מהמסלול.';
  r.data.agr.moved = { at: todayIso(), pid, name: Store.data.project.name };
  Quotes.mark('quote');
  return '';
}

/* ---------- the letter to the insurance agent (view=ins) ---------- */
function insData(r) {
  const p = pathOf(r), a = r.data.agr || {};
  const weeks = qNum(a.weeks);
  p.ins = p.ins || { start: '', dur: weeks ? `${weeks} שבועות` : '', client: a.client || r.client || '', address: a.address || r.address || '' };
  return p.ins;
}
const insNet = (r) => Math.round(r.data.lock.net).toLocaleString('en-US');
const insAgent = () => (Quotes.cat && Quotes.cat.data.ins) || { name: '', email: '' };
const insSubject = (r) => `${(r.data.path.ins.sent || []).length ? 'עדכון: ' : ''}הוספת עבודות שיפוצים לפוליסת הביטוח - ${r.data.path.ins.client.trim()}`;
function insText(r) {
  const x = r.data.path.ins, again = (x.sent || []).length;
  return `שלום ${insAgent().name || ''},`.replace(' ,', ',') + `\n\n${again ? 'זהו עדכון למכתב הקודם ששלחתי. ' : ''}ברצוני להוסיף לפוליסת ביטוח קבלנים את עבודות השיפוצים הבאות:\n\nשם הלקוח: ${x.client.trim()}\nכתובת: ${x.address.trim()}\nתחילת העבודות: ${x.start ? fmtDate(x.start) : '____'}\nמשך העבודות: כ־${x.dur.trim() || '____'}\nשווי מוערך: כ־${insNet(r)} ש"ח, בתוספת מע"מ\n\nהמכתב מצורף. אשמח לקבל אישור שהעבודות נוספו לפוליסה.\n\nבברכה,\nחורחה עברין`;
}
const insMissing = (r) => { const x = r.data.path.ins; return [['start', 'תאריך תחילת העבודות בפועל'], ['dur', 'משך העבודות'], ['client', 'שם הלקוח'], ['address', 'כתובת']].filter(([k]) => !String(x[k] || '').trim()).map(([, t]) => t); };

async function insLetter(r) {
  const x = r.data.path.ins;
  if (!Office.list()) await Office.load();
  const doc = Office.current().find((o) => o.ext === 'docx' && /מכתב.*ביטוח/.test(o.title));
  if (!doc) throw new Error('לא מצאתי את "מכתב לחברת הביטוח" ב"מסמכי המשרד".');
  const { blob } = await officeGenerate(doc, { 'תאריך': fmtDate(todayIso()), 'תאריך התחלה': fmtDate(x.start), 'משך': x.dur.trim(), 'שם הלקוח': x.client.trim(), 'כתובת': x.address.trim(), 'שווי השיפוץ': insNet(r) }, { need: 'תאריך התחלה', blob: true });
  return { blob, name: `מכתב לביטוח - ${x.client.trim() || 'לקוח'}.docx`.replace(/[\\/:*?"<>|]+/g, '-') };
}
async function insSend(r, test) {
  const x = r.data.path.ins, text = x.text || insText(r), subject = insSubject(r), { blob, name } = await insLetter(r);
  const path = `quotes/internal/${r.id}/${test ? 'test-' : ''}${Date.now()}.docx`, files = Live.sb.storage.from('files');
  const up = await files.upload(path, blob, { contentType: blob.type });
  if (up.error) throw up.error;
  const { data, error } = await Live.sb.functions.invoke('ins-mail', { body: { action: 'send', quote_id: r.id, path, file_name: name, subject, text, test: !!test } });
  let msg = error ? error.message : data && data.error;
  if (error) { try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* not JSON */ } }
  if (test || msg) files.remove([path]);
  if (msg) throw new Error(msg);
  if (test) return data.to;
  const at = new Date().toISOString();
  (x.sent = x.sent || []).unshift({ at, to: data.to, start: x.start, path });
  delete x.text;
  (r.data.files = r.data.files || []).unshift({ name, path, at });
  Quotes.mark('quote');
  await Quotes.flush('quote');
  return data.to;
}

function quoteInsPage() {
  const r = Quotes.cur, back = `#/bo-quotes?id=${esc(r.id)}`, head = `<div class="page-head"><div><a class="link-btn small" href="${back}">חזרה להצעה</a><h1>מכתב לסוכנת הביטוח</h1><p class="qt-status" id="qt-status" role="status">הכול נשמר</p></div></div>`;
  if (!r.data.lock) return { title: 'מכתב לביטוח', html: `${head}<div class="empty">קודם סוגרים מחיר מוסכם בהצעה.</div>`, mount() {} };
  const x = insData(r), ag = insAgent(), a = r.data.agr || {}, sent = x.sent || [];
  const f = (label, k, attrs = '', hint = '') => `<label class="qt-f"><span>${label}</span><input class="input" data-in="${k}" ${attrs} value="${esc(x[k] || '')}">${hint ? `<small class="muted">${hint}</small>` : ''}</label>`;
  return {
    title: 'מכתב לביטוח',
    html: `${head}
      ${pathGuideHtml(r, 'ins')}${sent.length ? `<div class="card card-pad qe-ban"><div><b>נשלח ב־${fmtDate(sent[0].at.slice(0, 10))}</b><div class="small">אל <bdi>${esc(sent[0].to)}</bdi>. תחילת העבודות במכתב: ${fmtDate(sent[0].start)}. אם התאריך השתנה, מתקנים אותו כאן ושולחים עדכון.</div></div></div>` : ''}
      <div class="qt-grid"><div>
        <section class="card card-pad qt-meta">${f('תחילת העבודות בפועל (תחילת הביטוח)', 'start', 'type="date"', a.start ? `בהסכם נרשם ${fmtDate(a.start)}` : '')}${f('משך העבודות', 'dur', 'placeholder="למשל: 4 חודשים"')}${f('שם הלקוח', 'client')}${f('כתובת הנכס', 'address')}
          <div class="qt-f"><span>שווי העבודות, לפני מע"מ</span><b>${ils(r.data.lock.net)}</b><small class="muted">המחיר המוסכם. במכתב נכתב "בתוספת מע"מ"</small></div></section>
        <section class="card card-pad"><h3 class="qa-h">נוסח המייל</h3><p class="small muted">מתמלא לבד מהפרטים שלמעלה. אפשר לשנות כאן לפני השליחה.</p><textarea class="input" id="in-text" rows="17" aria-label="נוסח המייל">${esc(x.text || insText(r))}</textarea>
          <button class="link-btn small" id="in-reset" ${x.text ? '' : 'hidden'}>חזרה לנוסח הרגיל</button></section>
      </div><aside class="card card-pad qt-side"><h2>שליחה</h2>
        <label class="qt-f"><span>שם הסוכנת</span><input class="input" id="in-name" value="${esc(ag.name)}"></label><label class="qt-f" style="margin-top:10px"><span>המייל שלה</span><input class="input" id="in-mail" type="email" dir="ltr" value="${esc(ag.email)}"></label>
        <div id="in-miss"></div>
        <div style="display:grid;gap:8px;margin-top:14px"><button class="btn btn-ghost" id="in-view">${icon('eye')}צפייה במכתב המצורף</button><button class="btn btn-ghost" id="in-test">שליחת ניסיון אליי</button><button class="btn btn-accent" id="in-go">${icon('send')}${sent.length ? 'שליחת עדכון' : 'שליחה'}</button></div>
        <p class="small muted" id="in-msg" role="status">המכתב מצורף כקובץ Word. תקבל עותק של המייל, והתשובה שלה תגיע אליך.</p></aside></div>`,
    mount(root) {
      const $ = (s) => root.querySelector(s), text = $('#in-text'), msg = $('#in-msg'), btns = ['#in-view', '#in-test', '#in-go'].map($);
      pathMount(root);
      const miss = () => { const m = insMissing(r); $('#in-miss').innerHTML = m.length ? `<div class="qt-warn">חסר: ${esc(m.join(', '))}.</div>` : ''; };
      miss();
      root.querySelectorAll('[data-in]').forEach((i) => (i.oninput = () => {
        x[i.dataset.in] = i.value;
        if (i.dataset.in === 'start') delete r.data.path.due; // a new start date sets the reminder anew
        if (x.text) { delete x.text; $('#in-reset').hidden = true; toast('הפרטים השתנו, ולכן הנוסח נכתב מחדש'); }
        text.value = insText(r); Quotes.mark('quote'); miss();
      }));
      text.oninput = () => { x.text = text.value; $('#in-reset').hidden = false; Quotes.mark('quote'); };
      $('#in-reset').onclick = () => { delete x.text; text.value = insText(r); $('#in-reset').hidden = true; Quotes.mark('quote'); };
      const agent = () => { Quotes.cat.data.ins = { name: $('#in-name').value.trim(), email: $('#in-mail').value.trim() }; if (!x.text) text.value = insText(r); Quotes.mark('cat'); };
      $('#in-name').onchange = agent; $('#in-mail').onchange = agent;
      const run = async (wait, job) => {
        const m = insMissing(r);
        if (m.length) return toast('חסר: ' + m.join(', '));
        btns.forEach((b) => (b.disabled = true)); msg.textContent = wait;
        try { await job(); } catch (e) { msg.textContent = `לא הצליח: ${e.message}`; }
        btns.forEach((b) => (b.disabled = false));
      };
      $('#in-view').onclick = () => run('מכין את המכתב…', async () => { const l = await insLetter(r); msg.textContent = ''; openDocView({ name: l.name, blob: l.blob, download: () => qfDownload(l.blob, l.name) }); });
      $('#in-test').onclick = () => run('שולח ניסיון אליך…', async () => { const to = await insSend(r, true); msg.textContent = `הניסיון נשלח אל ${to}. הוא לא נשלח לסוכנת.`; });
      $('#in-go').onclick = () => run('', async () => {
        await Quotes.flush('cat');
        const to = insAgent();
        if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(to.email)) { msg.textContent = 'כתובת המייל של הסוכנת חסרה או לא תקינה.'; return; }
        openModal({
          title: sent.length ? 'שליחת עדכון לסוכנת הביטוח' : 'שליחה לסוכנת הביטוח',
          body: `<div class="qt-line"><span>אל</span><span>${esc(to.name)} <bdi>${esc(to.email)}</bdi></span></div><div class="qt-line"><span>לקוח</span><span>${esc(x.client)}</span></div><div class="qt-line t"><span>תחילת העבודות והביטוח</span><span>${fmtDate(x.start)}</span></div><div class="qt-line"><span>שווי לפני מע"מ</span><span>${ils(r.data.lock.net)}</span></div>
            ${x.start < todayIso() ? '<div class="qt-warn"><b>התאריך הזה כבר עבר.</b> כדאי לוודא שהוא נכון.</div>' : ''}<p class="small" id="in-err" role="alert"></p>`,
          foot: '<button class="btn btn-primary" id="in-ok">לשלוח עכשיו</button><button class="btn btn-ghost" data-close>ביטול</button>',
          onOpen(el) {
            const ok = el.querySelector('#in-ok');
            ok.onclick = async () => {
              ok.disabled = true; ok.textContent = 'שולח…';
              try { const who = await insSend(r, false); closeModal(); App.render(); toast(`המכתב נשלח אל ${who}`); } catch (e) { ok.disabled = false; ok.textContent = 'לשלוח עכשיו'; el.querySelector('#in-err').textContent = e.message; }
            };
          },
        });
      });
    },
  };
}
