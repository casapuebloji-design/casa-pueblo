/* מיילים ללקוחות (Back Office, Jorge only, real system only).
   For every new Casa Pueblo invoice, receipt or work order (the same documents that ring the bell, whether uploaded here or
   imported from Caspit) the family gets an email from ji@casa-pueblo.co.il with the PDF attached and a link to the portal,
   with a hidden copy to Jorge. Sent through Resend by the "doc-mail" edge function. The Resend key is kept encrypted on the
   server and never comes back to the browser. Nothing is sent until Jorge turns sending on. */

const DocMail = {
  st: null,
  loading: false,
  async call(action, extra = {}) {
    const { data, error } = await Live.sb.functions.invoke('doc-mail', { body: { action, ...extra } });
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* not JSON */ }
      throw new Error(msg);
    }
    if (data && data.error) throw new Error(data.error);
    if (data && 'key_set' in data) this.st = data;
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

const MAIL_STATUS = { sent: ['green', 'נשלח'], pending: ['blue', 'ממתין'], sending: ['blue', 'נשלח עכשיו'], failed: ['red', 'לא נשלח'], skipped: ['gray', 'לא נשלח'] };

function mailStepsCard(st) {
  const step = (ok, title, sub) => `<li class="row"><span class="file-ico" style="color:${ok ? '#2f7d4f' : '#9aa3af'}">${icon(ok ? 'check' : 'clock')}</span>
    <div class="main-col"><div class="title">${title}</div><div class="sub">${sub}</div></div></li>`;
  return `<article class="card" style="margin-bottom:14px"><div class="card-pad" style="padding-bottom:6px"><h3 style="margin:0">ההגדרה, שלב אחר שלב</h3></div>
    <ul class="rows">
      ${step(st.key_set, 'מפתח של Resend', st.key_set ? `נשמר${st.key_set_at ? ' ב־' + caspitWhen(st.key_set_at) : ''}. אפשר להחליף אותו למטה.` : 'עוד לא נשמר. ההסבר למטה.')}
      ${step(st.last_test_ok === true, 'מייל בדיקה אליך', st.last_test_ok === true ? `הגיע מ־Resend בהצלחה (${caspitWhen(st.last_test_at)}). כדאי לבדוק שהוא נראה טוב בתיבה שלך.` : st.last_test_ok === false ? 'הניסיון האחרון לא הצליח. הסיבה מופיעה למעלה באדום.' : 'שולחים אחרי שהמפתח נשמר והדומיין מאומת ב־Resend.')}
      ${step(st.enabled, 'שליחה ללקוחות', st.enabled ? `פעילה מ־${caspitWhen(st.enabled_at)}. כל חשבונית, קבלה או הזמנת עבודה חדשה נשלחת למשפחה במייל.` : 'כבויה. מסמכים שעולים עכשיו לא יישלחו גם אחרי ההפעלה, רק מה שעולה מרגע ההפעלה.')}
    </ul>
    <div class="card-pad" style="padding-top:8px;display:flex;gap:8px;flex-wrap:wrap">
      ${st.key_set ? `<button class="btn btn-sm btn-ghost" id="ml-test">${icon('send')}שליחת מייל בדיקה אליי</button>` : ''}
      ${st.key_set ? (st.enabled ? `<button class="btn btn-sm btn-ghost" id="ml-off">כיבוי השליחה</button>` : `<button class="btn btn-sm btn-primary" id="ml-on">${icon('check')}הפעלת השליחה ללקוחות</button>`) : ''}
    </div></article>`;
}

function mailKeyCard(st) {
  return `<article class="card card-pad" style="margin-bottom:14px">
    <h3 style="margin-top:0">${st.key_set ? 'החלפת המפתח של Resend' : 'המפתח של Resend'}</h3>
    <ol class="ink-2" style="margin-top:0;padding-inline-start:20px">
      <li>נכנסים ל־resend.com, ובתפריט בוחרים <b>API Keys</b> ואז <b>Create API Key</b>.</li>
      <li>שם: <bdi>portal</bdi>. הרשאה (Permission): <b>Sending access</b>. דומיין: <bdi>casa-pueblo.co.il</bdi>.</li>
      <li>מעתיקים את המפתח שמופיע (מתחיל ב־<bdi>re_</bdi>) ומדביקים כאן. Resend מציג אותו פעם אחת בלבד.</li>
    </ol>
    <p class="small muted">המפתח נשמר מוצפן בשרת ולא מוצג שוב, גם לא כאן. לא שולחים אותו במייל או בווטסאפ.</p>
    <form id="ml-form" autocomplete="off" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <input class="input" id="ml-key" type="password" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" placeholder="re_..." style="flex:1;min-width:220px">
      <button class="btn btn-primary" id="ml-save" type="submit">${icon('key')}שמירה</button>
    </form>
    <span class="pp-err" id="ml-err" role="alert"></span>
  </article>`;
}

function mailWhoCard(st) {
  const rows = (st.projects || []).map((p) => `<li class="row"><div class="main-col"><div class="title">${esc(p.name)}</div>
    <div class="sub">${p.recipients.length ? 'יקבלו: ' + p.recipients.map((e) => `<bdi>${esc(e)}</bdi>`).join(', ') : 'אין למי לשלוח: אף אחד מהמשפחה עוד לא הוזמן לפרויקט'}</div></div></li>`).join('');
  return `<article class="card" style="margin-bottom:14px"><div class="card-pad" style="padding-bottom:6px"><h3 style="margin:0">מי מקבל</h3>
    <p class="small muted" style="margin:6px 0 0">בני המשפחה שהוזמנו לכל פרויקט. אתה מקבל עותק נסתר של כל מייל, ותשובה של הלקוח מגיעה אליך ל־<bdi>ji@casa-pueblo.co.il</bdi>.</p></div>
    <ul class="rows">${rows || '<li class="row"><div class="main-col muted">אין פרויקטים פעילים</div></li>'}</ul></article>`;
}

function mailRecentCard(st) {
  const names = Object.fromEntries((st.projects || []).map((p) => [p.project_id || p.id, p.name]));
  const rec = st.recent || [];
  return `<article class="card"><div class="card-pad" style="padding-bottom:6px"><h3 style="margin:0">מיילים אחרונים</h3></div>
    <ul class="rows">${rec.length ? rec.map((m) => {
      const [lv, tx] = MAIL_STATUS[m.status] || ['gray', m.status];
      return `<li class="row"><span class="file-ico">${icon('mail')}</span><div class="main-col">
        <div class="title">${esc(m.title || 'מסמך')} ${pill(lv, tx)}</div>
        <div class="sub">${esc(names[m.project_id] || '')} · ${caspitWhen(m.sent_at || m.created_at)}${m.status === 'sent' && m.recipients ? ' · אל ' + m.recipients.map((e) => `<bdi>${esc(e)}</bdi>`).join(', ') : ''}</div>
        ${m.error ? `<div class="small" style="color:${m.status === 'sent' || m.status === 'skipped' ? '#6b7280' : '#b02d2d'}">${esc(m.error)}</div>` : ''}</div>
        ${['failed', 'skipped'].includes(m.status) && st.enabled ? `<div class="end"><button class="btn btn-sm btn-ghost" data-mlretry="${m.id}">שליחה</button></div>` : ''}</li>`;
    }).join('') : '<li class="row"><div class="main-col muted">עוד לא נשלחו מיילים.</div></li>'}</ul></article>`;
}

Pages['bo-mail'] = () => {
  const head = (p) => `<div class="page-head"><div><h1>מיילים ללקוחות</h1><p>${p}</p></div></div>`;
  const intro = 'על כל חשבונית, קבלה או הזמנת עבודה חדשה, מהפורטל או מכספית, המשפחה מקבלת מייל ממך עם המסמך מצורף וקישור לפורטל.';
  if (!isJorge()) return { title: 'מיילים ללקוחות', html: head('ההגדרה פתוחה רק לחורחה.'), mount() {} };
  if (!Store.live) return { title: 'מיילים ללקוחות', html: head(intro) + '<div class="empty">המיילים ללקוחות פועלים במערכת האמיתית.</div>', mount() {} };
  const st = DocMail.st;
  if (!st) return { title: 'מיילים ללקוחות', html: head('טוען…'), mount() { DocMail.load().then(() => App.route.page === 'bo-mail' && App.render()); } };
  if (st.error) return { title: 'מיילים ללקוחות', html: head(intro) + `<div class="empty">לא הצלחתי לטעון את ההגדרות: ${esc(st.error)} <button class="btn btn-sm btn-ghost" id="ml-retry">ניסיון נוסף</button></div>`,
    mount(root) { root.querySelector('#ml-retry').onclick = () => { DocMail.st = null; App.render(); }; } };
  return {
    title: 'מיילים ללקוחות',
    html: head(intro)
      + (st.last_error ? `<p class="small" style="color:#b02d2d;margin:-6px 0 14px">${icon('alert')} ${esc(st.last_error)}</p>` : '')
      + mailStepsCard(st) + mailKeyCard(st) + mailWhoCard(st) + mailRecentCard(st),
    mount(root) {
      const busy = (b, t) => { b.disabled = true; b.textContent = t; };
      const form = root.querySelector('#ml-form');
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const err = root.querySelector('#ml-err');
        const key = root.querySelector('#ml-key').value.trim();
        if (!key) { err.textContent = 'צריך להדביק את המפתח.'; return; }
        busy(root.querySelector('#ml-save'), 'שומר…');
        try { await DocMail.call('set_key', { key }); toast('המפתח נשמר'); App.render(); }
        catch (e) { err.textContent = e.message; root.querySelector('#ml-save').disabled = false; root.querySelector('#ml-save').innerHTML = `${icon('key')}שמירה`; }
      };
      const test = root.querySelector('#ml-test');
      if (test) test.onclick = async () => {
        busy(test, 'שולח…');
        try { await DocMail.call('test'); toast('מייל בדיקה נשלח ל־ji@casa-pueblo.co.il'); } catch (e) { toast('הבדיקה לא הצליחה'); DocMail.st = null; await DocMail.load(); }
        App.render();
      };
      const on = root.querySelector('#ml-on');
      if (on) on.onclick = async () => {
        if (st.last_test_ok !== true && !confirm('עוד לא נשלח מייל בדיקה שהצליח. להפעיל בכל זאת?')) return;
        busy(on, 'מפעיל…');
        try { await DocMail.call('enable'); toast('השליחה ללקוחות פעילה'); } catch (e) { toast('לא הצלחתי להפעיל: ' + e.message); }
        App.render();
      };
      const off = root.querySelector('#ml-off');
      if (off) off.onclick = async () => {
        if (!confirm('לכבות את המיילים ללקוחות? מסמכים שיעלו בזמן שהשליחה כבויה לא יישלחו גם אחרי שתפעיל שוב. ההתראות בפעמון ממשיכות כרגיל.')) return;
        try { await DocMail.call('disable'); toast('השליחה כובתה'); } catch (e) { toast('לא הצלחתי לכבות: ' + e.message); }
        App.render();
      };
      root.querySelectorAll('[data-mlretry]').forEach((b) => (b.onclick = async () => {
        busy(b, 'שולח…');
        try { const r = await DocMail.call('retry', { id: Number(b.dataset.mlretry) }); toast(r.result && r.result.sent ? 'נשלח' : 'לא נשלח. הסיבה מופיעה ברשימה'); }
        catch (e) { toast('לא הצלחתי לשלוח: ' + e.message); }
        App.render();
      }));
    },
  };
};
