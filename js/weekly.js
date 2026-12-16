/* Weekly summary: what we did this week and what comes next.
   The team edits a draft during the week. On Friday at 13:00 Jorge gets an email to approve or fix it,
   and at 17:00 the approved summary is published and the family is notified (supabase/functions/weekly). */

const WEEKLY_STATUS = { draft: ['yellow', 'טיוטה'], approved: ['blue', 'אושר, יישלח ב־17:00'], sent: ['green', 'נשלח ללקוחות'] };

function isoDate(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// The Friday this week's summary belongs to (today when it is Friday; after Friday it is next week's).
function summaryFriday(today = TODAY) {
  const d = parseDate(today);
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7));
  return isoDate(d);
}

function weeklyList(d) { return d.weeklySummaries || (d.weeklySummaries = []); }
function weeklyFor(d, friday) { return weeklyList(d).find((w) => w.week === friday); }
// A project between stages (waiting for permits) gets no summaries: d.weeklyPause = { since, by }.
// When work resumes, d.weeklyFrom is that day, so the next summary does not look back.
function weeklyPaused(d) { return !!(d && d.weeklyPause); }
// The week runs Saturday to Friday; after a pause it starts no earlier than the day the summaries came back.
function weekStart(d, end) {
  const start = new Date(+end - 6 * 864e5);
  return d.weeklyFrom && parseDate(d.weeklyFrom) > start ? parseDate(d.weeklyFrom) : start;
}
function latestSentSummary(d) { return weeklyList(d).filter((w) => w.status === 'sent').sort((a, b) => b.week.localeCompare(a.week))[0]; }

// "אינסטלציה 22/11/26 - 27/11/26" → "אינסטלציה"; "עבודות חשמל 01" → "עבודות חשמל".
function cleanUpdateTitle(t) {
  return String(t || '').replace(/\d{1,2}\/\d{1,2}\/\d{2,4}\s*[-–]\s*\d{1,2}\/\d{1,2}\/\d{2,4}/g, ' ').replace(/\s+0?\d{1,2}\s*$/, '').replace(/\s+/g, ' ').trim();
}

// What the photo journal shows for the week (Saturday to Friday): a new update with its description and first photos,
// and every addition made that week to any update, with its own text and photos.
function weekActivity(d, friday) {
  const end = parseDate(friday);
  const start = weekStart(d, end);
  const inWeek = (s) => s && parseDate(s) >= start && parseDate(s) <= end;
  const items = [];
  (d.updates || []).forEach((u) => {
    const later = new Set((u.log || []).flatMap((e) => e.photos || []));
    const name = cleanUpdateTitle(u.title);
    if (inWeek(u.date)) items.push({ date: u.date, name, text: u.desc || '', photos: u.photos.filter((p) => !later.has(p)) });
    (u.log || []).forEach((e) => { if (inWeek(e.date)) items.push({ date: e.date, name, text: e.text || '', photos: e.photos || [] }); });
  });
  return items.sort((a, b) => a.date.localeCompare(b.date));
}
function weekPhotos(d, friday) { return [...new Set(weekActivity(d, friday).flatMap((x) => x.photos))]; }

// Work that started and also finished this week is one point: only the finish ("סיימנו לרצף…"),
// never "התחלנו לרצף… סיימנו לרצף…". Jorge writes both in the journal as they happen.
const WK_START = /^(התחלנו|התחילו|החלנו|החלו|התחיל|התחילה)\s+/;
const WK_END = /^(סיימנו|סיימו|השלמנו|הסתיים|הסתיימה|הסתיימו|הושלם|הושלמה|הושלמו)\s+/;
function wkWords(s) {
  const stop = new Set(['את', 'של', 'עם', 'גם', 'כל', 'על', 'אל', 'עד', 'וגם']);
  return new Set(s.replace(/[.,:;!?"'()״׳]/g, ' ').split(/\s+/).map((w) => w.replace(/^[בלהו](?=[֐-׿]{3,})/, '')).filter((w) => w.length >= 3 && !stop.has(w)));
}
function wkSameWork(a, b) {
  const x = wkWords(a), y = wkWords(b);
  if (!x.size || !y.size) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.min(x.size, y.size) >= 0.6;
}
function dropStartedAndFinished(texts) {
  const parts = texts.flatMap((t) => t.split(/(?<=\.)\s+/)).map((s) => s.trim()).filter(Boolean);
  return parts.filter((p) => {
    if (!WK_START.test(p)) return true;
    const what = p.replace(WK_START, '');
    return !parts.some((q) => WK_END.test(q) && wkSameWork(what, q.replace(WK_END, '')));
  });
}

// A first draft from what happened in the project this week. The team edits it before approval.
// The photo journal's texts come first: one point per topic, with everything written about it that week.
function weeklyDraft(d, friday) {
  const end = parseDate(friday);
  const start = weekStart(d, end);
  const inWeek = (s) => s && parseDate(s) >= start && parseDate(s) <= end;
  const soon = (s) => s && parseDate(s) > end && parseDate(s) <= new Date(+end + 14 * 864e5);
  const topics = new Map();
  weekActivity(d, friday).forEach((x) => {
    const t = topics.get(x.name) || [];
    const text = x.text.trim().replace(/\s*[-–]?\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s*$/, '');
    if (text && !t.includes(text)) t.push(text);
    topics.set(x.name, t);
  });
  const done = [
    ...[...topics].map(([name, all]) => { const texts = dropStartedAndFinished(all); return texts.length ? `${name}: ${texts.map((x) => x.replace(/\.$/, '')).join('. ')}.` : name; }),
    ...d.timeline.filter((s) => inWeek(s.ae)).map((s) => `הסתיים שלב ${s.name}`),
    ...d.plans.filter((p) => inWeek(p.versions[0].date)).map((p) => `הועלתה ${p.title} (גרסה ${p.versions[0].v})`),
    ...d.changes.filter((c) => c.status === 'approved' && inWeek(c.date)).map((c) => `אושר שינוי #${c.no}: ${c.title}`),
  ];
  const next = [
    ...d.timeline.filter((s) => ['start', 'active', 'delay'].includes(s.status)).map((s) => `ממשיכים ב${s.name}${s.note ? ` (${s.note.split('.')[0]})` : ''}`),
    ...d.timeline.filter((s) => s.next && s.status === 'future').map((s) => `בהמשך: ${s.name}`),
    ...d.tasks.filter((t) => !t.done && t.type === 'approval').map((t) => `מחכה לאישור שלכם: ${t.title.replace(/^אישור /, '')}`),
    ...(d.casaMilestones || []).filter((m) => !m.paid && soon(m.due)).map((m) => `תשלום "${m.name}" ב־${fmtDateShort(m.due)}`),
    ...(d.designMilestones || []).filter((m) => !m.paid && soon(m.due)).map((m) => `תשלום תכנון ופיקוח "${m.name}" ב־${fmtDateShort(m.due)}`),
  ];
  return { done: [...new Set(done)].slice(0, 12), next: [...new Set(next)].slice(0, 8), photos: weekPhotos(d, friday) };
}

// The summary's photo gallery: a strip of thumbnails that opens the lightbox.
function weeklyGallery(w, attr = 'data-wkph', max = 8) {
  const list = (w && w.photos) || [];
  if (!list.length) return '';
  const more = list.length - max;
  return `<div class="wk-gallery">${list.slice(0, max).map((src, i) => `<button class="lux" ${attr}="${i}" aria-label="${isVideo(src) ? 'צפייה בסרטון' : 'הגדלת תמונה'}">${thumbHtml(src)}${i === max - 1 && more > 0 ? `<span class="wk-more">+${more}</span>` : ''}</button>`).join('')}</div>`;
}
function bindWeeklyGallery(root, w, attr = 'data-wkph') {
  root.querySelectorAll(`[${attr}]`).forEach((b) => (b.onclick = () => openLightbox(w.photos.map((src) => ({ src, title: 'הסיכום השבועי', sub: fmtDate(w.week) })), Number(b.getAttribute(attr)))));
}

// WhatsApp: the summary itself stays in the portal (with its gallery). Each family member gets a short
// message with the main points and a link, sent from Jorge's own WhatsApp with one tap per person.
const PORTAL_URL = 'https://casapuebloji-design.github.io/casa-pueblo/app.html';
function weeklyWaText(w, name = '') {
  const first = String(name).trim().split(/\s+/)[0];
  const short = (x) => (x.length > 110 ? x.slice(0, 108).replace(/\s+\S*$/, '') + '…' : x);
  const pts = (w.done || []).slice(0, 3).map((x) => '• ' + short(x)).join('\n');
  const n = (w.photos || []).length;
  return [
    `שלום${first ? ' ' + first : ''},`,
    `הסיכום השבועי של הפרויקט מחכה לכם בפורטל${n ? `, עם ${n} תמונות מהשבוע` : ''}.`,
    pts,
    `לצפייה: ${PORTAL_URL}`,
    `${(TEAM.pm && TEAM.pm.name) || 'חורחה'}, קאסה פואבלו`,
  ].filter(Boolean).join('\n\n');
}
function weeklyWhatsApp(w) {
  const members = (Store.data.members || []).filter((m) => m.name || m.phone);
  const withPhone = members.filter((m) => String(m.phone || '').replace(/\D/g, '').length >= 9);
  openModal({
    title: 'שליחת הסיכום בוואטסאפ',
    body: `<p class="ink-2" style="margin-top:0">כל כפתור פותח את הוואטסאפ שלך עם הודעה מוכנה לאותו אדם. נשאר רק ללחוץ "שלח".</p>
      <ul class="rows wa-list">${members.map((m) => {
        const ok = withPhone.includes(m);
        return `<li class="row"><div class="main-col"><div class="title">${esc(m.name || '')}</div><div class="sub">${esc(m.role || '')}${ok ? ` · <span dir="ltr">${esc(m.phone)}</span>` : ' · אין מספר טלפון'}</div></div>
          <div class="end">${ok ? `<a class="btn btn-sm btn-primary" data-wa href="${esc(waLink(m.phone, weeklyWaText(w, m.name)))}" target="_blank" rel="noopener">${icon('whatsapp')}שליחה</a>` : ''}</div></li>`;
      }).join('') || '<li class="empty">אין בפרויקט בני משפחה עם מספר טלפון. מוסיפים ב"עריכת פרטי פרויקט".</li>'}</ul>
      <p class="small" style="margin:14px 0 6px"><b>או לקבוצת וואטסאפ של המשפחה / למספר אחר:</b></p>
      <a class="btn btn-ghost" data-wa href="https://wa.me/?text=${encodeURIComponent(weeklyWaText(w))}" target="_blank" rel="noopener">${icon('whatsapp')}בחירת איש קשר או קבוצה</a>
      <details class="more-fields" style="margin-top:14px"><summary>איך ההודעה נראית</summary><pre class="wa-preview">${esc(weeklyWaText(w, (withPhone[0] || {}).name || ''))}</pre></details>`,
    foot: `<button class="btn btn-ghost" data-close>סגירה</button>`,
    onOpen(el) {
      el.querySelectorAll('[data-wa]').forEach((a) => a.addEventListener('click', () => { a.classList.add('sent'); a.innerHTML = `${icon('check')}נפתח בוואטסאפ`; }));
    },
  });
}

function bulletList(items) {
  return items.length ? `<ul class="wk-list">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="small muted">—</p>';
}

// Marks a summary as sent: the family sees it on the home page and gets a notification.
function publishWeekly(d, w) {
  w.status = 'sent';
  w.sentAt = new Date().toISOString();
  d.project.weekly = { updated: TODAY, text: w.done[0] || d.project.weekly.text };
  Store.notify('הסיכום השבועי עלה: מה עשינו השבוע ומה הלאה', 'home');
  Store.log(`פרסם את הסיכום השבועי של ${fmtDateShort(w.week)}`);
}

/* ---------- Back Office ---------- */
Pages['bo-weekly'] = () => {
  const d = Store.data;
  if (d.empty) return Pages['bo-project']();
  const friday = summaryFriday();
  const w = weeklyFor(d, friday);
  const past = weeklyList(d).filter((x) => x !== w).sort((a, b) => b.week.localeCompare(a.week));
  const others = (d.portfolio || []).filter((p) => p.id !== d.project.id);
  const othersHtml = others.length ? `<div class="section-title" style="margin-top:22px"><h2>פרויקטים אחרים</h2></div>
        <div class="chips">${others.map((p) => `<button class="chip" data-wp="${p.id}">${esc(p.name)}</button>`).join('')}</div>` : '';
  const bindOthers = (root) => root.querySelectorAll('[data-wp]').forEach((b) => (b.onclick = () => {
    if (!Store.live) return toast('בהדגמה, רק "בית אברהמי" מלא בנתונים');
    Live.flush().then(() => Live.open(b.dataset.wp)).then(() => App.render());
  }));
  if (weeklyPaused(d)) return {
    title: 'סיכום שבועי',
    html: `
      <div class="page-head"><div><a class="link-btn small" href="#/bo-project">← ${esc(d.project.name)}</a><h1 style="margin-top:4px">סיכום שבועי</h1></div>${pill('gray', 'מושהה')}</div>
      <article class="card card-pad" style="max-width:900px">
        <h3 style="margin-top:0">הסיכומים השבועיים של הפרויקט מושהים</h3>
        <p class="ink-2">מ־${fmtDate(d.weeklyPause.since)}${d.weeklyPause.by ? `, לפי ${esc(d.weeklyPause.by)}` : ''}. ביום שישי לא תיכתב טיוטה ולא יישלח סיכום ללקוחות.</p>
        <p class="ink-2">כשחוזרים לעבודה בשטח לוחצים "חידוש הסיכומים". הסיכום הראשון יכלול רק עבודות מיום החידוש והלאה, לא את מה שהיה לפני ההשהיה.</p>
        <div class="row-actions"><button class="btn btn-primary" id="wk-resume">${icon('check')}חידוש הסיכומים מהיום</button></div>
      </article>
      ${othersHtml}`,
    mount(root) {
      root.querySelector('#wk-resume').onclick = () => {
        delete d.weeklyPause;
        d.weeklyFrom = TODAY;
        Store.log('חידש את הסיכומים השבועיים');
        Store.save();
        toast('הסיכומים חודשו. הסיכום הבא יכלול רק עבודות מהיום.');
        App.render();
      };
      bindOthers(root);
    },
  };
  return {
    title: 'סיכום שבועי',
    html: `
      <div class="page-head"><div><a class="link-btn small" href="#/bo-project">← ${esc(d.project.name)}</a><h1 style="margin-top:4px">סיכום שבועי · ${fmtDate(friday)}</h1>
        <p>ביום שישי ב־13:00 נשלח לחורחה מייל לאישור. ב־17:00 הסיכום שאושר עולה לאפליקציה, והמשפחה מקבלת התראה. סיכום שלא אושר לא נשלח.</p></div>
        ${w ? pill(...WEEKLY_STATUS[w.status]) : pill('gray', 'עוד לא נכתב')}</div>
      <article class="card card-pad" style="max-width:900px">
        <div class="form-grid two">
          <label class="field"><span>מה עשינו השבוע (שורה לכל נקודה)</span><textarea class="input" id="wk-done" rows="8">${esc((w ? w.done : []).join('\n'))}</textarea></label>
          <label class="field"><span>מה מתוכנן לשבוע הבא (שורה לכל נקודה)</span><textarea class="input" id="wk-next" rows="8">${esc((w ? w.next : []).join('\n'))}</textarea></label>
        </div>
        <div class="field" style="margin-top:6px"><span>תמונות לסיכום <span class="small muted" id="wk-ph-n"></span></span>
          <div class="wk-pick" id="wk-pick"></div>
          <p class="form-hint" style="margin:6px 0 0">התמונות והסרטונים שהועלו השבוע. לחיצה על תמונה מוציאה אותה מהסיכום, ולחיצה נוספת מחזירה.</p></div>
        <div class="row-actions" style="flex-wrap:wrap">
          <button class="btn btn-ghost" id="wk-auto">${icon('edit')}מילוי אוטומטי ממה שקרה השבוע</button>
          <span class="spacer"></span>
          <button class="btn btn-ghost" id="wk-save">${isJorge() ? 'שמירת טיוטה' : 'שמירה (חורחה מאשר ושולח)'}</button>
          ${isJorge() ? `<button class="btn btn-primary" id="wk-approve">${icon('check')}אישור לשליחה ב־17:00</button>
          <button class="btn btn-accent" id="wk-now">${icon('send')}שליחה עכשיו</button>` : ''}
        </div>
        ${w && w.status === 'sent' ? `<div class="wa-cta"><span>הסיכום נשלח לפורטל. רוצים שהמשפחה תדע?</span><button class="btn btn-primary" id="wk-wa">${icon('whatsapp')}שליחה בוואטסאפ</button></div>` : ''}
        ${w && w.approvedBy ? `<p class="small muted" style="margin-bottom:0">אושר ע״י ${esc(w.approvedBy)}${w.approvedAt ? ` · ${fmtWhen(w.approvedAt.slice(0, 16).replace('T', ' '))}` : ''}</p>` : ''}
        ${isJorge() ? `<p class="small muted" style="margin:14px 0 0">הפרויקט בין שלבים, למשל בהמתנה להיתר? <button class="link-btn small" id="wk-pause">השהיית הסיכומים השבועיים</button></p>` : ''}
      </article>
      ${othersHtml}
      ${past.length ? `<div class="section-title" style="margin-top:22px"><h2>סיכומים קודמים</h2></div>
        <div class="grid md-2">${past.map((x) => `<article class="card card-pad"><div class="card-head"><h3>${fmtDate(x.week)}</h3>${pill(...WEEKLY_STATUS[x.status])}</div>
          <div class="small ink-2"><b>מה עשינו</b></div>${bulletList(x.done)}<div class="small ink-2"><b>מה הלאה</b></div>${bulletList(x.next)}${x.photos && x.photos.length ? `<p class="small muted" style="margin:8px 0 0">${x.photos.length} תמונות</p>` : ''}</article>`).join('')}</div>` : ''}`,
    mount(root) {
      const lines = (id) => root.querySelector(id).value.split('\n').map((s) => s.replace(/^[\s•\-*]+/, '').trim()).filter(Boolean);
      // Photo picker: this week's photos plus any already chosen; all chosen until the summary is first saved.
      const pool = [...new Set([...(w && w.photos ? w.photos : []), ...weekPhotos(d, friday)])];
      let chosen = new Set(w && w.photos ? w.photos : pool);
      const pick = root.querySelector('#wk-pick');
      const drawPick = () => {
        pick.innerHTML = pool.length ? pool.map((src, i) => `<button type="button" class="wk-pk ${chosen.has(src) ? 'on' : ''}" data-pk="${i}" aria-pressed="${chosen.has(src)}">${thumbHtml(src)}<span class="wk-pk-mark">${icon('check')}</span></button>`).join('')
          : '<p class="small muted" style="margin:0">השבוע עוד לא הועלו תמונות ביומן הפרויקט.</p>';
        root.querySelector('#wk-ph-n').textContent = pool.length ? `(${chosen.size} מתוך ${pool.length})` : '';
        pick.querySelectorAll('[data-pk]').forEach((b) => (b.onclick = () => { const src = pool[b.dataset.pk]; if (chosen.has(src)) chosen.delete(src); else chosen.add(src); drawPick(); }));
      };
      drawPick();
      const upsert = (status) => {
        let cur = weeklyFor(d, friday);
        if (!cur) { cur = { id: 'w' + Date.now(), week: friday, done: [], next: [], status: 'draft' }; weeklyList(d).unshift(cur); }
        cur.done = lines('#wk-done');
        cur.next = lines('#wk-next');
        cur.photos = pool.filter((src) => chosen.has(src));
        cur.editedBy = currentUserName();
        if (status === 'approved' || status === 'now') { cur.status = 'approved'; cur.approvedBy = currentUserName(); cur.approvedAt = new Date().toISOString(); }
        else if (cur.status !== 'sent') cur.status = 'draft';
        return cur;
      };
      root.querySelector('#wk-auto').onclick = () => {
        const g = weeklyDraft(d, friday);
        if (!g.done.length && !g.next.length) return toast('לא מצאנו השבוע עדכונים, תכניות או שלבים. כותבים ידנית.');
        root.querySelector('#wk-done').value = g.done.join('\n');
        root.querySelector('#wk-next').value = g.next.join('\n');
        chosen = new Set(pool);
        drawPick();
        toast('הטיוטה מולאה. כדאי לעבור, לנסח ולמחוק מה שלא צריך.');
      };
      root.querySelector('#wk-save').onclick = () => { upsert('draft'); Store.log('עדכן את טיוטת הסיכום השבועי'); Store.save(); toast('הטיוטה נשמרה'); App.render(); };
      const ap = root.querySelector('#wk-approve');
      if (ap) ap.onclick = () => {
        const cur = upsert('approved');
        if (!cur.done.length) return toast('צריך לפחות נקודה אחת ב"מה עשינו"');
        Store.log('אישר את הסיכום השבועי');
        Store.save();
        toast('אושר. הסיכום יעלה ללקוחות ביום שישי ב־17:00');
        App.render();
      };
      const now = root.querySelector('#wk-now');
      if (now) now.onclick = async () => {
        const cur = upsert('now');
        if (!cur.done.length) return toast('צריך לפחות נקודה אחת ב"מה עשינו"');
        if (!confirm('לשלוח את הסיכום ללקוחות עכשיו?')) return;
        if (Store.live) {
          Store.save();
          await Live.flush();
          // The email path (an edge function) is not deployed yet; the summary still goes up in the portal below.
          try { await Live.publishWeekly(d.project.id); await Live.open(d.project.id); App.render(); toast('הסיכום עלה לפורטל'); weeklyWhatsApp(weeklyFor(Store.data, friday)); return; }
          catch (e) { /* publish in the portal without email */ }
        }
        publishWeekly(d, cur);
        Store.save();
        App.render();
        toast('הסיכום עלה לפורטל. עכשיו אפשר לשלוח למשפחה בוואטסאפ.');
        weeklyWhatsApp(cur);
      };
      const wa = root.querySelector('#wk-wa');
      if (wa) wa.onclick = () => weeklyWhatsApp(weeklyFor(d, friday));
      const pz = root.querySelector('#wk-pause');
      if (pz) pz.onclick = () => openModal({
        title: 'השהיית הסיכומים השבועיים',
        body: `<p style="margin-top:0">עד שתחדש אותם, ביום שישי לא תיכתב טיוטה ל${esc(d.project.name)} ולא יישלח סיכום ללקוחות.</p>
          ${w && w.status !== 'sent' ? `<p class="ink-2">הטיוטה של ${fmtDate(friday)} תימחק.</p>` : ''}`,
        foot: `<button class="btn btn-primary" id="wp-yes">השהיה</button><button class="btn btn-ghost" data-close>ביטול</button>`,
        onOpen(el) {
          el.querySelector('#wp-yes').onclick = () => {
            d.weeklyPause = { since: TODAY, by: currentUserName() };
            delete d.weeklyFrom;
            d.weeklySummaries = weeklyList(d).filter((x) => x.status === 'sent');
            Store.log('השהה את הסיכומים השבועיים');
            Store.save();
            closeModal();
            toast('הסיכומים השבועיים הושהו');
            App.render();
          };
        },
      });
      bindOthers(root);
    },
  };
};

/* ---------- Client: earlier summaries ---------- */
function openWeeklyHistory() {
  const list = weeklyList(Store.data).filter((w) => w.status === 'sent').sort((a, b) => b.week.localeCompare(a.week));
  openModal({
    title: 'הסיכומים השבועיים',
    wide: true,
    body: list.length ? list.map((w, j) => `<section style="margin-bottom:18px"><h3 style="margin:0 0 6px">שבוע שהסתיים ב־${fmtDate(w.week)}</h3>
      <div class="grid md-2"><div><div class="small ink-2"><b>מה עשינו</b></div>${bulletList(w.done)}</div><div><div class="small ink-2"><b>מה הלאה</b></div>${bulletList(w.next)}</div></div>
      ${weeklyGallery(w, 'data-wh' + j, 12)}</section>`).join('<hr class="sep">')
      : '<div class="empty">עוד לא נשלחו סיכומים</div>',
    onOpen(el) { list.forEach((w, j) => bindWeeklyGallery(el, w, 'data-wh' + j)); },
  });
}
