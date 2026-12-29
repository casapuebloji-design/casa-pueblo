/* Client-facing pages. Each page returns { title, html, mount(root) }. */

const Pages = {};

/* ---------- shared actions ---------- */

function openTasksCount() { return Store.data.tasks.filter((t) => !t.done).length; }
function unreadCount() { return Store.data.notifications.filter((n) => !n.read).length; }

function completeTaskFor(ref) {
  Store.data.tasks.forEach((t) => { if (t.ref && t.ref.id === ref) t.done = true; });
}

function approvePlanFlow(planId) {
  const d = Store.data;
  const plan = d.plans.find((p) => p.id === planId);
  const v = plan.versions[0];
  openModal({
    title: `אישור ${plan.title}`,
    body: `
      <p class="ink-2" style="margin-top:0">את/ה מאשר/ת את <b>גרסה V${v.v}</b> מתאריך ${fmtDate(v.date)}. לאחר האישור התכנית תועבר לביצוע, והאישור יישמר ביומן הפעילות.</p>
      ${v.note ? `<div class="tl-note">מה השתנה בגרסה: ${esc(v.note)}</div>` : ''}
      <label class="field" style="margin-top:14px"><span>הערה (לא חובה)</span>
        <textarea class="input" id="ap-note" placeholder="למשל: מאשרים, בתנאי שהשקע ליד המיטה יוזז 20 ס״מ"></textarea></label>`,
    foot: `<button class="btn btn-primary" id="ap-yes">${icon('check')}מאשר/ת את V${v.v}</button>
           <button class="btn btn-ghost" id="ap-fix">מבקש/ת תיקונים</button>`,
    onOpen(el) {
      el.querySelector('#ap-yes').onclick = () => {
        plan.status = 'approved';
        completeTaskFor(plan.id);
        const note = el.querySelector('#ap-note').value.trim();
        Store.log(`אישר את ${plan.title} V${v.v}${note ? ` (הערה: ${note})` : ''}`);
        Store.save();
        closeModal();
        toast(`תכנית ${plan.cat} V${v.v} אושרה`);
        App.render();
      };
      el.querySelector('#ap-fix').onclick = () => {
        const note = el.querySelector('#ap-note').value.trim();
        if (!note) { el.querySelector('#ap-note').focus(); el.querySelector('#ap-note').placeholder = 'כתבו מה צריך לתקן, כדי שדנה תוכל לטפל'; return; }
        plan.status = 'rejected';
        completeTaskFor(plan.id);
        Store.log(`ביקש תיקונים ב-${plan.title} V${v.v}: ${note}`);
        Store.save();
        closeModal();
        toast('הבקשה נשלחה לצוות התכנון');
        App.render();
      };
    },
  });
}

function approveChangeFlow(changeId) {
  const c = Store.data.changes.find((x) => x.id === changeId);
  openModal({
    title: `שינוי #${c.no}: ${c.title}`,
    body: `
      <dl class="kv">
        <dt>תוספת לחוזה</dt><dd class="num">${ils(c.amount)} כולל מע"מ</dd>
        <dt>תאריך בקשה</dt><dd>${fmtDate(c.date)}</dd>
        <dt>השפעה על לו״ז</dt><dd>ללא שינוי במועד המסירה</dd>
      </dl>
      <p class="ink-2">אחרי האישור, השינוי יתווסף כתוספת להסכם, ייכנס לסה״כ הפרויקט בעמוד הכספים ויועבר לביצוע.</p>`,
    foot: `<button class="btn btn-primary" id="ch-yes">${icon('check')}מאשר/ת את השינוי</button><button class="btn btn-ghost" data-close>לא עכשיו</button>`,
    onOpen(el) {
      el.querySelector('#ch-yes').onclick = () => {
        c.status = 'approved';
        completeTaskFor(c.id);
        // Additions are tracked on their own (finance page), not folded into the contract payments.
        // The demo's budget keeps a Casa Pueblo expense row, which grows with each approved addition.
        const contract = (Store.data.expenses || []).find((e) => e.casa);
        if (contract) contract.total += c.amount;
        Store.log(`אישר את שינוי #${c.no} – ${c.title} (${ils(c.amount)} כולל מע"מ)`);
        Store.notify(`התוספת שאישרת (${c.title}) הועברה לביצוע`, 'documents');
        Store.save();
        closeModal();
        toast('השינוי אושר והועבר לביצוע');
        App.render();
      };
    },
  });
}

function openTaskRef(t) {
  if (t.ref.page === 'plans') return t.ref.id === 'pl14' ? openPlan(t.ref.id) : approvePlanFlow(t.ref.id);
  if (t.ref.page === 'change') return approveChangeFlow(t.ref.id);
  if (t.ref.page === 'materials') return openMaterial(t.ref.id);
  taskDoneFlow(t);
}

// A request written freely by the team (or a task for the family): the family approves it, or marks it done.
function taskDoneFlow(t) {
  const appr = t.type === 'approval';
  openModal({
    title: t.title,
    body: `${t.sub ? `<p class="ink-2" style="margin-top:0">${esc(t.sub)}</p>` : ''}
      <label class="field" style="margin-top:14px"><span>הערה לצוות (לא חובה)</span><textarea class="input" id="td-note"></textarea></label>`,
    foot: `<button class="btn btn-primary" id="td-yes">${icon('check')}${appr ? 'מאשר/ת' : 'סימון כבוצע'}</button><button class="btn btn-ghost" data-close>סגירה</button>`,
    onOpen(el) {
      el.querySelector('#td-yes').onclick = () => {
        const note = el.querySelector('#td-note').value.trim();
        t.done = true;
        t.doneAt = TODAY;
        Store.log(`${appr ? 'אישר' : 'סימן כבוצע'}: ${t.title}${note ? ` (הערה: ${note})` : ''}`);
        Store.save();
        closeModal();
        toast(appr ? 'האישור נשמר' : 'סומן כבוצע');
        App.render();
      };
    },
  });
}

// Full-screen photo viewer with previous / next across a set of photos.
function openLightbox(items, start = 0) {
  let i = start;
  const el = document.createElement('div');
  el.className = 'lightbox';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  const draw = () => {
    const it = items[i];
    const dl = mediaDownloadUrl(it);
    el.innerHTML = `
      <div class="lb-top"><span class="t">${esc(it.title || '')}</span><span class="n">${i + 1} / ${items.length}</span>
        ${dl ? `<a class="btn btn-sm btn-accent" href="${esc(dl)}" download>${icon('download')}הורדה</a>` : ''}
        <button class="icon-btn" data-x aria-label="סגירה">${icon('close')}</button></div>
      <div class="lb-stage">
        ${isVideo(it.src) ? `<video src="${esc(media(it.src))}" controls playsinline autoplay></video>` : `<img src="${esc(media(it.src))}" alt="${esc(it.title || '')}">`}
        ${items.length > 1 ? `<button class="nav prev" data-step="-1" aria-label="הקודמת">${icon('back')}</button><button class="nav next" data-step="1" aria-label="הבאה">${icon('chevron')}</button>` : ''}
      </div>`;
  };
  const step = (n) => { i = (i + n + items.length) % items.length; draw(); };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') step(1);
    if (e.key === 'ArrowRight') step(-1);
  };
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  el.addEventListener('click', (e) => {
    const s = e.target.closest('[data-step]');
    if (s) return step(Number(s.dataset.step));
    if (e.target.closest('[data-x]') || e.target.classList.contains('lb-stage')) close();
  });
  let x0 = null;
  // A swipe on a video is the player's seek bar, not "next photo".
  el.addEventListener('touchstart', (e) => { x0 = e.target.closest('video') ? null : e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); x0 = null; });
  document.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  draw();
  document.body.appendChild(el);
}
// All project photos, newest update first, for browsing from the home page.
function projectAlbum() {
  return Store.data.updates.flatMap((u) => u.photos.map((src) => ({ src, title: u.title, sub: fmtDate(u.date) })));
}
function openPhoto(src, caption) { openLightbox([{ src, title: caption || '' }]); }

/* ---------- ראשי ---------- */
function aboutSection() {
  return `
  <section class="about" aria-labelledby="about-h">
    <div class="about-head">
      <div><span class="eyebrow">על קאסה פואבלו</span><h2 id="about-h">${esc(ABOUT.tagline)}</h2></div>
      <p>${esc(ABOUT.intro)}</p>
    </div>
    <div class="about-grid">
      ${ABOUT.tiles.map(aboutTile).join('')}
    </div>
    <div class="about-foot"><span>Casa Pueblo · רח׳ זרחין 7, רעננה</span><a href="https://www.casa-pueblo.co.il" target="_blank" rel="noopener">casa-pueblo.co.il</a></div>
  </section>`;
}
function aboutTile(t) {
  return `<div class="about-tile">
    ${t.big ? `<div class="big">${esc(t.big)}</div>` : `<div class="ic">${icon(t.icon)}</div>`}
    <h3>${esc(t.title)}</h3><p>${esc(t.text)}</p>
  </div>`;
}

Pages.home = () => {
  const d = Store.data;
  const p = d.project;
  const fm = financeModel(d);
  const cm = casaModel(d);
  const tasks = d.tasks.filter((t) => !t.done);
  const daysLeft = daysBetween(TODAY, p.handover);
  const latest = d.updates[0];
  const pm = TEAM[p.pm];
  const actives = d.timeline.filter((s) => ['start', 'active', 'delay'].includes(s.status));
  const nextStages = d.timeline.filter((s) => s.next && s.status === 'future');
  const gallery = d.updates.filter((u) => u.stage !== 'לפני').flatMap((u) => u.photos.map((src) => ({ src, title: u.title, sub: fmtDate(u.date) }))).slice(0, 5);
  const wk = latestSentSummary(d);
  const sinceUpdate = daysBetween(wk ? wk.week : p.weekly.updated, TODAY);
  return {
    title: 'ראשי',
    html: `
      <section class="lux-hero">
        <div class="bg" style="background-image:url('${esc(media(p.image))}')" role="img" aria-label="${esc(p.name)}"></div>
        <div class="inner">
          <span class="eyebrow">${esc(p.name)} · ${esc(p.address.split(',').pop().trim())}</span>
          <h1>שלום משפחת ${esc(p.family)}</h1>
          <div class="lede">ברוכים הבאים לבית שלכם ב-CASA PUEBLO. כל הבית, כל הפרויקט, במקום אחד.</div>
          <div class="stage-band">
            <span class="stage-now" aria-hidden="true"><b>${actives.length || '—'}</b><small>${actives.length === 1 ? 'שלב' : 'שלבים'}</small></span>
            <div>
              <div class="lbl">${actives.length > 1 ? 'בביצוע עכשיו' : 'שלב נוכחי'}</div>
              <div class="val" ${actives.length > 2 ? 'style="font-size:19px;line-height:1.35"' : ''}>${actives.length ? esc(actives.map((s) => s.name).join(' · ')) : esc(p.stage)}</div>
              <div class="stage-steps" aria-hidden="true">${stagesInOrder(d.timeline).map((s) => `<i class="${stageStatus(s)}" title="${esc(s.name)}"></i>`).join('')}</div>
              ${d.timeline.length ? (() => { const o = stagesInOrder(d.timeline); return `<div class="stage-names"><span>${esc(o[0].name)}</span><span>${esc(o[o.length - 1].name)}</span></div>`; })() : ''}
            </div>
          </div>
        </div>
      </section>

      <article class="weekly lift" aria-labelledby="weekly-h">
        <div class="copy">
          <div class="head">
            <span class="eyebrow">העדכון השבועי</span>
            <span class="date">${icon('clock')}עודכן ${fmtDateLong(wk ? wk.week : p.weekly.updated)}${sinceUpdate <= 7 ? ' · חדש' : ''}</span>
          </div>
          <h2 id="weekly-h">כרגע בפרויקט</h2>
          ${wk ? `<div class="wk-cols">
            <div><div class="wk-h">מה עשינו השבוע</div>${bulletList(wk.done)}</div>
            <div><div class="wk-h">מה הלאה</div>${bulletList(wk.next)}</div>
          </div>
          ${weeklyGallery(wk)}
          <button class="link-btn small" id="wk-history" style="align-self:flex-start;margin-top:10px">לסיכומים הקודמים</button>` : `<blockquote>${esc(p.weekly.text)}</blockquote>`}
          <div class="highlights">
            ${actives.map((s) => `<span>בביצוע: <b>${esc(s.name)}</b></span>`).join('')}
            ${nextStages.length ? `<span>הבא בתור: <b>${esc(nextStages.map((s) => s.name).join(', '))}</b></span>` : ''}
          </div>
          <div class="sign">
            <span class="avatar navy lg">${initials(pm.name)}</span>
            <div><b>${esc(pm.name)}</b><span>${esc(pm.role)}</span></div>
            <span class="sig">${esc(pm.name.split(' ')[0])}</span>
          </div>
        </div>
        ${latest && latest.photos.length ? `<button class="lux photo" data-lbhome="0" aria-label="תמונת השבוע">
          ${thumbHtml(latest.photos[0])}
          <span class="tag">מהשטח השבוע · ${projectAlbum().length} תמונות</span>
          <span class="cap"><b>${esc(latest.title)}</b>${fmtDate(latest.date)}</span>
        </button>` : ''}
      </article>

      <div class="stat-strip" style="margin-top:34px">
        <div><div class="k">תאריך התחלה</div><div class="v">${fmtDate(p.start)}</div></div>
        <div><div class="k">מסירה משוערת</div><div class="v">${fmtDate(p.handover)}</div></div>
        <div><div class="k">עד המסירה</div><div class="v">${daysLeft} <span style="font-size:.55em">ימים</span></div></div>
        <div><div class="k">מנהל הפרויקט</div><div class="v" style="font-size:22px;margin-top:8px">${esc(pm.name)}</div><div class="s">${pm.phone ? `<a href="tel:${esc(pm.phone)}" class="ltr">${esc(pm.phone)}</a>` : ''}</div></div>
      </div>

      <div class="grid wide-left" style="margin-top:34px">
        <article class="card card-pad">
          <div class="card-head"><h3>ממתין לכם</h3>${tasks.length ? pill('red', `${tasks.length} פתוחות`) : pill('green', 'הכול מטופל')}</div>
          ${tasks.length ? `<ul class="action-list">
            ${tasks.slice(0, 4).map((t) => `
              <li>
                <span class="ico ${t.level}">${icon(t.type === 'approval' ? 'check' : t.type === 'choice' ? 'materials' : 'info')}</span>
                <div class="txt"><b>${esc(t.title)}</b><span>${esc(t.sub)}</span></div>
                <button class="btn btn-sm ${t.level === 'red' ? 'btn-primary' : 'btn-ghost'}" data-task="${t.id}">${t.type === 'approval' ? 'לאישור' : 'לצפייה'}</button>
              </li>`).join('')}
          </ul>${tasks.length > 4 ? `<a class="link-btn small" href="#/tasks">לכל המשימות (${tasks.length})</a>` : ''}` : '<div class="empty">אין משימות פתוחות</div>'}
        </article>
        <div class="stack">
          <a class="next-pay" href="#/finance" style="text-decoration:none">
            <span class="k">התשלום הבא לקאסה פואבלו</span>
            <span class="v num">${cm.next ? ils(cm.next.amount) : '—'}</span>
            <span class="d">${cm.next ? esc([cm.next.name, payWhen(cm.next)].filter(Boolean).join(' · ')) : cm.ms.length ? 'כל התשלומים הוסדרו' : 'התשלומים יופיעו לפי ההסכם'}</span>
          </a>
          ${fm.budget > 0 ? `<article class="card card-pad">
            <div class="card-head"><h3>תקציב הבית</h3><a class="link-btn small" href="#/finance?tab=budget">לפירוט</a></div>
            <div class="split small ink-2" style="margin-bottom:10px"><span>ניצול תקציב</span><b class="num" style="color:var(--ink)">${pct(fm.util)}</b></div>
            ${budgetMeter(fm)}
          </article>` : (() => { const f = forecastModel(d); return `<article class="card card-pad">
            <div class="card-head"><h3>עלות הפרויקט כולו</h3><a class="link-btn small" href="#/finance?tab=forecast">לפירוט</a></div>
            <div class="split small ink-2" style="margin-bottom:6px"><span>תחזית</span><b class="num" style="color:var(--ink)">${ils(f.grand)}</b></div>
            <div class="split small ink-2" style="margin-bottom:10px"><span>שולם עד עכשיו</span><b class="num" style="color:var(--ink)">${ils(f.paidAll)} · ${shareOf(f.paidAll, f.grand)}</b></div>
            <div class="progress dark terra"><i style="width:${(f.grand ? Math.min(f.paidAll / f.grand * 100, 100) : 0).toFixed(1)}%"></i></div>
          </article>`; })()}
        </div>
      </div>

      <section style="margin-top:64px">
        <div class="section-title"><div><span class="eyebrow">מהשטח</span><h2 style="margin-top:8px">התמונות האחרונות</h2></div><a class="link-btn" href="#/photos">ליומן הפרויקט</a></div>
        <div class="mosaic">${gallery.map((g, i) => `<button class="lux" data-lbg="${i}" aria-label="${esc(g.title)}">${thumbHtml(g.src)}<span class="cap"><b>${esc(g.title)}</b>${esc(g.sub)}</span></button>`).join('')}</div>
      </section>

      ${aboutSection()}`,
    mount(root) {
      root.querySelectorAll('[data-task]').forEach((b) => (b.onclick = () => openTaskRef(Store.data.tasks.find((t) => t.id === b.dataset.task))));
      root.querySelectorAll('[data-lbg]').forEach((b) => (b.onclick = () => openLightbox(gallery, Number(b.dataset.lbg))));
      const wk = root.querySelector('[data-lbhome]');
      if (wk) wk.onclick = () => openLightbox(projectAlbum(), 0);
      const sent = latestSentSummary(Store.data);
      if (sent) bindWeeklyGallery(root, sent);
      const wh = root.querySelector('#wk-history');
      if (wh) wh.onclick = openWeeklyHistory;
    },
  };
};

/* ---------- הפרויקט שלי ---------- */
Pages.project = () => {
  const d = Store.data;
  const p = d.project;
  const team = Object.values(TEAM).filter((t) => t.name);
  return {
    title: 'הפרויקט שלי',
    html: `
      <div class="page-head"><div><h1>הפרויקט שלי</h1><p>${esc(p.name)} · ${esc(p.address)}</p></div></div>
      <div class="grid wide-left">
        <div class="stack">
          <article class="card card-pad">
            <h3 style="margin-bottom:10px">פרטי הפרויקט</h3>
            <dl class="kv">
              <dt>משפחה</dt><dd>${esc(p.family)}</dd>
              <dt>כתובת</dt><dd>${esc(p.address)}</dd>
              <dt>היקף</dt><dd>${esc(p.area)}</dd>
              <dt>בביצוע עכשיו</dt><dd>${esc(p.stage)}</dd>
              <dt>תאריך התחלה</dt><dd>${fmtDate(p.start)}</dd>
              <dt>מסירה משוערת</dt><dd>${fmtDate(p.handover)}</dd>
            </dl>
            <p class="ink-2" style="margin-bottom:0">${esc(p.scope)}</p>
          </article>
          <article class="card card-pad">
            <div class="card-head"><h3>שלבי העבודה</h3><a class="link-btn small" href="#/timeline">לשלבי העבודה</a></div>
            <div class="legend-status">
              ${stagesInOrder(d.timeline).map((s) => `<span class="small">${statusPill(stageStatus(s)).replace(STATUS[stageStatus(s)][1], esc(s.name))}</span>`).join('')}
            </div>
          </article>
          <article class="card">
            <div class="card-pad" style="padding-bottom:6px"><h3>שינויים ותוספות</h3></div>
            <ul class="rows">
              ${d.changes.map((c) => `
                <li class="row">
                  <div class="main-col"><div class="title">שינוי #${c.no}: ${esc(c.title)}</div><div class="sub">${fmtDate(c.date)} · <span class="num">${ils(c.amount)} כולל מע"מ</span></div></div>
                  <div class="end">${c.status === 'approved' ? pill('green', 'אושר') : `<button class="btn btn-sm btn-primary" data-change="${c.id}">לאישור</button>`}</div>
                </li>`).join('')}
            </ul>
          </article>
        </div>
        <div class="stack">
          <article class="card card-pad">
            <h3 style="margin-bottom:6px">צוות קאסה פואבלו</h3>
            ${team.map((t) => `
              <div class="pro-card" style="padding:12px 0;border-top:1px solid var(--line)">
                <span class="avatar navy">${initials(t.name)}</span>
                <div class="info"><div class="name">${esc(t.name)}</div><div class="role">${esc(t.role)}</div>
                  <div class="acts">
                    ${t.phone ? `<a class="btn btn-sm btn-ghost" href="tel:${esc(t.phone)}">${icon('phone')}<span class="ltr">${esc(t.phone)}</span></a>` : ''}
                    ${t.email ? `<a class="btn btn-sm btn-ghost" href="mailto:${esc(t.email)}" aria-label="מייל">${icon('mail')}</a>` : ''}
                  </div>
                </div>
              </div>`).join('')}
          </article>
          <article class="card card-pad">
            <h3 style="margin-bottom:6px">בני המשפחה בפורטל</h3>
            ${d.members.map((m) => `
              <div class="split" style="padding:10px 0;border-top:1px solid var(--line)">
                <div style="display:flex;gap:10px;align-items:center"><span class="avatar">${initials(m.name)}</span><div><b>${esc(m.name)}</b><div class="small muted">${esc(m.role)}</div></div></div>
                ${m.status === 'פעיל' ? pill('green', 'פעיל') : pill('yellow', 'הוזמן/ה')}
              </div>`).join('')}
            <p class="small muted" style="margin-bottom:0">לכל בן משפחה פרטי התחברות משלו. כדי להוסיף משתמש, פנו למנהל הפרויקט.</p>
          </article>
        </div>
      </div>`,
    mount(root) {
      root.querySelectorAll('[data-change]').forEach((b) => (b.onclick = () => approveChangeFlow(b.dataset.change)));
    },
  };
};

/* ---------- תכניות ---------- */
// Execution status of a plan: only Jorge (plan approver) sets it.
const EXEC_STATUS = { approved: ['green', 'מאושר לביצוע'], draft: ['gray', 'טיוטה'] };
function execPill(p) { const s = EXEC_STATUS[p.exec || 'draft']; return pill(s[0], s[1]); }
function planCategories(d) { return catList('plan', d); }

function setPlanExec(plan, exec) {
  plan.exec = exec;
  plan.execBy = currentUserName();
  plan.execAt = TODAY;
  Store.log(`סימן את ${plan.title} V${plan.versions[0].v} כ"${EXEC_STATUS[exec][1]}"`);
  if (exec === 'approved') Store.notify(`${plan.title} אושרה לביצוע`, 'plans');
  Store.save();
}

function openPlan(id, vi = 0) {
  const plan = Store.data.plans.find((p) => p.id === id);
  const v = plan.versions[vi];
  const current = vi === 0 && !plan.outdated;
  const seed = Number(id.replace(/\D/g, '')) || 1;
  Store.log(`צפה ב-${plan.title} V${v.v}`);
  Store.save();
  const approver = canApprovePlans();
  openModal({
    title: `${v.title || plan.title} · V${v.v}`,
    wide: true,
    body: `
      <div class="split" style="margin-bottom:12px;flex-wrap:wrap;gap:8px">
        <div class="small ink-2">${esc(plan.cat)} · הועלתה ${fmtDate(v.date)} ע״י ${esc(v.by)} · ${v.file} ${v.size}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${current ? execPill(plan) : pill('gray', 'גרסה קודמת')}${current && plan.status === 'pending' ? statusPill('pending') : ''}</div>
      </div>
      ${current && approver ? `<div class="exec-box">
        <span class="small"><b>סטטוס התכנית</b> (רק הצוות משנה)</span>
        <div class="seg" role="group" aria-label="סטטוס התכנית">
          <button type="button" data-exec="approved" aria-pressed="${plan.exec === 'approved'}">מאושר לביצוע</button>
          <button type="button" data-exec="draft" aria-pressed="${plan.exec !== 'approved'}">טיוטה</button>
        </div>
        ${plan.execBy ? `<span class="xs muted">עודכן ע״י ${esc(plan.execBy)} · ${fmtDate(plan.execAt)}</span>` : ''}
      </div>` : ''}
      <div class="plan-viewer">${planPreview(v) || planSketch(plan.title, v.v, seed)}</div>
      ${v.note ? `<div class="tl-note">מה השתנה בגרסה: ${esc(v.note)}</div>` : ''}
      <h3 style="margin:18px 0 4px;font-size:15px;color:var(--navy)">היסטוריית גרסאות</h3>
      <p class="small muted" style="margin:0 0 6px">גרסאות קודמות לא נמחקות, ותמיד אפשר לחזור אליהן.</p>
      <ul class="version-list">
        ${plan.versions.map((x, i) => `<li><span class="v">V${x.v}</span><span class="d">${fmtDate(x.date)} · ${esc(x.by)}${x.note ? ` · ${esc(x.note)}` : ''}</span>${i === vi ? pill('blue', i === 0 ? 'נוכחית' : 'מוצגת') : `<button class="btn btn-sm btn-quiet" data-ver="${i}">צפייה</button>`}</li>`).join('')}
      </ul>`,
    foot: `${current && plan.status === 'pending' ? `<button class="btn btn-primary" id="pv-approve">${icon('check')}לאישור התכנית</button>` : ''}
      ${current && plan.status === 'pending' && staffMode() ? `<button class="btn btn-ghost" id="pv-unask">ביטול בקשת האישור</button>` : ''}
      ${current && staffMode() ? `<button class="btn btn-ghost" id="pv-edit">${icon('edit')}עריכת שם וקטגוריה</button><button class="btn btn-ghost" id="pv-retire">הוחלפה</button>` : ''}
      ${plan.outdated && staffMode() ? `<button class="btn btn-ghost" id="pv-restore">החזרה ל"הכי מעודכן"</button>` : ''}
      ${shareButtons()}
      <button class="btn btn-ghost" id="pv-dl">${icon('download')}הורדה</button>`,
    onOpen(el) {
      const a = el.querySelector('#pv-approve');
      if (a) a.onclick = () => { closeModal(); approvePlanFlow(id); };
      const un = el.querySelector('#pv-unask');
      if (un) un.onclick = () => {
        const t = Store.data.tasks.find((x) => !x.done && x.type === 'approval' && x.ref && x.ref.id === id);
        if (!confirm('לבטל את בקשת האישור? היא תרד מהרשימה של המשפחה.')) return;
        if (t) cancelApproval(t.id); else { plan.status = 'new'; Store.log(`ביטל את בקשת האישור ל-${plan.title}`); Store.save(); }
        closeModal(); toast('בקשת האישור בוטלה'); App.render();
      };
      const pe = el.querySelector('#pv-edit');
      if (pe) pe.onclick = () => { closeModal(); editPlanForm(id); };
      const rt = el.querySelector('#pv-retire');
      if (rt) rt.onclick = () => { closeModal(); retirePlanFlow(id); };
      const rs = el.querySelector('#pv-restore');
      if (rs) rs.onclick = () => { closeModal(); restorePlan(id); };
      el.querySelectorAll('[data-exec]').forEach((b) => (b.onclick = () => {
        setPlanExec(plan, b.dataset.exec);
        closeModal();
        toast(`הסטטוס עודכן: ${EXEC_STATUS[b.dataset.exec][1]}`);
        App.render();
      }));
      bindShare(el, { title: `${plan.title} · גרסה ${v.v}`, ref: v.path, file: v.file });
      el.querySelector('#pv-dl').onclick = () => { if (!openFile(v.path)) toast('בגרסה המלאה יורד כאן קובץ התכנית'); };
      el.querySelectorAll('[data-ver]').forEach((b) => (b.onclick = () => { closeModal(); openPlan(id, +b.dataset.ver); }));
    },
  });
}

// The real file inside the viewer: PDF in a frame, image as is. Other types (DWG, XLS) open with "הורדה".
function planPreview(v) {
  const url = media(v.path);
  if (!url) return '';
  if (/^(PDF)$/i.test(v.file)) return `<iframe src="${esc(url)}" title="תכנית" style="width:100%;height:70vh;border:0;background:#fff"></iframe>`;
  if (/^(JPG|JPEG|PNG|WEBP|GIF)$/i.test(v.file)) return `<img src="${esc(url)}" alt="" style="width:100%;height:auto">`;
  return '';
}

// Fix a plan's name or move it to another category (the current version takes the new name too).
function editPlanForm(id) {
  const p = Store.data.plans.find((x) => x.id === id);
  if (!p) return;
  formModal({
    title: 'עריכת תכנית',
    fields: [
      { id: 'title', label: 'שם התכנית', value: p.title, required: true },
      { id: 'cat', label: 'קטגוריה', type: 'select', options: planCategories(Store.data), value: p.cat, addCat: 'plan' },
    ],
    onSave(v) {
      const cur = Store.data.plans.find((x) => x.id === id);
      if (!cur) return 'התכנית לא נמצאה';
      const before = cur.title;
      cur.title = v.title;
      if (cur.versions[0]) cur.versions[0].title = v.title;
      cur.cat = v.cat;
      Store.log(`ערך תכנית: ${before}${before !== v.title ? ` ← ${v.title}` : ''} (${v.cat})`);
      Store.save();
      return 'התכנית עודכנה';
    },
  });
}

function addPlanCategoryFlow() {
  openModal({
    title: 'קטגוריית תכניות חדשה',
    body: `<label class="field"><span>שם הקטגוריה</span><input class="input" id="pc-name" placeholder="למשל: פיתוח חוץ"></label>`,
    foot: `<button class="btn btn-primary" id="pc-save">${icon('plus')}הוספה</button>`,
    onOpen(el) {
      setTimeout(() => el.querySelector('#pc-name').focus(), 50);
      el.querySelector('#pc-save').onclick = async (ev) => {
        const name = el.querySelector('#pc-name').value.trim();
        if (!name) return;
        if (planCategories(Store.data).includes(name)) return toast('הקטגוריה כבר קיימת');
        ev.target.disabled = true;
        try { await addCategory('plan', name); } catch (e) { ev.target.disabled = false; return toast('הקטגוריה לא נשמרה: ' + e.message); }
        Store.save();
        closeModal();
        App.go('plans', { cat: name });
      };
    },
  });
}

// "הכי מעודכן" (the default) shows only the current version of each plan. A plan replaced by a newer one
// keeps its file as an earlier version, shown only in its own category, under "גרסאות קודמות".
Pages.plans = (q) => {
  const d = Store.data;
  const cats = planCategories(d);
  const cat = q.cat && q.cat !== 'הכול' ? q.cat : 'latest';
  const inCat = (p) => cat === 'latest' || p.cat === cat;
  const oneCat = cat !== 'latest';
  const sub = oneCat && q.sub === 'old' ? 'old' : 'cur';
  // Earlier versions of each plan, plus plans taken out of "הכי מעודכן" (all their versions).
  const oldOf = (p) => (p.outdated ? p.versions.map((v, i) => ({ p, v, i })) : p.versions.slice(1).map((v, i) => ({ p, v, i: i + 1 })));
  const nOldOf = (ps) => ps.reduce((n, p) => n + oldOf(p).length, 0);
  const list = (sub === 'old' ? [] : d.plans.filter((p) => inCat(p) && !p.outdated))
    .sort((a, b) => (a.exec === 'approved' ? 0 : 1) - (b.exec === 'approved' ? 0 : 1) || b.versions[0].date.localeCompare(a.versions[0].date));
  const older = sub === 'cur' ? [] : d.plans.filter(inCat).flatMap(oldOf).sort((a, b) => b.v.date.localeCompare(a.v.date));
  const nCur = (ps) => ps.filter((p) => !p.outdated).length;
  const staff = staffMode();
  const pending = d.plans.filter((p) => p.status === 'pending').length;
  const approver = canApprovePlans();
  return {
    title: 'תכניות',
    html: `
      <div class="page-head"><div><h1>תכניות</h1><p>${cat === 'latest' ? 'רק התכניות המעודכנות ביותר. גרסאות שהוחלפו נשמרות בקטגוריה שלהן, תחת "גרסאות קודמות".' : `${esc(cat)}: ${sub === 'old' ? 'הגרסאות שהוחלפו' : 'התכניות המעודכנות'}`}</p></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">${pending ? pill('red', `${pending} ממתינות לאישורכם`) : ''}
          ${d.plans.length ? `<button class="btn btn-ghost" id="pl-ver">${icon('layers')}גרסה חדשה</button>` : ''}
          <button class="btn btn-accent" id="pl-up">${icon('upload')}העלאת תכנית</button></div></div>
      <div class="chips" role="group" aria-label="סינון לפי קטגוריה">
        <button class="chip chip-latest" aria-pressed="${cat === 'latest'}" data-cat="latest">${icon('check', 'xs')}הכי מעודכן<span class="n">${nCur(d.plans)}</span></button>
        ${cats.map((c) => `<button class="chip" aria-pressed="${c === cat}" data-cat="${esc(c)}">${esc(c)}<span class="n">${nCur(d.plans.filter((p) => p.cat === c))}</span></button>`).join('')}
        ${canAddCats() ? `<button class="chip" id="pc-add">${icon('plus', 'xs')} קטגוריה</button>` : ''}
      </div>
      ${oneCat ? (() => { const inC = d.plans.filter((p) => p.cat === cat); return `<div class="seg pl-sub" role="group" aria-label="בתוך הקטגוריה">
        <button aria-pressed="${sub === 'cur'}" data-sub="cur">מעודכן ביותר · ${nCur(inC)}</button>
        <button aria-pressed="${sub === 'old'}" data-sub="old">גרסאות קודמות · ${nOldOf(inC)}</button>
      </div>`; })() : ''}
      ${sub === 'old' ? '' : `<div class="card">
        <ul class="rows">
          ${list.map((p) => {
            const v = p.versions[0];
            return `<li class="row clickable ${p.exec === 'approved' ? 'plan-ok' : ''}" data-plan="${p.id}">
              ${fileIco(v.file)}
              <div class="main-col">
                <div class="title">${esc(p.title)}</div>
                <div class="sub">${esc(p.cat)} · גרסה ${v.v} · ${fmtDate(v.date)}</div>
              </div>
              <div class="end">${execPill(p)}${p.status === 'pending' ? statusPill('pending') : ''}
                ${p.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-approve="${p.id}">לאישור</button>` : ''}
                ${staff ? `<button class="btn btn-sm btn-quiet" data-retire="${p.id}" title="הוחלפה: להוציא מ'הכי מעודכן'">הוחלפה</button>` : ''}</div>
            </li>`;
          }).join('') || '<li class="empty">אין תכניות בקטגוריה זו</li>'}
        </ul>
      </div>`}
      ${sub === 'old' && !older.length ? '<div class="card"><div class="empty">אין גרסאות קודמות בקטגוריה זו</div></div>' : ''}
      ${older.length ? `<div class="section-title" style="margin-top:${sub === 'old' ? 0 : 26}px"><h2>גרסאות קודמות</h2><span class="small muted">${older.length} גרסאות שהוחלפו</span></div>
      <div class="card older-plans"><ul class="rows">
        ${older.map(({ p, v, i }) => `<li class="row clickable compact" data-old="${p.id}" data-i="${i}">
          ${fileIco(v.file)}
          <div class="main-col"><div class="title">${esc(v.title || p.title)} · גרסה ${v.v}</div><div class="sub">${esc(p.cat)} · ${fmtDate(v.date)}${v.note ? ` · ${esc(v.note)}` : ''}</div></div>
          <div class="end">${pill('gray', 'הוחלפה')}${staff && p.outdated && i === 0 ? `<button class="btn btn-sm btn-quiet" data-restore="${p.id}">החזרה ל"הכי מעודכן"</button>` : ''}</div>
        </li>`).join('')}
      </ul></div>` : ''}`,
    mount(root) {
      root.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => App.go('plans', { cat: b.dataset.cat })));
      root.querySelectorAll('[data-sub]').forEach((b) => (b.onclick = () => App.go('plans', { cat, sub: b.dataset.sub === 'old' ? 'old' : '' }, true)));
      root.querySelectorAll('[data-plan]').forEach((r) => (r.onclick = (e) => { if (!e.target.closest('[data-approve],[data-retire]')) openPlan(r.dataset.plan); }));
      root.querySelectorAll('[data-retire]').forEach((b) => (b.onclick = () => retirePlanFlow(b.dataset.retire)));
      root.querySelectorAll('[data-restore]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); restorePlan(b.dataset.restore); }));
      root.querySelectorAll('[data-old]').forEach((r) => (r.onclick = (e) => { if (!e.target.closest('[data-restore]')) openPlan(r.dataset.old, +r.dataset.i); }));
      root.querySelectorAll('[data-approve]').forEach((b) => (b.onclick = () => approvePlanFlow(b.dataset.approve)));
      const pca = root.querySelector('#pc-add');
      if (pca) pca.onclick = addPlanCategoryFlow;
      root.querySelector('#pl-up').onclick = () => ACTIONS.plan(oneCat ? cat : undefined);
      const pv = root.querySelector('#pl-ver');
      if (pv) pv.onclick = () => ACTIONS.version();
      if (q.id) { history.replaceState(null, '', '#/plans'); openPlan(q.id); }
    },
  };
};

/* ---------- חומרים ובחירות ---------- */
function isDark(hex) {
  const n = parseInt(String(hex || "#dddddd").slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 120;
}
function matVisual(m, cls = 'ph') {
  return m.img ? `<span class="lux ${cls}"><img src="${esc(media(m.img))}" alt="" loading="lazy"></span>` : `<div class="${cls} swatch" style="background-color:${esc(m.swatch || "#ddd")}"><span class="sw-name${isDark(m.swatch) ? " light" : ""}">${esc(m.color || m.name)}</span></div>`;
}
const MAT_FILES = [['order', 'הזמנה', 'מסמכי ספקים'], ['invoice', 'חשבונית', 'חשבוניות']];

function waLink(phone, text = '') {
  const n = String(phone || '').replace(/\D/g, '').replace(/^0/, '');
  return `https://wa.me/972${n}${text ? '?text=' + encodeURIComponent(text) : ''}`;
}

function openMaterial(id) {
  const d = Store.data;
  const m = d.materials.find((x) => x.id === id);
  const exp = d.expenses.find((e) => e.material === id);
  const fields = [
    ['קטגוריה', m.cat], ['חלל', m.space], ['יצרן', m.maker], ['דגם', m.model], ['מק״ט', m.sku], ['גוון', m.color],
    ['ספק', m.supplier], ['מחיר', m.price ? `${ils(m.price)}${m.unit ? ' ל' + m.unit : ''}` : ''],
    ['אחריות', m.warrantyUntil ? `עד ${fmtDate(m.warrantyUntil)}` : m.warranty], ['הערות', m.notes],
  ].filter(([, v]) => v);
  openModal({
    title: m.name,
    body: `
      <div style="border-radius:12px;overflow:hidden;margin-bottom:14px">${matVisual(m, 'ph')}</div>
      <div class="split" style="margin-bottom:6px">${matPill(m.status)}${m.link ? `<a class="link-btn small" href="${esc(m.link)}" target="_blank" rel="noopener">${icon('link', 'xs')} קישור למוצר</a>` : ''}</div>
      <dl class="kv">${fields.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>

      <h3 class="mt-h">איש קשר</h3>
      ${m.contactName || m.contactPhone ? `<div class="contact-row">
        <span class="avatar">${initials(m.contactName || m.supplier || '?')}</span>
        <div class="main-col"><b>${esc(m.contactName || '—')}</b><div class="small ink-2 ltr">${esc(m.contactPhone || '')}</div></div>
        ${m.contactPhone ? `<a class="btn btn-sm btn-ghost" href="tel:${esc(m.contactPhone)}">${icon('phone')}התקשרות</a>
        <a class="btn btn-sm btn-ghost" href="${waLink(m.contactPhone, `שלום, לגבי ${m.name}`)}" target="_blank" rel="noopener">${icon('whatsapp')}וואטסאפ</a>` : ''}
      </div>` : '<p class="small muted">עוד לא הוזן איש קשר. אפשר להוסיף ב"עריכה".</p>'}

      <h3 class="mt-h">הזמנה וחשבונית</h3>
      <ul class="rows mat-files">
        ${MAT_FILES.map(([k, label]) => {
          const f = m[k];
          return `<li class="row compact">${fileIco(f ? f.type : 'PDF')}
            <div class="main-col"><div class="title">${label}</div><div class="sub">${f ? `${esc(f.name)} · ${fmtDate(f.date)}` : 'עוד לא הועלה'}</div></div>
            <div class="end">${f ? `<button class="btn btn-sm btn-ghost" data-fview="${k}">${icon('eye')}צפייה</button>${shareButtons('sm', k)}` : `<button class="btn btn-sm btn-ghost" data-fup="${k}">${icon('upload')}העלאה</button>`}</div>
          </li>`;
        }).join('')}
      </ul>
      ${exp ? `<div class="small muted" style="margin-top:10px">${icon('link', 'xs')} מקושר להוצאה בכספים: ${esc(exp.cat)} · <b class="num">${ils(exp.total)}</b></div>` : ''}
      ${m.status === 'ממתין לבחירה' ? `
        <h3 class="mt-h">האפשרויות שהוצעו</h3>
        <div class="grid sm-2">
          ${['Axor Uno – כרום', 'Axor Uno – ניקל מוברש'].map((o, i) => `<label class="card card-pad check" style="margin:0;box-shadow:none"><input type="radio" name="opt" value="${esc(o)}" ${i === 0 ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}
        </div>` : ''}`,
    foot: `${m.status === 'ממתין לבחירה' ? `<button class="btn btn-primary" id="mt-choose">${icon('check')}שמירת הבחירה</button>` : ''}
      <button class="btn btn-ghost" id="mt-edit">${icon('edit')}עריכה</button>
      ${isProjectStaff() ? `<button class="btn btn-quiet" id="mt-del">מחיקה</button>` : ''}`,
    onOpen(el) {
      const b = el.querySelector('#mt-choose');
      if (b) b.onclick = () => {
        const val = el.querySelector('input[name=opt]:checked').value;
        m.status = 'נבחר';
        m.model = val;
        completeTaskFor(m.id);
        Store.log(`בחר ${m.name}: ${val}`);
        Store.save();
        closeModal();
        toast('הבחירה נשמרה');
        App.render();
      };
      el.querySelector('#mt-edit').onclick = () => { closeModal(); materialForm(m); };
      const del = el.querySelector('#mt-del');
      if (del) del.onclick = () => {
        if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'ללחוץ שוב כדי למחוק'; return; }
        d.materials = d.materials.filter((x) => x !== m);
        Store.log(`מחק חומר: ${m.name}`);
        Store.save();
        closeModal();
        toast('הפריט נמחק');
        App.render();
      };
      el.querySelectorAll('[data-fview]').forEach((x) => (x.onclick = () => { if (!openFile(m[x.dataset.fview].path)) toast('בגרסה המלאה הקובץ נפתח כאן'); }));
      MAT_FILES.forEach(([k, label]) => { if (m[k]) bindShare(el, { title: `${label} · ${m.name}`, ref: m[k].path, file: m[k].type }, k); });
      el.querySelectorAll('[data-fup]').forEach((x) => (x.onclick = () => { closeModal(); materialForm(m, x.dataset.fup); }));
    },
  });
}

// Add or edit a material. Clients and staff both use it. Order / invoice files also go to "מסמכים".
function materialForm(m = null, focus = '') {
  const d = Store.data;
  const v = m || { name: '', space: SPACES[0], cat: BUDGET_CATEGORIES[0], status: 'נבחר' };
  const withCur = (kind, val) => [...new Set([...catList(kind), ...(val ? [val] : [])])];
  const inp = (id, label, type = 'text', extra = '') => `<label class="field"><span>${label}</span><input class="input" name="${id}" type="${type}" value="${esc(v[id] || '')}" ${extra}></label>`;
  const sel = (id, label, opts) => `<label class="field"><span>${label}</span><select class="input" name="${id}">${opts.map((o) => `<option ${o === v[id] ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  openModal({
    title: m ? `עריכה: ${m.name}` : 'הוספת חומר ו/או מוצר',
    wide: true,
    body: `<form id="mf" class="form-grid two">
      ${inp('name', 'שם הפריט')}${catSelectHtml('space', 'space', 'חלל', v.space, withCur('space', v.space))}
      ${catSelectHtml('budget', 'cat', 'קטגוריה', v.cat, withCur('budget', v.cat))}${sel('status', 'סטטוס', Object.keys(MATERIAL_STATUS))}
      ${inp('maker', 'יצרן')}${inp('model', 'דגם')}
      ${inp('color', 'גוון')}${inp('supplier', 'ספק')}
      ${inp('price', 'מחיר (לא חובה)', 'number', 'inputmode="numeric"')}${inp('warrantyUntil', 'אחריות עד (למוצרים שנרכשו)', 'date')}
      <div class="form-sub" style="grid-column:1/-1">איש קשר</div>
      ${inp('contactName', 'שם')}${inp('contactPhone', 'טלפון', 'tel', 'dir="ltr"')}
      <div class="form-sub" style="grid-column:1/-1">הזמנה וחשבונית</div>
      ${MAT_FILES.map(([k, label]) => `<label class="field"><span>${label}${v[k] ? ` (יש: ${esc(v[k].name)})` : ''}</span><input class="input" type="file" name="${k}" accept="image/*,application/pdf"></label>`).join('')}
      <label class="field" style="grid-column:1/-1"><span>הערות</span><textarea class="input" name="notes">${esc(v.notes || '')}</textarea></label>
    </form><p class="form-hint" id="mf-err" style="color:var(--st-red)"></p>`,
    foot: `<button class="btn btn-primary" id="mf-save">${icon('check')}שמירה</button><button class="btn btn-ghost" data-close>ביטול</button>`,
    onOpen(el) {
      if (focus) setTimeout(() => el.querySelector(`[name="${focus}"]`).focus(), 50);
      wireCatSelects(el);
      el.querySelector('#mf-save').onclick = async (ev) => {
        const f = new FormData(el.querySelector('#mf'));
        const name = String(f.get('name') || '').trim();
        if (!name) { el.querySelector('#mf-err').textContent = 'צריך שם לפריט'; return; }
        for (const k of ['space', 'cat']) if (f.get(k) === '__new' && !String(f.get(k + '__new') || '').trim()) { el.querySelector('#mf-err').textContent = 'צריך לכתוב את שם הקטגוריה החדשה'; return; }
        ev.target.disabled = true;
        try { f.set('space', await readCatSelect(el, 'space')); f.set('cat', await readCatSelect(el, 'cat')); }
        catch (e) { ev.target.disabled = false; el.querySelector('#mf-err').textContent = 'הקטגוריה החדשה לא נשמרה: ' + e.message; return; }
        const target = m || { id: 'm' + Date.now(), unit: '', link: '', swatch: '#d8cfc0' };
        ['name', 'space', 'cat', 'status', 'maker', 'model', 'color', 'supplier', 'warrantyUntil', 'contactName', 'contactPhone', 'notes'].forEach((k) => (target[k] = String(f.get(k) || '').trim()));
        target.price = Number(f.get('price')) || null;
        try {
          for (const [k, label, docCat] of MAT_FILES) {
            const file = f.get(k);
            if (!file || !file.size) continue;
            const path = await storeFile(file);
            const type = (file.name.split('.').pop() || 'PDF').toUpperCase().slice(0, 4);
            target[k] = { name: file.name, type, date: TODAY, path };
            d.documents.unshift({ id: 'd' + Date.now() + k, cat: docCat, title: `${label} – ${name}${target.supplier ? ` (${target.supplier})` : ''}`, date: TODAY, type, size: (file.size / 1048576).toFixed(1) + 'MB', path, material: target.id });
          }
        } catch (e) { ev.target.disabled = false; return; }
        if (!m) d.materials.push(target);
        Store.log(`${m ? 'עדכן' : 'הוסיף'} חומר: ${name}`);
        Store.save();
        closeModal();
        toast(m ? 'הפריט עודכן' : 'הפריט נוסף לחומרים ובחירות');
        App.render();
      };
    },
  });
}

Pages.materials = (q) => {
  const d = Store.data;
  const by = q.by === 'cat' ? 'cat' : 'space';
  const groups = by === 'space'
    ? [...new Set([...catList('space'), ...d.materials.map((m) => m.space)])].filter((s) => d.materials.some((m) => m.space === s))
    : [...new Set(d.materials.map((m) => m.cat))];
  return {
    title: 'חומרים ובחירות',
    html: `
      <div class="page-head"><div><h1>חומרים ובחירות</h1><p>כל מה שנבחר לבית, עם איש קשר, הזמנה וחשבונית לכל פריט</p></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <div class="seg" role="group" aria-label="תצוגה">
            <button aria-pressed="${by === 'space'}" data-by="space">לפי חלל</button>
            <button aria-pressed="${by === 'cat'}" data-by="cat">לפי קטגוריה</button>
          </div>
          <button class="btn btn-accent" id="mt-add">${icon('plus')}הוספת חומר ו/או מוצר</button>
        </div>
      </div>
      ${groups.map((g) => {
        const items = d.materials.filter((m) => (by === 'space' ? m.space : m.cat) === g);
        return `<section class="space-group">
          <h2>${esc(g)} <span class="n">${items.length} פריטים</span></h2>
          <div class="mat-grid">
            ${items.map((m) => `
              <button class="card mat-card" data-mat="${m.id}">
                ${matVisual(m)}
                <div class="body">
                  <span class="name">${esc(m.name)}</span>
                  <span class="brand">${esc([m.maker, m.color].filter(Boolean).join(' · ') || '—')}</span>
                  <span class="mat-flags">${matPill(m.status)}${m.invoice ? `<span class="flag" title="יש חשבונית">${icon('receipt', 'xs')}</span>` : ''}${m.contactPhone ? `<span class="flag" title="יש איש קשר">${icon('phone', 'xs')}</span>` : ''}</span>
                </div>
              </button>`).join('')}
          </div>
        </section>`;
      }).join('') || '<div class="empty">עוד אין חומרים. לוחצים "הוספת חומר ו/או מוצר".</div>'}`,
    mount(root) {
      root.querySelectorAll('[data-by]').forEach((b) => (b.onclick = () => App.go('materials', { by: b.dataset.by })));
      root.querySelectorAll('[data-mat]').forEach((b) => (b.onclick = () => openMaterial(b.dataset.mat)));
      root.querySelector('#mt-add').onclick = () => materialForm();
      if (q.id) { history.replaceState(null, '', '#/materials' + (q.by ? '?by=' + q.by : '')); openMaterial(q.id); }
    },
  };
};

/* ---------- שלבי עבודה ---------- */
// Four states, actual dates only: not started, started (on), in progress (since), done (on). Several stages can run at once.
function stageKey(s) { return stageStatus(s); }
function stageOn(s) { return ['start', 'active'].includes(stageKey(s)); } // being worked on now
// Display order (Jorge, 27.12.2026; 28.12.2026 also the edit board and the home progress bar): done first, then started /
// in progress, then not started ("next in line" first). Only the order shown changes; the saved order stays.
function stageOrder(tl) { // positions in tl, in display order
  const rank = (s) => { const k = stageKey(s); return k === 'done' ? 0 : stageOn(s) ? 1 : s.next ? 2 : 3; };
  return tl.map((s, i) => i).sort((a, b) => rank(tl[a]) - rank(tl[b]) || a - b);
}
function stagesInOrder(tl) { return stageOrder(tl).map((i) => tl[i]); }
function stageWhen(s) {
  const k = stageKey(s);
  if (k === 'done') return s.ae ? `הסתיים ${fmtDate(s.ae)}` : 'הסתיים';
  if (k === 'active') return s.as ? `בביצוע מ־${fmtDate(s.as)}` : 'בביצוע';
  if (k === 'start') return s.as ? `התחלה ${fmtDate(s.as)}` : 'התחלה';
  return 'טרם התחיל';
}

Pages.timeline = () => {
  const d = Store.data;
  const tl = d.timeline || [];
  if (!tl.length) return { title: 'שלבי עבודה', html: '<div class="page-head"><div><h1>שלבי העבודה</h1></div></div><div class="empty">שלבי העבודה עוד לא הוגדרו</div>', mount() {} };
  const n = (k) => tl.filter((s) => stageKey(s) === k).length;
  const act = tl.filter(stageOn);
  const upNext = tl.filter((s) => s.next && stageKey(s) === 'future');
  return {
    title: 'שלבי עבודה',
    html: `
      <div class="page-head"><div><h1>שלבי העבודה</h1><p>מה מתבצע בבית עכשיו, בזמן אמת</p></div>
        ${staffMode() ? `<button class="btn btn-accent" id="st-edit">${icon('edit')}עדכון שלבים</button>` : ''}</div>
      <article class="card card-pad st-sum">
        <div class="st-legend"><span class="st-chip future">טרם התחיל · ${n('future')}</span><span class="st-chip start">התחלה · ${n('start')}</span><span class="st-chip active">בביצוע · ${n('active')}</span><span class="st-chip done">הסתיים · ${n('done')}</span></div>
      </article>
      ${act.length ? `<div class="section-title" style="margin-top:24px"><h2>בביצוע עכשיו</h2></div>
        <div class="st-now">${act.map((s) => `<article class="card st-card ${stageKey(s)}"><span class="st-dot"></span><div><b>${esc(s.name)}</b><div class="small muted">${stageWhen(s)}</div>${s.note ? `<p class="small" style="margin:6px 0 0">${esc(s.note)}</p>` : ''}</div></article>`).join('')}</div>` : ''}
      ${upNext.length ? `<div class="section-title" style="margin-top:24px"><h2>הבא בתור</h2></div>
        <div class="st-now">${upNext.map((s) => `<article class="card st-card next"><span class="st-dot"></span><div><b>${esc(s.name)}</b>${s.note ? `<p class="small" style="margin:6px 0 0">${esc(s.note)}</p>` : ''}</div></article>`).join('')}</div>` : ''}
      <div class="section-title" style="margin-top:24px"><h2>כל השלבים</h2></div>
      <ol class="st-list card">${stagesInOrder(tl).map((s, i) => `<li class="st-row ${stageKey(s)}">
        <span class="st-no">${stageKey(s) === 'done' ? icon('check') : i + 1}</span>
        <span class="st-name">${esc(s.name)}${s.note && !stageOn(s) ? `<span class="small muted">${esc(s.note)}</span>` : ''}</span>
        <span class="st-chip ${stageKey(s)}">${s.next && stageKey(s) === 'future' ? 'הבא בתור' : stageWhen(s)}</span>
      </li>`).join('')}</ol>`,
    mount(root) {
      const b = root.querySelector('#st-edit');
      if (b) b.onclick = () => stagesBoard();
    },
  };
};

/* ---------- תמונות ---------- */
// Before on the right (read first in RTL), after on the left; dragging reveals more of the after.
function baSlider(before, after) {
  return `<div class="ba" id="ba">
    <img src="${esc(media(after))}" alt="אחרי">
    <div class="clip" style="clip-path: inset(0 0 0 50%)"><img class="before" src="${esc(media(before))}" alt="לפני"></div>
    <span class="handle" style="left:50%"></span>
    <span class="tag b">לפני</span><span class="tag a">אחרי</span>
    <input type="range" min="0" max="100" value="50" aria-label="השוואת לפני ואחרי">
  </div>`;
}
function bindBA(root) {
  const ba = root.querySelector('#ba');
  if (!ba) return;
  const r = ba.querySelector('input');
  r.oninput = () => {
    ba.querySelector('.clip').style.clipPath = `inset(0 0 0 ${r.value}%)`;
    ba.querySelector('.handle').style.left = r.value + '%';
  };
}
function luxImg(src, i, cap = '', sub = '') {
  return `<button class="lux" data-lb="${i}" aria-label="${isVideo(src) ? 'צפייה בסרטון' : 'הגדלת תמונה'}${cap ? ': ' + esc(cap) : ''}">${thumbHtml(src)}${cap ? `<span class="cap"><b>${esc(cap)}</b>${esc(sub)}</span>` : ''}</button>`;
}

// Construction stages a photo can belong to. One update can sit in several (e.g. plumbing, electricity and A/C).
const PHOTO_STAGES = ['הדמיות', 'לפני', 'הריסה', 'עבודות שלד', 'בנייה', 'גגות', 'אינסטלציה', 'חשמל', 'מיזוג אוויר', 'הנמכות תקרה', 'טיח וצבע', 'איטום', 'ריצוף וחיפויים', 'נגרות', 'אלומיניום', 'מטבח', 'התקנות', 'עבודות פיתוח', 'מסירה', 'שונות'];
function stagesOf(u) { return u.stages && u.stages.length ? u.stages : [u.stage]; }

Pages.photos = (q) => {
  const d = Store.data;
  const view = q.view === 'stages' ? 'stages' : 'all';
  const stage = q.stage || 'הכול';
  const used = [...PHOTO_STAGES, ...new Set(d.updates.flatMap(stagesOf))].filter((s, i, a) => a.indexOf(s) === i && d.updates.some((u) => stagesOf(u).includes(s)));
  const list = d.updates.filter((u) => stage === 'הכול' || stagesOf(u).includes(stage));
  const pairIdx = Math.min(Number(q.ba) || 0, BEFORE_AFTER.length - 1);
  const pair = BEFORE_AFTER[pairIdx];
  const all = [];
  let k = 0;
  const tile = (u, src) => { all.push({ src, title: u.title, sub: `${fmtDate(u.date)} · ${stagesOf(u).join(', ')}` }); return luxImg(src, k++, u.title, fmtDate(u.date)); };

  const journal = () => `<div class="journal-lux" style="margin-top:18px">
    ${list.map((u) => {
      const dt = parseDate(u.date);
      return `<article class="jentry">
        <div class="when"><div class="d">${dt.getDate()}</div><div class="m">${HEB_MONTHS[dt.getMonth()]} ${dt.getFullYear()}</div><div class="st">${stagesOf(u).map((s) => pill(s === 'לפני' ? 'gray' : 'blue', s)).join(' ')}</div></div>
        <div>
          <h3>${esc(u.title)}</h3>
          ${u.desc ? `<p>${esc(u.desc)}</p>` : ''}
          ${(u.log || []).filter((e) => e.text).map((e) => `<p class="jlog"><span class="jlog-d">${fmtDateShort(e.date)}</span>${esc(e.text)}</p>`).join('')}
          ${staffMode() ? `<div class="jentry-actions"><button class="link-btn small" data-addph="${esc(u.id)}">${icon('plus')}הוספת תמונות וטקסט</button><button class="link-btn small" data-edtxt="${esc(u.id)}">${icon('edit')}עריכת כותרת, שלבים וטקסט</button></div>` : ''}
          <div class="mosaic" data-n="${Math.min(u.photos.length, 5)}">${u.photos.map((src) => tile(u, src)).join('')}</div>
        </div>
      </article>`;
    }).join('') || '<div class="empty">עוד אין תמונות</div>'}
  </div>`;

  // Timeline by construction stage. A photo tagged with several stages shows up in each of them.
  const byStage = () => `<ol class="photo-stages">
    ${used.map((s) => {
      const ups = d.updates.filter((u) => stagesOf(u).includes(s)).sort((a, b) => a.date.localeCompare(b.date));
      const n = ups.reduce((c, u) => c + u.photos.length, 0);
      return `<li class="ps-item">
        <span class="ps-dot"></span>
        <div class="ps-body">
          <div class="ps-head"><h3>${esc(s)}</h3><span class="small muted">${n} תמונות · ${fmtDateShort(ups[0].date)}${ups.length > 1 ? `–${fmtDateShort(ups[ups.length - 1].date)}` : ''}</span></div>
          <div class="ps-strip">${ups.flatMap((u) => u.photos.map((src) => tile(u, src))).join('')}</div>
        </div>
      </li>`;
    }).join('') || '<div class="empty">עוד אין תמונות</div>'}
  </ol>`;

  return {
    title: 'תמונות',
    html: `
      <div class="page-head"><div><span class="eyebrow">יומן הפרויקט</span><h1>הבית, שלב אחר שלב</h1><p>עדכונים ותמונות מהשטח, לפי תאריך או לפי שלבי הבנייה</p></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <div class="seg" role="group" aria-label="תצוגה">
            <button aria-pressed="${view === 'all'}" data-view="all">הכל</button>
            <button aria-pressed="${view === 'stages'}" data-view="stages">ציר לפי שלבים</button>
          </div>
          <button class="btn btn-accent" id="ph-up">${icon('camera')}העלאת תמונות</button>
        </div>
      </div>
      ${view === 'all' ? `<div class="chips" role="group" aria-label="סינון לפי שלב">
        ${['הכול', ...used].map((s) => `<button class="chip" aria-pressed="${s === stage}" data-stage="${esc(s)}">${esc(s === 'הכול' ? 'הכל' : s)}</button>`).join('')}
      </div>${journal()}` : byStage()}
      ${Store.live ? '' : `<section style="margin-top:64px">
        <div class="page-head" style="margin-bottom:16px"><div><span class="eyebrow">Before &amp; After</span><h1 style="font-size:34px">מה היה, ומה יהיה</h1><p>גררו את הקו כדי להשוות. מתוך פרויקט של קאסה פואבלו ברמת השרון.</p></div></div>
        <div class="ba-tabs">${BEFORE_AFTER.map((p, i) => `<button class="chip" aria-pressed="${i === pairIdx}" data-ba="${i}">${esc(p.name)}</button>`).join('')}</div>
        ${baSlider(pair.before, pair.after)}
      </section>`}`,
    mount(root) {
      root.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => App.go('photos', { view: b.dataset.view })));
      root.querySelector('#ph-up').onclick = () => ACTIONS.photos();
      root.querySelectorAll('[data-addph]').forEach((b) => (b.onclick = () => ACTIONS.photos(b.dataset.addph)));
      root.querySelectorAll('[data-edtxt]').forEach((b) => (b.onclick = () => updateTextForm(b.dataset.edtxt)));
      root.querySelectorAll('[data-stage]').forEach((b) => (b.onclick = () => App.go('photos', { stage: b.dataset.stage })));
      root.querySelectorAll('[data-ba]').forEach((b) => (b.onclick = () => App.go('photos', { view: q.view, stage: q.stage, ba: b.dataset.ba }, true)));
      root.querySelectorAll('[data-lb]').forEach((b) => (b.onclick = () => openLightbox(all, Number(b.dataset.lb))));
      bindBA(root);
    },
  };
};

/* ---------- מסמכים ---------- */
Pages.documents = (q) => {
  const d = Store.data;
  const cat = q.cat || 'הכול';
  const all = docCategories();
  const used = [...all, ...d.documents.map((x) => x.cat).filter((c) => c && !all.includes(c))].filter((c, i, a) => a.indexOf(c) === i && d.documents.some((x) => x.cat === c));
  const list = d.documents.filter((x) => cat === 'הכול' || x.cat === cat).sort((a, b) => b.date.localeCompare(a.date));
  return {
    title: 'מסמכים והסכמים',
    html: `
      <div class="page-head"><div><h1>מסמכים והסכמים</h1><p>הסכמים, חשבוניות, אישורים ותעודות אחריות</p></div>
        <button class="btn btn-ghost" id="doc-up">${icon('upload')}העלאת מסמך</button></div>
      <div class="chips" role="group" aria-label="סינון לפי קטגוריה">
        ${['הכול', ...used].map((c) => `<button class="chip" aria-pressed="${c === cat}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
      <div class="card"><ul class="rows">
        ${list.map((x) => `<li class="row">
          ${fileIco(x.type)}
          <div class="main-col"><div class="title">${esc(x.title)}</div><div class="sub">${esc(x.cat)} · ${fmtDate(x.date)} · ${x.size}${x.expense ? ' · מקושר להוצאה' : ''}${x.cat === INV_CAT && invoicePays(x).length ? ` · ${invoicePays(x).join(', ')}` : ''}</div></div>
          <div class="end"><button class="btn btn-sm btn-ghost" data-view="${x.id}">${icon('eye')}צפייה</button><button class="icon-btn" aria-label="שליחה בוואטסאפ" title="וואטסאפ" data-wa="${x.id}">${icon('whatsapp')}</button><button class="icon-btn" aria-label="שליחה במייל" title="מייל" data-mail="${x.id}">${icon('mail')}</button><button class="icon-btn" aria-label="הורדה" data-dl="${x.id}">${icon('download')}</button>${staffMode() ? `<button class="icon-btn" aria-label="עריכת שם וקטגוריה" title="עריכת שם וקטגוריה" data-dedit="${x.id}">${icon('edit')}</button>` : ''}${isJorge() ? `<button class="icon-btn" aria-label="מחיקה" title="מחיקה" data-ddel="${x.id}">${icon('close')}</button>` : ''}</div>
        </li>`).join('')}
      </ul></div>
      ${isJorge() ? `<div class="section-title" style="margin-top:26px"><h2>מסמכים פנימיים</h2><span class="small muted">רק חורחה רואה</span></div>
      <div class="card" id="int-docs"><p class="small muted card-pad">טוען…</p></div>` : ''}`,
    mount(root) {
      root.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => App.go('documents', { cat: b.dataset.cat })));
      root.querySelectorAll('[data-view],[data-dl]').forEach((b) => (b.onclick = () => {
        const doc = d.documents.find((x) => x.id === (b.dataset.view || b.dataset.dl));
        if (!openFile(doc && doc.path)) toast(Store.live ? 'למסמך הזה לא צורף קובץ' : 'בגרסה המלאה הקובץ נפתח כאן');
      }));
      list.forEach((x) => bindShare(root, { title: x.title, ref: x.path, file: x.type }, x.id));
      root.querySelectorAll('[data-ddel]').forEach((b) => (b.onclick = () => {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; toast('ללחוץ שוב כדי למחוק את המסמך'); return; }
        const doc = d.documents.find((x) => x.id === b.dataset.ddel);
        d.documents = d.documents.filter((x) => x !== doc);
        // a deleted invoice no longer shows next to the payments it covered
        [...(d.casaMilestones || []), ...(d.designMilestones || []), ...(d.changes || [])].forEach((it) => { if (it.invoiceDoc === doc.id) delete it.invoiceDoc; });
        Store.log(`מחק מסמך: ${doc.title}`);
        Store.save();
        App.render();
      }));
      root.querySelectorAll('[data-dedit]').forEach((b) => (b.onclick = () => editDocForm(b.dataset.dedit)));
      if (isJorge()) fillInternalDocs(root.querySelector('#int-docs'));
      root.querySelector('#doc-up').onclick = () => uploadDocFlow();
    },
  };
};
// Fix a document's name, or move it to another category. Casa Pueblo's invoices keep their category (they are tied to payments).
function editDocForm(id) {
  const doc = Store.data.documents.find((x) => x.id === id);
  if (!doc) return;
  const inv = doc.cat === INV_CAT;
  formModal({
    title: 'עריכת מסמך',
    fields: [
      { id: 'title', label: 'שם המסמך', value: doc.title, required: true },
      ...(inv ? [] : [{ id: 'cat', label: 'קטגוריה', type: 'select', options: [...new Set([...docCategories().filter((c) => c !== INV_CAT), doc.cat].filter(Boolean))], value: doc.cat, addCat: 'doc' }]),
    ],
    onSave(v) {
      const cur = Store.data.documents.find((x) => x.id === id);
      if (!cur) return 'המסמך לא נמצא';
      cur.title = v.title;
      if (!inv) cur.cat = v.cat;
      Store.log(`ערך מסמך: ${cur.title}`);
      Store.save();
      return 'המסמך עודכן';
    },
  });
}

// Jorge's internal documents: a separate table (internal_docs) and the internal/ folder, never in the family's data.
async function fillInternalDocs(box) {
  const d = Store.data;
  const list = Store.live ? await Live.internalDocs(d.project.id) : (d.internalDocs || []);
  box.innerHTML = `<ul class="rows">${list.map((x) => `<li class="row">${fileIco(x.type)}<div class="main-col"><div class="title">${esc(x.title)}</div><div class="sub">${esc(x.cat || '')} · ${fmtDate((x.created_at || x.date || '').slice(0, 10))}</div></div>
    <div class="end"><button class="btn btn-sm btn-ghost" data-iview="${x.id}">${icon('eye')}צפייה</button><button class="icon-btn" aria-label="מחיקה" data-idel="${x.id}">${icon('close')}</button></div></li>`).join('') || '<li class="empty">אין מסמכים פנימיים</li>'}</ul>
    <div class="card-pad"><button class="btn btn-ghost" id="int-up">${icon('upload')}העלאת מסמך פנימי</button></div>`;
  box.querySelectorAll('[data-iview]').forEach((b) => (b.onclick = () => { const x = list.find((y) => String(y.id) === b.dataset.iview); if (!openFile(x.path)) toast('בגרסה המלאה הקובץ נפתח כאן'); }));
  box.querySelectorAll('[data-idel]').forEach((b) => (b.onclick = async () => {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; toast('ללחוץ שוב כדי למחוק'); return; }
    if (Store.live) await Live.deleteInternalDoc(b.dataset.idel);
    else { d.internalDocs = list.filter((y) => String(y.id) !== b.dataset.idel); Store.save(); }
    fillInternalDocs(box);
  }));
  box.querySelector('#int-up').onclick = () => openModal({
    title: 'מסמך פנימי',
    body: `<p class="small ink-2" style="margin-top:0">המשפחה לא רואה את המסמך הזה. גם הצוות לא.</p>
      <label class="field"><span>קובץ</span><input class="input" type="file" id="iu-file"></label>
      <label class="field"><span>שם המסמך</span><input class="input" id="iu-title"></label>
      <label class="field"><span>קטגוריה</span><input class="input" id="iu-cat" placeholder="למשל: הצעת קבלן משנה"></label>`,
    foot: `<button class="btn btn-primary" id="iu-save">${icon('upload')}העלאה</button>`,
    onOpen(el) {
      el.querySelector('#iu-save').onclick = async (ev) => {
        const f = el.querySelector('#iu-file').files[0];
        const title = el.querySelector('#iu-title').value.trim() || (f && f.name) || 'מסמך פנימי';
        ev.target.disabled = true;
        try {
          const path = f && Store.live ? await Live.upload(f, { internal: true }) : '';
          const doc = { title, cat: el.querySelector('#iu-cat').value.trim(), type: f ? (f.name.split('.').pop() || 'PDF').toUpperCase().slice(0, 4) : 'PDF', size: f ? (f.size / 1048576).toFixed(1) + 'MB' : '—', path };
          if (Store.live) await Live.addInternalDoc({ ...doc, project_id: d.project.id });
          else { d.internalDocs = [{ id: 'i' + Date.now(), date: TODAY, ...doc }, ...(d.internalDocs || [])]; Store.save(); }
          closeModal();
          fillInternalDocs(box);
        } catch (e) { ev.target.disabled = false; toast('ההעלאה נכשלה: ' + e.message); }
      };
    },
  });
}

// Every category list = the fixed one, then the names the team added. Added names are shared by all projects:
// the doc_categories table (column kind) in the real system, this browser in the demo. Only the team adds.
const CAT_BASE = { doc: () => DOC_CATEGORIES, plan: () => PLAN_CATEGORIES, photo: () => PHOTO_STAGES, budget: () => BUDGET_CATEGORIES, space: () => SPACES, pro: () => PRO_CATEGORIES };
function addedCats(kind) {
  if (Store.live) return (Live.cats && Live.cats[kind]) || [];
  try { return JSON.parse(localStorage.getItem(kind === 'doc' ? 'casa-doc-cats' : 'casa-cats-' + kind) || '[]'); } catch (e) { return []; }
}
function catList(kind, d = Store.data) {
  const old = kind === 'plan' ? (d && d.planCategories) || [] : []; // plan categories added before, per project
  return [...new Set([...CAT_BASE[kind](), ...old, ...addedCats(kind)])];
}
function canAddCats() { return staffMode() && (!Store.live || !!(Live.user && Live.user.staff)); } // not the family's designer
async function addCategory(kind, name) {
  if (catList(kind).includes(name)) return;
  if (Store.live) await Live.addCategory(kind, name);
  else try { localStorage.setItem(kind === 'doc' ? 'casa-doc-cats' : 'casa-cats-' + kind, JSON.stringify([...addedCats(kind), name])); } catch (e) { /* demo only */ }
  if (Store.data) Store.log(`הוסיף קטגוריה: ${name}`);
}
function docCategories() { return catList('doc'); }
async function addDocCategory(name) { return addCategory('doc', name); }

// A <select> of categories, with "+ קטגוריה חדשה…" for the team. key is its name and id.
function catSelectHtml(kind, key, label, value, list = catList(kind)) {
  const add = canAddCats();
  return `<label class="field"><span>${label}</span><select class="input" name="${key}" id="${key}" data-catkind="${kind}">${list.map((o) => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}${add ? '<option value="__new">+ קטגוריה חדשה…</option>' : ''}</select></label>
    ${add ? `<label class="field" data-newcat="${key}" hidden><span>שם הקטגוריה החדשה</span><input class="input" name="${key}__new" maxlength="40" placeholder="מילה או שתיים. נשמר לכל הפרויקטים"></label>` : ''}`;
}
function wireCatSelects(root) {
  root.querySelectorAll('[data-addcat]').forEach((b) => (b.onclick = () => {
    const box = root.querySelector(`[data-newcat="${b.dataset.addcat}"]`);
    box.hidden = false;
    b.hidden = true;
    box.querySelector('input').focus();
  }));
  root.querySelectorAll('select[data-catkind]').forEach((sel) => {
    const box = root.querySelector(`[data-newcat="${sel.name}"]`);
    if (!box) return;
    sel.addEventListener('change', () => { box.hidden = sel.value !== '__new'; if (!box.hidden) box.querySelector('input').focus(); });
  });
}
// The chosen category. A new name is added to the shared list; '' when "new" was chosen with no name.
async function readCatSelect(root, key) {
  const sel = root.querySelector(`select[name="${key}"]`);
  if (sel.value !== '__new') return sel.value;
  const name = root.querySelector(`[name="${key}__new"]`).value.trim();
  if (name) await addCategory(sel.dataset.catkind, name);
  return name;
}

function uploadDocFlow() {
  const canAdd = staffMode() && (!Store.live || !!(Live.user && Live.user.staff)); // the team only, not the family's designer
  openModal({
    title: 'העלאת מסמך',
    body: `
      <label class="field"><span>קובץ</span><input class="input" type="file" id="ud-file"></label>
      <label class="field"><span>שם המסמך</span><input class="input" id="ud-title" placeholder="למשל: חשבונית וילונות"></label>
      <label class="field"><span>קטגוריה</span><select class="input" id="ud-cat">${docCategories().filter((c) => c !== INV_CAT || isJorge()).map((c) => `<option>${esc(c)}</option>`).join('')}${canAdd ? '<option value="__new">+ קטגוריה חדשה…</option>' : ''}</select></label>
      <label class="field" id="ud-new-f" hidden><span>שם הקטגוריה החדשה</span><input class="input" id="ud-new" placeholder="למשל: היתרים"></label>`,
    foot: `<button class="btn btn-primary" id="ud-save">${icon('upload')}העלאה</button>`,
    onOpen(el) {
      // Casa Pueblo's own invoices have their own form, which also links them to the payments they cover.
      el.querySelector('#ud-cat').onchange = (e) => {
        if (e.target.value === INV_CAT) { closeModal(); invoiceForm(); return; }
        const isNew = e.target.value === '__new';
        el.querySelector('#ud-new-f').hidden = !isNew;
        if (isNew) el.querySelector('#ud-new').focus();
      };
      el.querySelector('#ud-save').onclick = async (ev) => {
        const f = el.querySelector('#ud-file').files[0];
        if (Store.live && !f) { el.querySelector('#ud-file').focus(); return toast('צריך לבחור קובץ'); }
        let cat = el.querySelector('#ud-cat').value;
        let newCat = '';
        if (cat === '__new') {
          newCat = el.querySelector('#ud-new').value.trim();
          if (!newCat) { el.querySelector('#ud-new').focus(); return toast('צריך לכתוב שם לקטגוריה'); }
          const same = docCategories().find((c) => c === newCat);
          if (same) newCat = ''; // already exists: just use it
          cat = same || newCat;
        }
        ev.target.disabled = true;
        if (newCat) {
          try { await addDocCategory(newCat); } catch (e) { ev.target.disabled = false; return toast('הקטגוריה לא נשמרה: ' + e.message); }
        }
        let path = '';
        try { path = await storeFile(f); } catch (e) { ev.target.disabled = false; return; }
        const title = el.querySelector('#ud-title').value.trim() || (f && f.name) || 'מסמך חדש';
        const ext = f ? (f.name.split('.').pop() || 'PDF').toUpperCase().slice(0, 4) : 'PDF';
        if (newCat) Store.log(`הוסיף קטגוריית מסמכים: ${newCat}`);
        Store.data.documents.unshift({ id: 'd' + Date.now(), cat, title, date: TODAY, type: ext, size: f ? (f.size / 1048576).toFixed(1) + 'MB' : '—', path });
        // A work order from Casa Pueblo: the family gets a bell notification (invoices notify from their own form).
        if (/^הזמנ(ת|ות) עבודה/.test(cat) && staffMode()) Store.notify(`הזמנת עבודה חדשה מקאסה פואבלו: ${title}. היא נמצאת ב"מסמכים והסכמים"`, 'documents');
        Store.log(`העלה מסמך: ${title}`);
        Store.save();
        closeModal();
        App.render();
        // A new engagement agreement: go straight on to entering its payments.
        if (cat === 'הסכם התקשרות' && isJorge() && typeof paymentPlanEditor === 'function') setTimeout(() => paymentPlanEditor({ fromContract: true }), 0);
        else toast('המסמך נשמר');
      };
    },
  });
}

/* ---------- בעלי מקצוע ---------- */
Pages.pros = (q) => {
  const d = Store.data;
  const term = (q.q || '').trim();
  const list = d.pros.filter((p) => !term || [p.cat, p.name, p.company, p.note].join(' ').includes(term));
  return {
    title: 'בעלי מקצוע',
    html: `
      <div class="page-head"><div><h1>בעלי מקצוע וספקים</h1><p>ספר בעלי המקצוע של הבית, גם שנים אחרי המסירה</p></div>
        <button class="btn btn-accent" id="pro-add">${icon('plus')}הוספת בעל מקצוע</button></div>
      <div class="toolbar"><input class="input search-input" id="pro-q" type="search" placeholder="חיפוש: חשמלאי, נגר, שם ספק…" value="${esc(term)}"></div>
      <div class="grid md-2 lg-3">
        ${list.map((p) => `
          <article class="card pro-card">
            <span class="avatar lg">${initials(p.name)}</span>
            <div class="info">
              <div class="role">${esc(p.cat)}</div>
              <div class="name">${esc(p.name)}</div>
              <div class="co">${esc(p.company)}${p.note ? ` · ${esc(p.note)}` : ''}</div>
              <div class="acts">
                <a class="btn btn-sm btn-primary" href="tel:${p.phone}">${icon('phone')}התקשרות</a>
                <a class="btn btn-sm btn-ghost" href="https://wa.me/972${p.phone.replace(/\D/g, '').replace(/^0/, '')}" target="_blank" rel="noopener">${icon('whatsapp')}וואטסאפ</a>
              </div>
            </div>
          </article>`).join('') || '<div class="empty">לא נמצאו בעלי מקצוע</div>'}
      </div>`,
    mount(root) {
      root.querySelector('#pro-add').onclick = () => ACTIONS.pro();
      const inp = root.querySelector('#pro-q');
      let t;
      inp.oninput = () => { clearTimeout(t); t = setTimeout(() => App.go('pros', { q: inp.value }, true), 250); };
      if (term) { inp.focus(); inp.setSelectionRange(term.length, term.length); }
    },
  };
};

/* ---------- שירות ואחריות ---------- */
// Warranty on purchased products only (A/C, fridge, dishwasher, hob...). Casa Pueblo's own work is not listed here.
// 90 days before the end the family gets an email (supabase/functions/reminders).
function productWarranties(d) {
  return d.materials.filter((m) => m.warrantyUntil).map((m) => ({ m, left: daysBetween(TODAY, m.warrantyUntil) })).sort((a, b) => a.left - b.left);
}
function warrantyPill(left) {
  if (left < 0) return pill('gray', 'הסתיימה');
  if (left <= 90) return pill('yellow', `נשארו ${left} ימים`);
  return pill('green', 'בתוקף');
}

Pages.service = () => {
  const d = Store.data;
  const wr = productWarranties(d);
  return {
    title: 'אחריות',
    html: `
      <div class="page-head"><div><h1>אחריות על מוצרים</h1><p>המוצרים שנרכשו לבית ועד מתי האחריות עליהם. 3 חודשים לפני שהיא מסתיימת נשלח אליכם מייל תזכורת.</p></div></div>
      <article class="card" style="max-width:820px">
        <ul class="rows">
          ${wr.map(({ m, left }) => `<li class="row clickable" data-mat="${m.id}"><div class="main-col"><div class="title">${esc(m.name)}${m.maker ? ` · ${esc(m.maker)}` : ''}</div><div class="sub">אחריות עד ${fmtDate(m.warrantyUntil)}${m.supplier ? ` · ${esc(m.supplier)}` : ''}${m.contactPhone ? ` · ${esc(m.contactName || '')} <span class="ltr">${esc(m.contactPhone)}</span>` : ''}</div></div>
            <div class="end">${warrantyPill(left)}</div></li>`).join('') || '<li class="empty">עוד לא הוזנו מוצרים עם אחריות. מוסיפים "אחריות עד" בפריט בחומרים ובחירות.</li>'}
        </ul>
      </article>`,
    mount(root) { root.querySelectorAll('[data-mat]').forEach((r) => (r.onclick = () => openMaterial(r.dataset.mat))); },
  };
};
/* ---------- משימות ואישורים ---------- */
Pages.tasks = () => {
  const d = Store.data;
  const open = d.tasks.filter((t) => !t.done);
  const done = d.tasks.filter((t) => t.done);
  const row = (t) => `<li>
      <span class="ico ${t.done ? 'green' : t.level}">${icon(t.done ? 'check' : t.type === 'approval' ? 'check' : t.type === 'choice' ? 'materials' : 'info')}</span>
      <div class="txt"><b>${esc(t.title)}</b><span>${esc(t.sub)}</span></div>
      ${t.done ? pill('green', 'בוצע') : `<button class="btn btn-sm ${t.level === 'red' ? 'btn-primary' : 'btn-ghost'}" data-task="${t.id}">${t.type === 'approval' ? 'לאישור' : 'פתיחה'}</button>`}
      ${!t.done && staffMode() && !(t.ref && t.ref.page === 'change') ? `<button class="btn btn-sm btn-quiet" data-cancel-task="${t.id}" title="רק הצוות רואה">ביטול הבקשה</button>` : ''}
    </li>`;
  return {
    title: 'משימות ואישורים',
    html: `
      <div class="page-head"><div><h1>משימות ואישורים</h1><p>מה מחכה להחלטה שלכם</p></div></div>
      <article class="card card-pad"><h3 style="margin-bottom:8px">פתוחות (${open.length})</h3>
        ${open.length ? `<ul class="action-list">${open.map(row).join('')}</ul>` : `<div class="empty">${icon('check')}<div>אין משימות פתוחות. כל הכבוד!</div></div>`}
      </article>
      ${done.length ? `<article class="card card-pad" style="margin-top:14px"><h3 style="margin-bottom:8px">בוצעו</h3><ul class="action-list">${done.map(row).join('')}</ul></article>` : ''}`,
    mount(root) {
      root.querySelectorAll('[data-task]').forEach((b) => (b.onclick = () => openTaskRef(Store.data.tasks.find((t) => t.id === b.dataset.task))));
      root.querySelectorAll('[data-cancel-task]').forEach((b) => (b.onclick = () => cancelApprovalFlow(b.dataset.cancelTask)));
    },
  };
};

/* ---------- סיור מונפש עם חורחה (בראש המדריך לפורטל) ---------- */
// An illustrated Jorge (assets/img/guide/*.webp, made in Gemini 21.12.2026) walks the family through the areas.
// Each step: a pose, a speech bubble and a small mock screen; the mock's .tp-target is what he points at.
// When an area changes, update its step here together with HELP_AREAS below.
const TOUR_IMG = 'assets/img/guide/';
const tourPhone = (ic, title, body) => `<div class="tour-phone"><div class="tp-bar">${icon(ic, 'xs')}<b>${esc(title)}</b></div><div class="tp-body">${body}</div></div>`;
const tourRow = (main, end, target) => `<div class="tp-row${target ? ' tp-target' : ''}"><span>${main}</span>${end}</div>`;
const tourImg = (n, cls = '') => `<img class="${cls}" src="assets/img/${n}.jpg" alt="" loading="lazy">`;
const TOUR_STEPS = [
  { pose: 'wave', title: 'שלום!', text: 'אני חורחה מקאסה פואבלו. בדקה אחת אראה לכם מה יש באזור האישי של הפרויקט שלכם.',
    screen: () => `<div class="tour-phone tp-hello"><img src="assets/img/logo-light.png" alt=""><b>האזור האישי שלכם</b><span>כל מה שקורה בבית, במקום אחד</span></div>` },
  { pose: 'point', page: 'home', title: 'ראשי', text: 'כאן מתחילים: הסיכום השבועי עם תמונות, מה מתבצע בבית עכשיו ומה מחכה לכם.',
    screen: () => tourPhone('home', 'ראשי', `<div class="tp-card tp-target"><small>הסיכום השבועי</small><i class="tp-line" style="width:85%"></i><i class="tp-line" style="width:60%"></i><div class="tp-thumbs">${tourImg('j-22')}${tourImg('j-31')}${tourImg('j-40')}</div></div>
      <div class="tp-chips"><span class="st-chip active">חשמל</span><span class="st-chip active">אינסטלציה</span></div>`) },
  { pose: 'point', page: 'timeline', title: 'שלבי עבודה', text: 'מה הסתיים, מה בביצוע ומה הבא בתור. אנחנו מעדכנים את זה תוך כדי העבודה.',
    screen: () => tourPhone('timeline', 'שלבי עבודה', [['הריסה', 'done', 'הסתיים'], ['חשמל', 'active', 'בביצוע'], ['אינסטלציה', 'active', 'בביצוע'], ['ריצוף', 'future', 'טרם התחיל']]
      .map(([n, k, l], i) => tourRow(n, `<span class="st-chip ${k}">${l}</span>`, i === 1)).join('')) },
  { pose: 'point', page: 'photos', title: 'תמונות ויומן', text: 'תמונות וסרטונים מהשטח, עם הסבר קצר. לחיצה על תמונה מגדילה אותה.',
    screen: () => tourPhone('photos', 'תמונות ויומן', `<div class="tp-grid">${['j-49', 'j-55', 'j-63', 'j-28', 'j-33', 'j-35'].map((n, i) => tourImg(n, i ? '' : 'tp-target')).join('')}</div>`) },
  { pose: 'point', page: 'plans', title: 'תכניות', text: 'התכניות העדכניות תמיד למעלה. גרסאות קודמות נשמרות בצד, כדי שלא תתבלבלו.',
    screen: () => tourPhone('plans', 'תכניות', `<div class="tp-chips"><span class="tp-pill on tp-target">הכי מעודכן</span><span class="tp-pill">גרסאות קודמות</span></div>
      ${['תכנית חשמל', 'תכנית ריצוף', 'תכנית מטבח'].map((n) => tourRow(`${icon('plans', 'xs')} ${n}`, '<small>חדש</small>')).join('')}`) },
  { pose: 'point', page: 'tasks', title: 'משימות ואישורים', text: 'כשצריך החלטה או אישור שלכם, זה מחכה כאן. לוחצים "לאישור", עוברים על הפרטים ומאשרים.',
    screen: () => tourPhone('tasks', 'משימות ואישורים', tourRow('אישור תוספת: נקודת חשמל במטבח', '<span class="tp-btn tp-target">לאישור</span>') + tourRow('בחירת ברז למקלחת', '<span class="tp-btn ghost">פתיחה</span>')) },
  { pose: 'point', page: 'finance', title: 'כספים ותשלומים', text: 'התשלומים לפי ההסכם, מה כבר שולם, התוספות והחשבוניות. הכל פתוח מולכם.',
    screen: () => tourPhone('finance', 'כספים ותשלומים', `<div class="tp-card tp-target"><small>שולמו 4 מתוך 8 תשלומים</small><div class="tp-bar-prog"><i style="width:50%"></i></div></div>
      ${tourRow('תשלום 4', `<span class="st-chip active">שולם</span>`)}${tourRow('תשלום 5', '<small>הבא בתור</small>')}`) },
  { pose: 'point', page: 'documents', title: 'מסמכים והסכמים', text: 'ההסכם, ההיתרים ושאר המסמכים. אפשר לצפות, להוריד ולשלוח.',
    screen: () => tourPhone('documents', 'מסמכים והסכמים', ['הסכם התקשרות', 'היתר בנייה', 'כתב כמויות']
      .map((n, i) => tourRow(`${icon('documents', 'xs')} ${n}`, `<span class="tp-ico${i ? '' : ' tp-target'}">${icon('download', 'xs')}</span>`)).join('')) },
  { pose: 'phone', title: 'טיפ קטן', text: 'הוסיפו את הפורטל למסך הבית בטלפון, וזה יהיה אצלכם כמו אפליקציה. ועל כל חידוש תקבלו התראה בפעמון שלמעלה.',
    screen: () => `<div class="tour-phone tp-home"><div class="tp-apps">${'<i></i>'.repeat(7)}<span class="tp-app tp-target"><img src="assets/icons/icon-192.png" alt=""></span>${'<i></i>'.repeat(4)}</div><small>"הוספה למסך הבית"</small></div>` },
  { pose: 'thumb', title: 'זהו, אתם מוכנים', text: 'בכל שאלה, אני והצוות כאן בשבילכם. שיהיה בהצלחה!',
    screen: () => `<div class="tour-phone tp-hello"><span class="tp-done tp-target">${icon('check')}</span><b>מוכנים להתחיל</b><span>המדריך המלא נמצא כאן למטה</span></div>` },
];
function tourHtml() {
  return `<article class="card tour" id="tour" tabindex="0" aria-roledescription="סיור" aria-label="סיור קצר באזור האישי">
    <div class="tour-stage">
      <div class="tour-main"><div class="tour-bubble" aria-live="polite"></div><div class="tour-screen"></div></div>
      <div class="tour-char"><img alt="חורחה, מקאסה פואבלו"></div>
    </div>
    <div class="tour-nav">
      <button type="button" class="btn btn-ghost btn-sm" data-tour="prev">${icon('back', 'xs')}הקודם</button>
      <div class="tour-dots">${TOUR_STEPS.map((s, i) => `<button type="button" data-dot="${i}" aria-label="${esc(s.title)}"></button>`).join('')}</div>
      <button type="button" class="btn btn-primary btn-sm" data-tour="next">הבא${icon('chevron', 'xs')}</button>
    </div>
  </article>`;
}
// While the tour is open its step is kept in sessionStorage. Leaving it any way (a "לפתוח את..." link, the menu)
// shows a floating button back to the same step, until the tour is finished or the button is closed.
const TOUR_RETURN_KEY = 'casa-tour-return';
function tourReturnPill(app, page) {
  let step = null;
  try { step = sessionStorage.getItem(TOUR_RETURN_KEY); } catch (e) { /* storage blocked */ }
  if (step === null) return;
  if (page === 'help') return;
  const pill = document.createElement('div');
  pill.className = 'tour-return';
  const n = Math.min(Math.max(+step || 0, 0), TOUR_STEPS.length - 1);
  pill.innerHTML = `<a href="#/help?step=${n}"><img src="${TOUR_IMG}avatar.webp" alt=""><span><b>חזרה לסיור עם חורחה</b><small>שלב ${n + 1} מתוך ${TOUR_STEPS.length}: ${esc(TOUR_STEPS[n].title)}</small></span></a><button type="button" aria-label="סגירת הכפתור">${icon('close', 'xs')}</button>`;
  pill.querySelector('button').onclick = () => { try { sessionStorage.removeItem(TOUR_RETURN_KEY); } catch (e) { /* */ } pill.remove(); };
  app.appendChild(pill);
}
function mountTour(root) {
  const el = root.querySelector('#tour');
  if (!el) return;
  // Start at ?step=N, else where the family left the tour in this visit, else at the beginning.
  let saved = null;
  try { saved = sessionStorage.getItem(TOUR_RETURN_KEY); } catch (e) { /* storage blocked */ }
  const q = App.route.q || {};
  const start = Math.min(Math.max(parseInt(q.step != null ? q.step : saved, 10) || 0, 0), TOUR_STEPS.length - 1);
  TOUR_STEPS.forEach((s) => { new Image().src = `${TOUR_IMG}${s.pose}.webp`; });
  const img = el.querySelector('.tour-char img');
  const bubble = el.querySelector('.tour-bubble');
  const screen = el.querySelector('.tour-screen');
  const replay = (node, cls) => { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); };
  let cur = -1;
  const show = (i) => {
    if (i < 0 || i >= TOUR_STEPS.length) return;
    const s = TOUR_STEPS[i];
    const prev = TOUR_STEPS[cur];
    cur = i;
    el.dataset.pose = s.pose;
    if (!prev || prev.pose !== s.pose) { img.src = `${TOUR_IMG}${s.pose}.webp`; replay(img.parentNode, 'enter'); } else replay(img.parentNode, 'nod');
    bubble.innerHTML = `<b>${esc(s.title)}</b><p>${esc(s.text)}</p>${s.page ? `<a href="#/${s.page}">לפתוח את "${esc(s.title)}"</a>` : ''}`;
    // Only a tour in progress earns the way back: not the opening step (a quick look at the guide), not the last.
    try { if (i > 0 && i < TOUR_STEPS.length - 1) sessionStorage.setItem(TOUR_RETURN_KEY, String(i)); else sessionStorage.removeItem(TOUR_RETURN_KEY); } catch (e) { /* storage blocked */ }
    replay(bubble, 'pop');
    screen.innerHTML = s.screen();
    replay(screen, 'slide');
    el.querySelectorAll('[data-dot]').forEach((d, k) => d.classList.toggle('on', k === i));
    el.querySelector('[data-tour="prev"]').disabled = i === 0;
    const next = el.querySelector('[data-tour="next"]');
    next.innerHTML = i === TOUR_STEPS.length - 1 ? `לדף הראשי${icon('chevron', 'xs')}` : `הבא${icon('chevron', 'xs')}`;
  };
  const go = (d) => {
    if (d > 0 && cur === TOUR_STEPS.length - 1) { try { sessionStorage.removeItem(TOUR_RETURN_KEY); } catch (e) { /* */ } location.hash = '#/home'; return; }
    show(cur + d);
  };
  el.querySelector('[data-tour="prev"]').onclick = () => go(-1);
  el.querySelector('[data-tour="next"]').onclick = () => go(1);
  el.querySelectorAll('[data-dot]').forEach((d) => (d.onclick = () => show(+d.dataset.dot)));
  // Right-to-left: the left arrow and a swipe to the right move forward.
  el.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(1); if (e.key === 'ArrowRight') go(-1); });
  let x0 = null;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 45) go(dx > 0 ? 1 : -1);
  });
  show(start);
  if (start) requestAnimationFrame(() => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 140));
}

/* ---------- מדריך לפורטל ---------- */
// For the family, once inside: what is in each area, everyday use, the home-screen icon and a forgotten password.
// The first login is explained in the WhatsApp message they get with the invitation.
const HELP_AREAS = [
  ['home', 'ראשי', 'הסיכום השבועי, השלבים שבביצוע עכשיו ומה מחכה לכם.'],
  ['timeline', 'שלבי עבודה', 'מה מתבצע בבית עכשיו, מה הסתיים ומה הבא בתור. ברשימת כל השלבים, וגם בפס ההתקדמות בדף הראשי, השלבים שהסתיימו מופיעים ראשונים, אחריהם מה שבביצוע, ובסוף מה שעוד לא התחיל.'],
  ['photos', 'תמונות ויומן', 'תמונות מהשטח עם הסבר, לפי תאריך או לפי שלב. לחיצה על תמונה מגדילה אותה.'],
  ['plans', 'תכניות', '"הכי מעודכן" מציג רק את התכניות העדכניות. גרסאות קודמות נשמרות בקטגוריה, תחת "גרסאות קודמות".'],
  ['materials', 'חומרים ובחירות', 'החומרים והמוצרים של הבית, ומה עוד מחכה לבחירה שלכם.'],
  ['tasks', 'משימות ואישורים', 'מה מחכה להחלטה שלכם. לוחצים "לאישור", עוברים על הפרטים ומאשרים. כשאנחנו מעדכנים אתכם על משהו (למשל המתנה להיתר), מאשרים שראיתם בכפתור "מאשר/ת", ואפשר להוסיף הערה לצוות.'],
  ['finance', 'כספים ותשלומים', 'התשלומים לפי ההסכם, מה שולם, השינויים והתוספות והחשבוניות.'],
  ['documents', 'מסמכים והסכמים', 'ההסכם, ההיתרים ושאר המסמכים. אפשר לצפות, להוריד ולשלוח. על כל חשבונית, קבלה או הזמנת עבודה חדשה מאיתנו תקבלו התראה בפעמון, וגם מייל עם המסמך מצורף.'],
  ['project', 'הפרויקט שלי', 'פרטי הפרויקט ואנשי הקשר.'],
  ['pros', 'בעלי מקצוע', 'בעלי המקצוע בפרויקט, עם טלפון ווואטסאפ.'],
  ['service', 'אחריות', 'האחריות על העבודות והמוצרים, ופנייה לשירות.'],
];
// The animated tour opens the guide (approved by Jorge 21.12.2026). #/help?step=N starts at step N.
Pages.help = () => ({
  title: 'מדריך לפורטל',
  html: `
    <div class="page-head"><div><h1>מדריך לפורטל</h1><p>כל מה שצריך כדי להשתמש באזור האישי של הפרויקט</p></div></div>
    ${tourHtml()}
    <div class="help">
      <article class="card card-pad help-wide">
        <h3>מה יש בכל אזור</h3>
        <ul class="help-areas">${HELP_AREAS.map(([p, t, x]) => `<li><a href="#/${p}">${esc(t)}</a><span>${esc(x)}</span></li>`).join('')}</ul>
      </article>
      <article class="card card-pad">
        <h3>ביום־יום</h3>
        <ul class="help-list">
          <li>בכל שבוע עולה <b>סיכום שבועי</b> עם תמונות, ותקבלו עליו הודעה בוואטסאפ.</li>
          <li>הפעמון למעלה מראה <b>התראות</b>: תכנית חדשה, בקשת אישור, עדכון, חשבונית, קבלה או הזמנת עבודה חדשה.</li>
          <li>הזכוכית המגדלת היא <b>חיפוש</b> בכל הפורטל: תכנית, חומר, מסמך או בעל מקצוע.</li>
          <li>אפשר לעבור בין <b>טאבים למעלה</b> ל<b>תפריט צד</b> בכפתור שליד הפעמון.</li>
        </ul>
      </article>
      <article class="card card-pad">
        <h3>רקע בהיר או כהה</h3>
        <p>הפורטל נפתח בכחול של קאסה פואבלו. מי שנוח לו יותר לקרוא על רקע בהיר לוחץ על <b>כפתור השמש</b> ${icon('sun', 'xs')} שליד הפעמון, למעלה. כדי לחזור לכחול לוחצים על <b>כפתור הירח</b> ${icon('moon', 'xs')} באותו מקום.</p>
        <p class="help-note">הבחירה נשמרת בחשבון שלכם, אז היא תחכה לכם גם בכניסה הבאה וגם בטלפון. היא משנה רק את התצוגה שלכם, לא אצל בני משפחה אחרים.</p>
      </article>
      <article class="card card-pad">
        <h3>אייקון במסך הבית</h3>
        <p><b>אייפון ואייפד:</b> פותחים את הפורטל ב־Safari, לוחצים על כפתור השיתוף (ריבוע עם חץ למעלה), ואז "הוספה למסך הבית".</p>
        <p><b>אנדרואיד:</b> פותחים את הפורטל ב־Chrome, לוחצים על שלוש הנקודות למעלה, ואז "הוספה למסך הבית" או "התקנת אפליקציה".</p>
        <p class="help-note">באייפון, מהאייקון שבמסך הבית נכנסים עם המייל והסיסמה. קישור מהמייל תמיד נפתח בדפדפן.</p>
      </article>
      <article class="card card-pad">
        <h3>שכחתם סיסמה?</h3>
        <p>במסך הכניסה מזינים את המייל ולוחצים "שליחת קישור כניסה למייל". אחרי הכניסה בוחרים סיסמה חדשה בכפתור המפתח שבראש המסך.</p>
        <h3 style="margin-top:16px">שאלות?</h3>
        <p style="margin-bottom:0">פונים אלינו, לחורחה או לצוות קאסה פואבלו, בטלפון או בוואטסאפ.</p>
      </article>
    </div>`,
  mount(root) { mountTour(root); },
});

/* ---------- התראות ---------- */
Pages.notifications = () => {
  const d = Store.data;
  const html = `
    <div class="page-head"><div><h1>התראות</h1></div><button class="btn btn-ghost btn-sm" id="nt-all">סימון הכול כנקרא</button></div>
    <div class="card">
      ${d.notifications.map((n) => `<a class="notif ${n.read ? 'read' : 'unread'}" href="#/${n.link}" data-n="${n.id}" style="text-decoration:none;color:inherit">
        <span class="dot"></span><div><div class="t">${esc(n.text)}</div><div class="w">${fmtWhen(n.when)}</div></div></a>`).join('')}
    </div>
    <p class="small muted">בהמשך אפשר לשלוח את ההתראות גם במייל, ב-SMS ובוואטסאפ.</p>`;
  return {
    title: 'התראות',
    html,
    mount(root) {
      root.querySelector('#nt-all').onclick = () => { d.notifications.forEach((n) => (n.read = true)); Store.save(); App.render(); };
      root.querySelectorAll('[data-n]').forEach((a) => (a.onclick = () => { d.notifications.find((n) => n.id === a.dataset.n).read = true; Store.save(); }));
    },
  };
};
