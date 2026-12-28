/* כספית בענן → the portal (Back Office, Jorge only, real system only).
   Jorge connects his Caspit account once and links each project to its Caspit customer. Every hour the "caspit" edge function
   brings in that customer's new invoices, receipts and work orders: the PDF goes to the project's documents and the family
   gets a bell notification. The Caspit password is kept encrypted on the server and is never sent back to the browser. */

const CASPIT_KINDS = { 1: 'חשבונית מס', 2: 'קבלה', 7: 'חשבונית מס קבלה', 14: 'הזמנת עבודה' };

const Caspit = {
  st: null,         // status from the server (connected, user, last sync, links, recent imports)
  customers: null,  // Caspit customers, loaded when Jorge opens the picker
  loading: false,
  async call(action, extra = {}) {
    const { data, error } = await Live.sb.functions.invoke('caspit', { body: { action, ...extra } });
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* not JSON */ }
      throw new Error(msg);
    }
    if (data && data.error) throw new Error(data.error);
    if (data && 'connected' in data) this.st = data;
    return data;
  },
  // A page that is still loading calls load() on every render. While a load is running, hand back the same promise,
  // so the page waits for it instead of re-rendering in an endless loop (the browser froze on refresh, 28.12.2026).
  load() { if (!this._p) this._p = this._load().finally(() => { this._p = null; }); return this._p; },
  async _load() {
    if (this.loading) return;
    this.loading = true;
    try { await this.call('status'); } catch (e) { this.st = { error: e.message }; } finally { this.loading = false; }
  },
};

function caspitWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${fmtDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const caspitNo = (n) => String(n || '').replace(/^\d+\//, '');

function caspitConnectCard(st) {
  return `<article class="card card-pad" style="margin-bottom:14px">
    <h3 style="margin-top:0">חיבור לכספית</h3>
    ${st && st.last_error ? `<p class="small" style="color:#b02d2d;margin-top:0">${icon('alert')} ${esc(st.last_error)}</p>` : ''}
    <p class="ink-2" style="margin-top:0">מקלידים את פרטי הכניסה לכספית פעם אחת. הם נשמרים מוצפנים בשרת ולא מוצגים שוב, גם לא כאן. המשתמש צריך להיות "מנהל חשבון" בכספית. שימו לב: אחרי כמה ניסיונות עם סיסמה שגויה כספית נועלת את המשתמש, אז כדאי לבדוק את הפרטים לפני כל ניסיון.</p>
    <form id="cs-form" autocomplete="off">
      <div class="form-grid two">
        <label class="field"><span>שם משתמש בכספית</span><input class="input" id="cs-user" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr"></label>
        <label class="field"><span>סיסמה</span><span style="display:flex;gap:6px;align-items:center"><input class="input" id="cs-pwd" type="password" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" style="flex:1;min-width:0"><button class="btn btn-sm btn-ghost" type="button" id="cs-eye" aria-pressed="false">${icon('eye')}הצגה</button></span></label>
        <label class="field"><span>מספר עוסק (לא חובה)</span><input class="input" id="cs-osek" inputmode="numeric" autocomplete="off" dir="ltr"></label>
      </div>
      <button class="btn btn-primary" id="cs-connect" type="submit">${icon('link')}חיבור</button>
      <span class="pp-err" id="cs-err" role="alert"></span>
    </form>
  </article>`;
}

function caspitStatusCard(st) {
  const last = st.last_sync_at ? `בדיקה אחרונה: ${caspitWhen(st.last_sync_at)}` : 'עוד לא הייתה בדיקה';
  return `<article class="card card-pad" style="margin-bottom:14px">
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;justify-content:space-between">
      <div><span class="pill green">מחובר</span> <span class="ink-2">משתמש <bdi>${esc(st.caspit_user || '')}</bdi>${st.osek ? ` · עוסק <bdi>${esc(st.osek)}</bdi>` : ''}</span>
        <div class="small muted" style="margin-top:6px">${last}. הפורטל בודק בכספית פעם בשעה.</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-primary" id="cs-sync">${icon('download')}בדיקה עכשיו</button><button class="btn btn-sm btn-ghost" id="cs-off">ניתוק</button></div>
    </div>
    ${st.last_error ? `<p class="small" style="color:#b02d2d;margin:10px 0 0">${icon('alert')} הבדיקה האחרונה נתקלה בבעיה: ${esc(st.last_error)}</p>` : ''}
  </article>`;
}

function caspitProjectsCard(st) {
  const links = Object.fromEntries((st.links || []).map((l) => [l.project_id, l]));
  const rows = (Live.rows || []).map((r) => {
    const l = links[r.id];
    return `<li class="row"><div class="main-col"><div class="title">${esc(r.name)}</div>
      <div class="sub">${l ? `לקוח בכספית: <b><bdi>${esc(l.customer_name || l.customer_id)}</bdi></b> · משויך מ-${caspitWhen(l.linked_at)}` : 'לא משויך: מסמכים מכספית לא יעלו לפרויקט הזה'}</div></div>
      <div class="end"><button class="btn btn-sm ${l ? 'btn-ghost' : 'btn-primary'}" data-cslink="${esc(r.id)}">${icon('link')}${l ? 'החלפה' : 'שיוך לקוח'}</button>${l ? `<button class="btn btn-sm btn-ghost" data-csunlink="${esc(r.id)}">ביטול שיוך</button>` : ''}</div></li>`;
  }).join('');
  return `<article class="card" style="margin-bottom:14px"><div class="card-pad" style="padding-bottom:6px"><h3 style="margin:0">פרויקטים ולקוחות בכספית</h3>
    <p class="small muted" style="margin:6px 0 0">בשיוך, המסמכים שכבר קיימים בכספית ללקוח לא עולים. מעכשיו כל חשבונית, קבלה או הזמנת עבודה חדשה שתפיק לו עולה לפורטל, והלקוח מקבל התראה בפעמון (ומייל, אם השליחה פעילה ב"מיילים ללקוחות").</p></div>
    <ul class="rows">${rows || '<li class="row"><div class="main-col muted">אין פרויקטים פעילים</div></li>'}</ul></article>`;
}

function caspitRecentCard(st) {
  const names = Object.fromEntries((Live.rows || []).map((r) => [r.id, r.name]));
  const rec = st.recent || [];
  return `<article class="card"><div class="card-pad" style="padding-bottom:6px"><h3 style="margin:0">עלו לאחרונה מכספית</h3></div>
    <ul class="rows">${rec.length ? rec.map((d) => `<li class="row"><span class="file-ico">${icon('receipt')}</span><div class="main-col">
      <div class="title">${esc(CASPIT_KINDS[d.trx_type] || 'מסמך')} ${esc(caspitNo(d.number))}</div>
      <div class="sub">${esc(names[d.project_id] || '')} · ${fmtDate(d.doc_date)} · עלה ${caspitWhen(d.created_at)}</div></div>
      <div class="end num">${d.total != null ? ils(Number(d.total)) : ''}</div></li>`).join('')
      : '<li class="row"><div class="main-col muted">עוד לא עלו מסמכים. אחרי השיוך, המסמך הבא שתפיק בכספית יופיע כאן.</div></li>'}</ul></article>`;
}

function openCaspitPicker(pid) {
  const proj = (Live.rows || []).find((r) => r.id === pid);
  openModal({
    title: `שיוך לקוח: ${proj ? proj.name : ''}`,
    body: `<p class="ink-2" style="margin-top:0">בוחרים את הלקוח של הפרויקט הזה ברשימת הלקוחות בכספית.</p>
      <input class="input search-input" type="search" id="cp-q" placeholder="חיפוש לפי שם, עיר או מספר לקוח">
      <ul class="rows" id="cp-list" style="max-height:52vh;overflow:auto;margin-top:10px"><li class="row"><div class="main-col muted">טוען את הלקוחות מכספית…</div></li></ul>`,
    onOpen(el) {
      const list = el.querySelector('#cp-list');
      const q = el.querySelector('#cp-q');
      const draw = () => {
        const all = Caspit.customers || [];
        const t = q.value.trim();
        const hits = all.filter((c) => !t || [c.name, c.contact, c.city, c.number].join(' ').includes(t));
        list.innerHTML = hits.slice(0, 60).map((c) => `<li class="row"><div class="main-col"><div class="title"><bdi>${esc(c.name)}</bdi></div>
          <div class="sub">${[c.contact, c.city, c.number ? `לקוח ${c.number}` : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
          <div class="end"><button class="btn btn-sm btn-primary" data-cpick="${esc(c.id)}">בחירה</button></div></li>`).join('')
          + (hits.length > 60 ? `<li class="row"><div class="main-col small muted">ועוד ${hits.length - 60}. כדאי לחדד את החיפוש.</div></li>` : '')
          || '<li class="row"><div class="main-col muted">לא נמצא לקוח בשם הזה</div></li>';
        list.querySelectorAll('[data-cpick]').forEach((b) => (b.onclick = async () => {
          const c = all.find((x) => x.id === b.dataset.cpick);
          list.querySelectorAll('button').forEach((x) => (x.disabled = true));
          b.textContent = 'משייך…';
          try {
            const r = await Caspit.call('link', { project_id: pid, customer_id: c.id, customer_name: c.name });
            closeModal();
            App.render();
            toast(`שויך ל${c.name}. ${r.baseline ? `${r.baseline} מסמכים קיימים לא יעלו. ` : ''}מעכשיו כל מסמך חדש יעלה לבד.`);
          } catch (e) { toast('השיוך לא הצליח: ' + e.message); draw(); }
        }));
      };
      q.oninput = draw;
      if (Caspit.customers) { draw(); q.focus(); return; }
      Caspit.call('customers').then((r) => { Caspit.customers = r.customers || []; draw(); q.focus(); })
        .catch((e) => { list.innerHTML = `<li class="row"><div class="main-col" style="color:#b02d2d">לא הצלחתי לטעון את הלקוחות: ${esc(e.message)}</div></li>`; });
    },
  });
}

Pages['bo-caspit'] = () => {
  const head = (p) => `<div class="page-head"><div><h1>כספית</h1><p>${p}</p></div></div>`;
  const intro = 'חשבוניות, קבלות והזמנות עבודה שאתה מפיק בכספית בענן עולות לבד לפורטל של הלקוח, והוא מקבל התראה בפעמון.';
  if (!isJorge()) return { title: 'כספית', html: head('החיבור לכספית פתוח רק לחורחה.'), mount() {} };
  if (!Store.live) return { title: 'כספית', html: head(intro) + '<div class="empty">החיבור לכספית פועל במערכת האמיתית.</div>', mount() {} };
  const st = Caspit.st;
  if (!st) return { title: 'כספית', html: head('טוען…'), mount() { Caspit.load().then(() => App.route.page === 'bo-caspit' && App.render()); } };
  if (st.error) return { title: 'כספית', html: head(intro) + `<div class="empty">לא הצלחתי לטעון את מצב החיבור: ${esc(st.error)} <button class="btn btn-sm btn-ghost" id="cs-retry">ניסיון נוסף</button></div>`,
    mount(root) { root.querySelector('#cs-retry').onclick = () => { Caspit.st = null; App.render(); }; } };
  return {
    title: 'כספית',
    html: head(intro) + (st.connected ? caspitStatusCard(st) + caspitProjectsCard(st) + caspitRecentCard(st) : caspitConnectCard(st)),
    mount(root) {
      const eye = root.querySelector('#cs-eye');
      if (eye) eye.onclick = () => {
        const pw = root.querySelector('#cs-pwd');
        const show = pw.type === 'password';
        pw.type = show ? 'text' : 'password';
        eye.setAttribute('aria-pressed', String(show));
        eye.innerHTML = `${icon('eye')}${show ? 'הסתרה' : 'הצגה'}`;
      };
      const form = root.querySelector('#cs-form');
      if (form) form.onsubmit = async (ev) => {
        ev.preventDefault();
        const err = root.querySelector('#cs-err');
        const btn = root.querySelector('#cs-connect');
        const user = root.querySelector('#cs-user').value.trim(), pwd = root.querySelector('#cs-pwd').value, osek = root.querySelector('#cs-osek').value.trim();
        if (!user || !pwd) { err.textContent = 'צריך למלא שם משתמש וסיסמה.'; return; }
        btn.disabled = true; err.textContent = 'בודק מול כספית…';
        try { await Caspit.call('connect', { user, pwd, osek }); toast('כספית מחוברת'); App.render(); }
        catch (e) { err.textContent = e.message; btn.disabled = false; }
      };
      const sync = root.querySelector('#cs-sync');
      if (sync) sync.onclick = async () => {
        sync.disabled = true; sync.textContent = 'בודק…';
        try {
          const r = await Caspit.call('sync');
          const n = (r.result && r.result.imported) || 0;
          toast(n ? (n === 1 ? 'עלה מסמך חדש אחד מכספית' : `עלו ${n} מסמכים חדשים מכספית`) : 'אין מסמכים חדשים בכספית');
          if (n && Store.data) await Live.open(Store.data.project.id); // the open project may have just changed on the server
        } catch (e) { toast('הבדיקה לא הצליחה: ' + e.message); }
        App.render();
      };
      const off = root.querySelector('#cs-off');
      if (off) off.onclick = async () => {
        if (!confirm('לנתק את החיבור לכספית? מסמכים חדשים לא יעלו לפורטל עד שתתחבר שוב. השיוכים של הפרויקטים נשמרים.')) return;
        try { await Caspit.call('disconnect'); toast('החיבור לכספית נותק'); } catch (e) { toast('הניתוק לא הצליח: ' + e.message); }
        App.render();
      };
      root.querySelectorAll('[data-cslink]').forEach((b) => (b.onclick = () => openCaspitPicker(b.dataset.cslink)));
      root.querySelectorAll('[data-csunlink]').forEach((b) => (b.onclick = async () => {
        const p = (Live.rows || []).find((r) => r.id === b.dataset.csunlink);
        if (!confirm(`לבטל את השיוך של ${p ? p.name : 'הפרויקט'}? מסמכים חדשים מכספית לא יעלו אליו. מה שכבר עלה נשאר.`)) return;
        try { await Caspit.call('unlink', { project_id: b.dataset.csunlink }); toast('השיוך בוטל'); } catch (e) { toast('לא הצלחתי לבטל: ' + e.message); }
        App.render();
      }));
    },
  };
};
