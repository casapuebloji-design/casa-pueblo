/* The agreement with the client, from a quote whose price was closed (page bo-quotes?id=…&view=agree, Jorge only).
   The wording lives in the office's Word template ("הסכם התקשרות מול לקוחות" in "מסמכי המשרד"), never here. This page fills
   the client's details and the payment milestones, and lets the file out only when they add up to the agreed price.
   data.agr = { client, address, tz, date, start, weeks, design, ms: [{ t, a, on }], last, moved }; amounts include VAT.
   design = the job also includes architecture and interior design; it decides the title of the agreement.
   After signing, the milestones move to the project's payments (casaMilestones), which the family sees.
   The fixed list of milestones that every agreement starts from is quote_catalog.data.ms. */

const AGREE_SERVICE = { home: 'שירותי שיפוץ הבית', design: 'שירותי אדריכלות, עיצוב פנים ושיפוץ הבית' };
const AGREE_KEEP = 5000; // stays with the client until defects are fixed: written in the template too

function agreeData(r) {
  const d = r.data;
  if (d.agr) return d.agr;
  const src = r.project_id ? officeSources().find((s) => s.key === 'p' + r.project_id) : null;
  return (d.agr = {
    client: r.client || '', address: r.address || '', tz: '', date: todayIso(), start: (src && src.start) || '', weeks: officePrefill('מספר שבועות', src),
    ms: (Quotes.cat.data.ms || []).map((t) => ({ t, a: '', on: true })), last: '',
  });
}

function agreeCheck(r) {
  const a = r.data.agr, gross = r.data.lock.gross, live = a.ms.filter((m) => m.on);
  const sum = live.reduce((n, m) => n + Math.round(qNum(m.a)), 0) + Math.round(qNum(a.last)), bad = [];
  live.forEach((m, i) => {
    if (!m.t.trim()) bad.push(`תשלום ${i + 1}: חסר תיאור`);
  });
  const empty = live.filter((m) => !(qNum(m.a) > 0)).length;
  if (empty) bad.unshift(empty === 1 ? 'אבן דרך אחת מסומנת בלי סכום' : `${empty} אבני דרך מסומנות בלי סכום`);
  if (qNum(a.last) <= AGREE_KEEP) bad.push(`מסירה: הסכום צריך להיות יותר מ־${ils(AGREE_KEEP)}, כי הסכום הזה נשאר אצל הלקוח עד תיקון הליקויים`);
  const holes = [['client', 'שם הלקוח'], ['tz', 'תעודת זהות'], ['address', 'כתובת'], ['date', 'תאריך ההסכם'], ['start', 'תאריך התחלה'], ['weeks', 'מספר שבועות']].filter(([k]) => !String(a[k] || '').trim()).map(([, t]) => t);
  return { gross, sum, left: gross - sum, bad, empty, holes, live };
}

function agreeValues(r) {
  const a = r.data.agr, c = agreeCheck(r), n = (x) => Math.round(x).toLocaleString('en-US'), last = Math.round(qNum(a.last));
  const v = {
    'סוג השירות': a.design ? AGREE_SERVICE.design : AGREE_SERVICE.home,
    'שם הלקוח': a.client.trim(), 'תעודת זהות': a.tz.trim(), 'כתובת': a.address.trim(), 'תאריך': a.date && fmtDate(a.date), 'תאריך הצעת המחיר': r.data.date && fmtDate(r.data.date),
    'תאריך התחלה': a.start && fmtDate(a.start), 'מספר שבועות': String(a.weeks || '').trim(), 'סכום התמורה': n(c.gross), 'סכום מסירה': n(last), 'סכום בסיום': n(last - AGREE_KEEP),
    'אבני דרך': c.live.map((m) => agreeRow(m.t, n(qNum(m.a)))),
  };
  Object.keys(v).forEach((k) => { if (!v[k]) delete v[k]; }); // an empty field stays a line to fill by hand
  return v;
}
function agreeRow(t, sum) {
  const [first, ...rest] = t.split('\n').map((x) => x.trim()).filter(Boolean);
  return { 'כותרת': first || '_____', 'שורות': rest, 'סכום': sum };
}

// The agreement's milestones as the project's payments. The handover is two payments, as the agreement splits it.
function agreePlan(r) {
  const pay = (name, when, amount) => ({ name, when, due: '', amount, paid: null, invoice: '' }), last = Math.round(qNum(r.data.agr.last));
  return [...agreeCheck(r).live.map((m) => { const x = agreeRow(m.t, ''); return pay(x['כותרת'].replace(/\.$/, ''), x['שורות'].join(' '), Math.round(qNum(m.a))); }),
    pay('מסירה', 'בסיום העבודות', last - AGREE_KEEP), pay('יתרה אחרי תיקון הליקויים', 'אם אין ליקויים, משולמת יחד עם המסירה', AGREE_KEEP)];
}

async function agreeMove(r) {
  const pid = r.project_id, c = agreeCheck(r), gross = c.gross, plan = agreePlan(r);
  if (!pid) return toast('קודם בוחרים פרויקט. אם עוד אין, פותחים אותו ב"פרויקט חדש".');
  if (c.left || c.bad.length) return toast(c.bad[0] || 'התשלומים לא מסתכמים למחיר המוסכם');
  // The project is opened fresh for the change, and then the one that was open before comes back.
  const prev = Store.data && Store.data.project.id;
  const openIt = async () => { await Live.flush(); await Live.open(pid); if (!Store.data || Store.data.project.id !== pid) throw new Error('הפרויקט לא נמצא'); };
  const back = async () => { if (prev && prev !== pid) await Live.open(prev); };
  let old;
  try { await openIt(); old = Store.data.casaMilestones || []; } catch (e) { toast('הפרויקט לא נפתח: ' + e.message); return; }
  const name = Store.data.project.name, used = old.some((m) => m.paid || m.invoice || m.invoiceDoc);
  await back();
  if (used) return openModal({ title: 'יש כבר תשלומים בפרויקט', body: `<p>בפרויקט "${esc(name)}" כבר יש תשלומים שסומנו כשולמו או שצורפה אליהם חשבונית, ולכן לא החלפתי כלום. אפשר לעדכן אותם ידנית במסך התשלומים של הפרויקט.</p>`, foot: '<button class="btn btn-primary" data-close>הבנתי</button>' });
  openModal({
    title: 'העברה לתשלומי הפרויקט',
    body: `<p>יירשמו <b>${plan.length} תשלומים</b> בסך <b>${ils(gross)}</b> כולל מע"מ בפרויקט "${esc(name)}".</p>
      ${old.length ? `<div class="qt-warn"><b>הם יחליפו את התשלומים שרשומים שם היום (${old.length}).</b></div>` : ''}
      <p>הלקוח יראה את התשלומים בעמוד הכספים שלו, ולכן מעבירים רק אחרי שההסכם נחתם.</p>`,
    foot: '<button class="btn btn-primary" id="qa-moveok">ההסכם נחתם, להעביר</button><button class="btn btn-ghost" data-close>ביטול</button>',
    onOpen(el) {
      const b = el.querySelector('#qa-moveok');
      b.onclick = async () => {
        b.disabled = true;
        try {
          await openIt();
          if ((Store.data.casaMilestones || []).some((m) => m.paid || m.invoice || m.invoiceDoc)) throw new Error('בינתיים סומן בפרויקט תשלום');
          Store.data.casaMilestones = plan;
          Store.data.project.contract = gross;
          Store.log(`העביר את תשלומי ההסכם מהצעת המחיר: ${plan.length} תשלומים, ${ils(gross)}`);
          Store.save();
          await Live.flush();
          if (Store.data.casaMilestones !== plan) throw new Error('השמירה לא הצליחה'); // a failed save reloads the project
          r.data.agr.moved = { at: todayIso(), pid, name };
          Quotes.mark('quote');
          await back();
          closeModal(); App.render(); toast('התשלומים עברו לפרויקט');
        } catch (e) { await back().catch(() => {}); closeModal(); App.render(); toast('ההעברה לא בוצעה: ' + e.message); }
      };
    },
  });
}

function agreeSumHtml(r) {
  const c = agreeCheck(r), ok = !c.left && !c.bad.length;
  return `<div class="qt-line t"><span>מחיר מוסכם, כולל מע"מ</span><span>${ils(c.gross)}</span></div><div class="qt-line"><span>${c.live.length + 1} תשלומים</span><span>${ils(c.sum)}</span></div>
    <div class="qa-left ${ok ? 'ok' : 'bad'}">${ok ? `${icon('check', 'xs')} התשלומים מסתכמים למחיר המוסכם. אפשר להוריד את ההסכם.` : !c.left ? 'הסכום הכולל נכון, אבל ההסכם עוד לא מוכן:' : c.left > 0 ? `חסרים ${ils(c.left)}` : `עודף של ${ils(-c.left)}`}</div>
    ${c.bad.length ? `<div class="qt-warn">${c.bad.slice(0, 6).map((t) => `<div>${esc(t)}</div>`).join('')}${c.bad.length > 6 ? `<div>ועוד ${c.bad.length - 6}</div>` : ''}${c.empty && c.empty < c.live.length ? '<p class="small">רושמים להן סכום, או מורידים אותן מההסכם:</p><button class="btn btn-sm btn-primary" id="qa-clear">הורדת כל מה שבלי סכום</button>' : ''}</div>` : ''}
    ${c.holes.length ? `<p class="small muted">יישארו כקו להשלמה ביד: ${esc(c.holes.join(', '))}.</p>` : ''}`;
}

function quoteAgreePage() {
  const r = Quotes.cur, back = `#/bo-quotes?id=${esc(r.id)}`;
  if (!r.data.lock) return { title: 'הסכם התקשרות', html: `<div class="page-head"><div><a class="link-btn small" href="${back}">חזרה להצעה</a><h1>הסכם התקשרות</h1></div></div><div class="empty">קודם סוגרים מחיר מוסכם בהצעה, ואז מכינים את ההסכם.</div>`, mount() {} };
  const a = agreeData(r), gross = r.data.lock.gross;
  const pct = (v) => (qNum(v) ? String(Math.round((qNum(v) / gross) * 1000) / 10) : '');
  const f = (label, k, attrs = '', cls = '') => `<label class="qt-f ${cls}"><span>${label}</span><input class="input" data-a="${k}" ${attrs} value="${esc(a[k] || '')}"></label>`;
  const money = (v, i) => `<div class="qt-nums"><label class="qt-f pct"><span>%</span><input class="input" inputmode="decimal" data-pct="${i}" value="${pct(v)}"></label><label class="qt-f n qa-amt"><span>סכום ₪</span><input class="input" inputmode="decimal" data-amt="${i}" value="${qNum(v) ? qNum(v).toLocaleString('en-US') : ''}"></label></div>`;
  const row = (m, i, no) => `<div class="qa-row ${m.on ? '' : 'off'}" data-i="${i}">
    <input type="checkbox" class="qt-chk" data-on="${i}" ${m.on ? 'checked' : ''} aria-label="אבן הדרך בהסכם"><div class="qa-txt"><b class="small">${m.on ? `תשלום ${no}` : 'לא בהסכם'}</b>
      <textarea class="input" rows="1" data-t="${i}" aria-label="תיאור אבן הדרך" placeholder="שורה ראשונה: אבן הדרך. שורות נוספות: מה עוד כלול">${esc(m.t)}</textarea></div>
    ${m.on ? money(m.a, i) : ''}
    <div class="qa-tools"><button class="link-btn small" data-up="${i}" ${i ? '' : 'disabled'}>למעלה</button><button class="link-btn small" data-down="${i}" ${i < a.ms.length - 1 ? '' : 'disabled'}>למטה</button><button class="link-btn small" data-del="${i}">מחיקה</button></div></div>`;
  return {
    title: 'הסכם התקשרות',
    html: `<div class="page-head"><div><a class="link-btn small" href="${back}">חזרה להצעה</a><h1>הסכם התקשרות</h1><p class="qt-status" id="qt-status" role="status">הכול נשמר</p></div></div>
      <div class="qt-grid"><div>
        <section class="card card-pad qt-meta">${f('שם הלקוח, כמו שיופיע בהסכם', 'client')}${f('תעודת זהות', 'tz')}${f('כתובת הנכס', 'address')}${f('תאריך ההסכם', 'date', 'type="date"')}${f('תחילת העבודות', 'start', 'type="date"')}${f('משך, בשבועות', 'weeks', 'inputmode="numeric"')}
          <label class="qt-sw qa-des"><input type="checkbox" id="qa-design" ${a.design ? 'checked' : ''}> העבודה כוללת גם אדריכלות ועיצוב פנים <span class="small muted">(משנה את כותרת ההסכם)</span></label></section>
        <section class="card card-pad"><h3 class="qa-h">אבני הדרך והתשלומים</h3><p class="small muted">מורידים את הסימון ממה שלא רלוונטי לפרויקט. רושמים אחוז או סכום, כולל מע"מ.</p>
          <div id="qa-ms"></div><button class="btn btn-sm btn-ghost" id="qa-add">${icon('plus')}אבן דרך חדשה</button>
          <div class="qa-row last"><div class="qa-txt"><b>מסירה (התשלום האחרון)</b><p class="small muted">מתוכו ${ils(AGREE_KEEP)} משולמים אחרי תיקון הליקויים, לפי ההסכם.</p></div><div id="qa-last"></div><div class="qa-tools"><button class="link-btn small" id="qa-rest">כל היתרה למסירה</button></div></div>
          <button class="link-btn small" id="qa-keep">שמירת אבני הדרך האלה כרשימה הקבועה להסכמים הבאים</button></section>
      </div><aside class="card card-pad qt-side"><h2>סיכום</h2><div id="qa-sum" aria-live="polite"></div><button class="btn btn-accent" id="qa-go" style="width:100%;margin-top:14px">${icon('download')}הורדת ההסכם</button><p class="small muted" id="qa-msg" role="status"></p>
        <div class="qe"><h3>אחרי החתימה</h3><label class="qt-f"><span>פרויקט בפורטל</span><select class="input" id="qa-proj"><option value="">לא משויך</option>${Live.rows.map((p) => `<option value="${esc(p.id)}" ${p.id === r.project_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <button class="btn btn-ghost" id="qa-move">העברה לתשלומי הפרויקט</button>${a.moved ? `<p class="small muted">${icon('check', 'xs')} הועבר לפרויקט "${esc(a.moved.name)}" ב־${fmtDate(a.moved.at)}</p>` : ''}</div></aside></div>`,
    mount(root) {
      const box = root.querySelector('#qa-ms'), last = root.querySelector('#qa-last');
      const grow = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
      const sums = () => { root.querySelector('#qa-sum').innerHTML = agreeSumHtml(r); };
      const draw = () => { let n = 0; box.innerHTML = a.ms.map((m, i) => row(m, i, m.on ? ++n : 0)).join(''); last.innerHTML = money(a.last, 'last'); box.querySelectorAll('textarea').forEach(grow); sums(); };
      const save = () => { Quotes.mark('quote'); sums(); };
      const put = (i, v) => { if (i === 'last') a.last = v; else a.ms[i].a = v; };
      draw();
      root.querySelector('.qt-meta').addEventListener('input', (e) => { if (e.target.dataset.a) { a[e.target.dataset.a] = e.target.value; save(); } });
      root.querySelector('#qa-design').onchange = (e) => { a.design = e.target.checked; save(); };
      root.querySelector('#qa-proj').onchange = (e) => { r.project_id = e.target.value || null; save(); };
      root.querySelector('#qa-move').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; await agreeMove(r); b.disabled = false; };
      root.addEventListener('input', (e) => {
        const x = e.target.dataset;
        if (x.t !== undefined) { a.ms[x.t].t = e.target.value; grow(e.target); save(); }
        if (x.pct !== undefined) { const v = Math.round((gross * qNum(e.target.value)) / 100); put(x.pct, v || ''); root.querySelector(`[data-amt="${x.pct}"]`).value = v ? v.toLocaleString('en-US') : ''; save(); }
        if (x.amt !== undefined) { put(x.amt, qNum(e.target.value) ? Math.round(qNum(e.target.value)) : ''); root.querySelector(`[data-pct="${x.amt}"]`).value = pct(e.target.value); save(); }
      });
      root.addEventListener('change', (e) => {
        const x = e.target.dataset;
        if (x.on !== undefined) { a.ms[x.on].on = e.target.checked; save(); draw(); }
        if (x.amt !== undefined) e.target.value = qNum(e.target.value) ? Math.round(qNum(e.target.value)).toLocaleString('en-US') : '';
      });
      box.addEventListener('click', (e) => {
        const x = (e.target.closest('button') || { dataset: {} }).dataset, swap = (i, j) => { [a.ms[i], a.ms[j]] = [a.ms[j], a.ms[i]]; save(); draw(); };
        if (x.up !== undefined) swap(+x.up, +x.up - 1);
        if (x.down !== undefined) swap(+x.down, +x.down + 1);
        if (x.del !== undefined && (!a.ms[x.del].t.trim() || confirm('למחוק את אבן הדרך מההסכם הזה?'))) { a.ms.splice(+x.del, 1); save(); draw(); }
      });
      root.querySelector('#qa-add').onclick = () => { a.ms.push({ t: '', a: '', on: true }); save(); draw(); box.querySelector('.qa-row:last-child textarea').focus(); };
      root.querySelector('#qa-sum').onclick = (e) => { if (e.target.id !== 'qa-clear') return; a.ms.forEach((m) => { if (!(qNum(m.a) > 0)) m.on = false; }); save(); draw(); };
      root.querySelector('#qa-rest').onclick = () => {
        const rest = agreeCheck(r).left + Math.round(qNum(a.last));
        if (rest <= 0) return toast('לא נשארה יתרה. התשלומים האחרים כבר מגיעים למחיר המוסכם.');
        a.last = rest; save(); draw();
      };
      root.querySelector('#qa-keep').onclick = () => {
        const list = a.ms.filter((m) => m.on && m.t.trim()).map((m) => m.t.trim());
        if (!list.length || !confirm(`לשמור ${list.length} אבני דרך כרשימה הקבועה? היא תחליף את הרשימה הקודמת. הסכמים שכבר הכנת לא ישתנו.`)) return;
        Quotes.cat.data.ms = list; Quotes.mark('cat'); toast('הרשימה הקבועה עודכנה');
      };
      const go = root.querySelector('#qa-go'), msg = root.querySelector('#qa-msg');
      go.onclick = async () => {
        const c = agreeCheck(r);
        if (c.left) return toast(c.left > 0 ? `חסרים ${ils(c.left)} כדי להגיע למחיר המוסכם` : `יש עודף של ${ils(-c.left)} מעל המחיר המוסכם`);
        if (c.bad.length) return toast(c.bad[0]);
        if (c.holes.length && !confirm(`חסר: ${c.holes.join(', ')}.\nבמקומות האלה יופיע קו להשלמה ביד. להמשיך?`)) return;
        go.disabled = true; msg.textContent = 'מכין את ההסכם…';
        try {
          if (!Office.list()) await Office.load();
          const doc = Office.current().find((x) => x.ext === 'docx' && /הסכם התקשרות/.test(x.title));
          if (!doc) throw new Error('לא מצאתי את "הסכם התקשרות מול לקוחות" ב"מסמכי המשרד".');
          const name = await officeGenerate(doc, agreeValues(r), { need: 'סוג השירות' });
          msg.textContent = `הורד: ${name}`;
        } catch (e) { msg.textContent = `ההסכם לא נוצר: ${e.message}`; }
        go.disabled = false;
      };
    },
  };
}
