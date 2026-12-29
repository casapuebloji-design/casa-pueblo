/* App shell: login, navigation, routing, global search. */

// The client areas in reading order, grouped by topic (NAV_GROUPS names the group that starts at each area).
const CLIENT_NAV = [
  ['home', 'home', 'ראשי'],
  ['timeline', 'timeline', 'שלבי עבודה'],
  ['photos', 'photos', 'תמונות ויומן'],
  ['plans', 'plans', 'תכניות'],
  ['materials', 'materials', 'חומרים ובחירות'],
  ['tasks', 'tasks', 'משימות ואישורים'],
  ['todo', 'check', 'המטלות שלי'],
  ['finance', 'finance', 'כספים ותשלומים'],
  ['documents', 'documents', 'מסמכים והסכמים'],
  ['project', 'project', 'הפרויקט שלי'],
  ['pros', 'pros', 'בעלי מקצוע'],
  ['service', 'service', 'אחריות'],
];
const NAV_GROUPS = { timeline: 'מה קורה בשטח', plans: 'תכנון ובחירות', tasks: 'לטיפולכם', finance: 'כסף ומסמכים', project: 'הפרויקט והצוות' };
const CLIENT_EXTRA = [['help', 'info', 'מדריך לפורטל'], ['notifications', 'bell', 'התראות']];
const CLIENT_TABS = [['home', 'home', 'ראשי'], ['plans', 'plans', 'תכניות'], ['photos', 'photos', 'תמונות'], ['finance', 'finance', 'כספים']];

const STAFF_NAV = [
  ['bo-home', 'grid', 'כל הפרויקטים'],
  ['bo-leads', 'list', 'על הפרק'],
  ['bo-project', 'building', 'בית אברהמי'],
  ['bo-weekly', 'send', 'סיכום שבועי'],
  ['bo-office', 'documents', 'מסמכי המשרד'],
  ['bo-quotes', 'edit', 'הצעות מחיר'],
  ['bo-caspit', 'receipt', 'כספית'],
  ['bo-mail', 'mail', 'מיילים ללקוחות'],
  ['bo-new', 'plus', 'פרויקט חדש'],
  ['bo-perms', 'key', 'הרשאות'],
  ['bo-audit', 'history', 'יומן פעילות'],
];

const App = {
  route: { page: 'home', q: {} },

  parse() {
    const h = location.hash.replace(/^#\/?/, '');
    const [page, qs] = h.split('?');
    const q = {};
    new URLSearchParams(qs || '').forEach((v, k) => (q[k] = v));
    return { page: page || '', q };
  },

  go(page, q = {}, replace = false) {
    const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null)).toString();
    const h = `#/${page}${qs ? '?' + qs : ''}`;
    if (location.hash === h) return this.render();
    if (replace) { history.replaceState(null, '', h); this.render(); } else location.hash = h;
  },

  isStaffView() { return Store.session && Store.session.role === 'staff' && Store.session.view !== 'client'; },

  render() {
    Tip.hide();
    const app = document.getElementById('app');
    if (!Store.session) { document.body.className = 'theme-navy'; app.innerHTML = Store.live ? liveLoginView() : loginView(); (Store.live ? mountLiveLogin : mountLogin)(app); return; }
    if (Store.live && Store.session.role === 'media') { MediaApp.render(app); return; }
    if (Store.live && !Store.data) { document.body.className = 'theme-navy'; app.innerHTML = noProjectView(); app.querySelector('#np-out').onclick = logout; return; }
    STAFF_NAV.find((n) => n[0] === 'bo-project')[2] = Store.data.project.name || 'הפרויקט';

    const r = this.parse();
    const staff = this.isStaffView();
    document.body.className = (staff ? '' : clientTheme() === 'light' ? 'theme-light' : 'theme-navy') + (window.CASA_SHOWCASE ? ' showcase' : '');
    const allowed = staff ? STAFF_NAV.map((n) => n[0]) : [...CLIENT_NAV, ...CLIENT_EXTRA].map((n) => n[0]);
    let page = r.page;
    if (!allowed.includes(page) || !Pages[page]) page = staff ? 'bo-home' : 'home';
    this.route = { page, q: r.q };

    const view = Pages[page](r.q);
    document.title = `${view.title} · CASA | הבית שלי`;
    const restoreFocus = document.activeElement && document.activeElement.id;
    app.innerHTML = (window.CASA_SHOWCASE ? showcaseBar() : '') + shellView(page, view, staff);
    const main = app.querySelector('.main');
    view.mount(main);
    bindShell(app);
    tourReturnPill(app, page);
    bindNavTabs(app, this._lastPage !== page);
    if (this._lastPage !== page) { window.scrollTo(0, 0); this._lastPage = page; }
    else if (restoreFocus && !main.contains(document.activeElement)) {
      const el = document.getElementById(restoreFocus);
      if (el && el.tagName === 'INPUT' && el.type === 'search') { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }
  },
};

/* ---------- login ---------- */
function loginView() {
  return `
  <div class="login">
    <div class="login-visual" role="img" aria-label="משפחה בחצר של בית פרטי: ילדים משחקים על הדשא וההורים יושבים מתחת לפרגולה">
      <div class="quote"><div class="serif">כל הבית. כל הפרויקט. במקום אחד.</div><p>הבית שלכם, המקצוענות שלנו.</p></div>
    </div>
    <div class="login-panel">
      <form class="login-box" id="login" novalidate>
        ${wordmark('lg')}
        <h1>הבית שלי</h1>
        <p class="lede">כניסה לאזור האישי של הפרויקט שלכם</p>
        <div class="seg" role="group" aria-label="סוג כניסה" style="margin-bottom:14px">
          <button type="button" aria-pressed="true" data-by="email">אימייל</button>
          <button type="button" aria-pressed="false" data-by="phone">טלפון</button>
        </div>
        <label class="field"><span id="lg-lab">אימייל</span><input class="input" id="lg-user" type="email" autocomplete="username" placeholder="name@example.com" dir="ltr"></label>
        <label class="field"><span>סיסמה</span><input class="input" id="lg-pass" type="password" autocomplete="current-password" dir="ltr"></label>
        <div class="split" style="margin:-4px 0 16px">
          <label class="check" style="margin:0"><input type="checkbox" checked><span class="small">לזכור אותי</span></label>
          <button type="button" class="link-btn small" id="lg-forgot">שכחתי סיסמה</button>
        </div>
        <button class="btn btn-primary btn-block" type="submit">כניסה</button>
        <p class="form-hint" id="lg-err" style="color:var(--st-red);margin-top:10px"></p>

        <div class="demo-entries">
          <div class="small muted">אב-טיפוס להדגמה. הכניסה לא דורשת סיסמה:</div>
          <button type="button" class="btn btn-ghost" data-demo="client"><span>כניסה כלקוח</span><span class="tag">משפחת אברהמי</span></button>
          <button type="button" class="btn btn-ghost" data-demo="staff"><span>כניסה כצוות קאסה פואבלו</span><span class="tag">Back Office</span></button>
        </div>
        ${window.CASA_CONFIG && CASA_CONFIG.url ? '<p class="small" style="text-align:center;margin-top:14px"><a class="link-btn" href="app.html">כניסה למערכת האמיתית</a></p>' : ''}
      </form>
    </div>
  </div>`;
}

function liveLoginView() {
  return `
  <div class="login">
    <div class="login-visual" role="img" aria-label="משפחה בחצר של בית פרטי: ילדים משחקים על הדשא וההורים יושבים מתחת לפרגולה">
      <div class="quote"><div class="serif">כל הבית. כל הפרויקט. במקום אחד.</div><p>הבית שלכם, המקצוענות שלנו.</p></div>
    </div>
    <div class="login-panel">
      <form class="login-box" id="login" novalidate>
        ${wordmark('lg')}
        <h1>הבית שלי</h1>
        <p class="lede">כניסה לאזור האישי של הפרויקט שלכם</p>
        <div id="lg-step">
          <label class="field"><span>אימייל</span><input class="input" id="lg-user" type="email" autocomplete="username" placeholder="name@example.com" dir="ltr" required></label>
          <label class="field"><span>סיסמה</span><input class="input" id="lg-pass" type="password" autocomplete="current-password" dir="ltr"></label>
          <button class="btn btn-primary btn-block" type="submit">כניסה</button>
          <p class="form-hint" id="lg-err" style="color:var(--st-red);margin-top:10px"></p>
          <p class="form-hint" style="margin-top:14px">פעם ראשונה כאן, או ששכחתם את הסיסמה?
            <button type="button" class="link-btn" id="lg-link">שליחת קישור כניסה למייל</button><br>
            אחרי הכניסה מהקישור בוחרים סיסמה, ומאז נכנסים איתה.</p>
        </div>
        <div class="demo-entries"><button type="button" class="link-btn small" id="lg-demo">צפייה באב־טיפוס להדגמה</button></div>
      </form>
    </div>
  </div>`;
}

function mountLiveLogin(app) {
  const form = app.querySelector('#login');
  const err = app.querySelector('#lg-err');
  const readEmail = () => {
    const email = app.querySelector('#lg-user').value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = 'צריך להזין כתובת מייל תקינה'; return ''; }
    return email;
  };
  // Email + password: the everyday way in. Works the same in the browser and in the home-screen app.
  form.onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = '';
    const email = readEmail();
    if (!email) return;
    const pass = app.querySelector('#lg-pass').value;
    if (!pass) { err.textContent = 'צריך להזין סיסמה. אין עדיין סיסמה? שולחים קישור כניסה למייל (למטה).'; return; }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await Live.signInPassword(email, pass);
      // Drop any leftover email-link error from the URL first: on reload it would make the client sign out again.
      history.replaceState(null, '', location.pathname + location.search);
      location.reload();
    } catch (ex) {
      btn.disabled = false;
      err.textContent = /invalid login credentials/i.test(ex.message)
        ? 'המייל או הסיסמה לא נכונים. אם עוד לא בחרתם סיסמה, או ששכחתם אותה, שולחים קישור כניסה למייל (למטה).'
        : 'הכניסה לא הצליחה: ' + ex.message;
    }
  };
  // Email link: first time in, or a forgotten password. After it the app asks to choose a password.
  app.querySelector('#lg-link').onclick = async (e) => {
    err.textContent = '';
    const email = readEmail();
    if (!email) return;
    e.target.disabled = true;
    try {
      await Live.sendLink(email);
      app.querySelector('#lg-step').innerHTML = `<div class="card card-pad" style="background:rgba(255,255,255,.04)"><b>שלחנו קישור ל־<span dir="ltr">${esc(email)}</span></b>
        <p class="ink-2" style="margin:6px 0 0">פותחים את המייל ולוחצים על הקישור <b>פעם אחת</b>, בלחיצה רגילה. הקישור עובד פעם אחת בלבד.</p>
        <p class="ink-2" style="margin:6px 0 0">אם הוא לא הגיע תוך דקה, כדאי לבדוק בתיקיית הספאם.</p></div>`;
    } catch (ex) {
      e.target.disabled = false;
      err.textContent = /rate|seconds/i.test(ex.message) ? 'אפשר לשלוח רק כמה קישורים בשעה. נסו שוב בעוד שעה, או היכנסו עם סיסמה.' : 'לא הצלחנו לשלוח את הקישור: ' + ex.message;
    }
  };
  app.querySelector('#lg-demo').onclick = () => { location.href = 'index.html'; };
}

// Choose / change password. Shown after signing in from an email link, and from the key button in the header.
function passwordModal({ fromLink = false } = {}) {
  openModal({
    title: fromLink ? 'בחירת סיסמה' : 'שינוי סיסמה',
    body: `${fromLink ? '<p class="ink-2" style="margin-top:0">נכנסתם עם קישור מהמייל. בחרו סיסמה, ומעכשיו תיכנסו עם המייל והסיסמה, גם מהאייקון במסך הבית.</p>' : ''}
      <form id="pw" class="form-grid" novalidate>
        <label class="field"><span>סיסמה חדשה (לפחות 8 תווים)</span><input class="input" id="pw1" type="password" autocomplete="new-password" dir="ltr"></label>
        <label class="field"><span>שוב, לאימות</span><input class="input" id="pw2" type="password" autocomplete="new-password" dir="ltr"></label>
      </form><p class="form-hint" id="pw-err" style="color:var(--st-red)"></p>`,
    foot: `<button class="btn btn-primary" id="pw-save">${icon('check')}שמירת הסיסמה</button><button class="btn btn-ghost" data-close>${fromLink ? 'אחר כך' : 'ביטול'}</button>`,
    onOpen(el) {
      const btn = el.querySelector('#pw-save');
      const errEl = el.querySelector('#pw-err');
      btn.onclick = async () => {
        const a = el.querySelector('#pw1').value;
        const b = el.querySelector('#pw2').value;
        if (a.length < 8) { errEl.textContent = 'הסיסמה צריכה להיות באורך 8 תווים לפחות'; return; }
        if (a !== b) { errEl.textContent = 'שתי הסיסמאות לא זהות'; return; }
        btn.disabled = true;
        try {
          await Live.setPassword(a);
          closeModal();
          toast('הסיסמה נשמרה. מעכשיו נכנסים עם המייל והסיסמה.');
        } catch (ex) {
          btn.disabled = false;
          errEl.textContent = /different from the old/i.test(ex.message) ? 'זו כבר הסיסמה שלכם. אפשר לסגור.' : 'לא הצלחנו לשמור: ' + ex.message;
        }
      };
    },
  });
}

function noProjectView() {
  return `<div class="login-panel" style="min-height:100vh"><div class="login-box">${wordmark('lg')}
    <h1>עוד אין פרויקט משויך</h1>
    <p class="lede">נכנסת עם <span dir="ltr">${esc(Live.user ? Live.user.email : '')}</span>, אבל המייל הזה עדיין לא מחובר לפרויקט. אם קיבלתם הזמנה למייל אחר, צריך להיכנס איתו. אפשר גם לפנות לצוות קאסה פואבלו.</p>
    <button class="btn btn-ghost" id="np-out">יציאה</button></div></div>`;
}

function mountLogin(app) {
  const user = app.querySelector('#lg-user');
  app.querySelectorAll('[data-by]').forEach((b) => (b.onclick = () => {
    app.querySelectorAll('[data-by]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    const phone = b.dataset.by === 'phone';
    app.querySelector('#lg-lab').textContent = phone ? 'טלפון נייד' : 'אימייל';
    user.type = phone ? 'tel' : 'email';
    user.placeholder = phone ? '050-0000000' : 'name@example.com';
    user.value = '';
    user.focus();
  }));
  app.querySelector('#login').onsubmit = (e) => {
    e.preventDefault();
    if (!user.value.trim() || !app.querySelector('#lg-pass').value) {
      app.querySelector('#lg-err').textContent = 'צריך למלא פרטי כניסה. בהדגמה אפשר להשתמש בכפתורים למטה.';
      return;
    }
    login('client');
  };
  app.querySelectorAll('[data-demo]').forEach((b) => (b.onclick = () => login(b.dataset.demo)));
  app.querySelector('#lg-forgot').onclick = () => openModal({
    title: 'איפוס סיסמה',
    body: `<p class="ink-2" style="margin-top:0">נשלח קישור לאיפוס הסיסמה למייל או לטלפון שרשומים אצלנו.</p>
      <label class="field"><span>אימייל או טלפון</span><input class="input" dir="ltr" id="fp"></label>`,
    foot: `<button class="btn btn-primary" id="fp-send">שליחת קישור</button>`,
    onOpen(el) { el.querySelector('#fp-send').onclick = () => { closeModal(); toast('אם הפרטים רשומים אצלנו, הקישור בדרך אליכם'); }; },
  });
}

function login(role) {
  Store.session = { role, view: role === 'staff' ? 'staff' : 'client' };
  Store.save();
  App.go(role === 'staff' ? 'bo-home' : 'home');
}
async function logout() {
  if (Store.live) {
    await Live.signOut();
    Store.session = null;
    Store.data = null;
    try { localStorage.removeItem(LIVE_SESSION_KEY); } catch (e) { /* ignore */ }
    location.hash = '';
    App.render();
    return;
  }
  Store.session = null;
  Store.save();
  location.hash = '';
  App.render();
}

/* ---------- shell ---------- */
function navLink([page, ic, label], current, count) {
  return `<a href="#/${page}" ${page === current ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>${count ? `<span class="count">${count}</span>` : ''}</a>`;
}

// Typographic stand-in for the logo on dark backgrounds (the site PNG has a white background).
function wordmark(size = '') {
  const logo = document.body.classList.contains('theme-light') ? 'logo.png' : 'logo-light.png';
  return `<a class="wordmark ${size}" href="#/home" aria-label="Casa Pueblo – הבית שלי"><img class="logo-img" src="assets/img/${logo}" alt="Casa Pueblo"><span class="sub">הבית שלי</span></a>`;
}

// A client can switch his own screen to a light background. Only for him: it is kept on his user
// (Supabase user metadata, so it follows him to every device); in the demo, in this browser.
// The team always sees the company's navy, also in "צפייה כלקוח".
function clientTheme() {
  if (staffMode()) return 'navy';
  if (Store.live) return (Live.user && Live.user.theme) || 'navy';
  try { return localStorage.getItem('casa-client-theme') || 'navy'; } catch (e) { return 'navy'; }
}
function themeButton() {
  if (staffMode()) return '';
  const light = clientTheme() === 'light';
  const label = light ? 'רקע כהה (צבעי החברה)' : 'רקע בהיר';
  return `<button class="icon-btn" id="theme-toggle" aria-label="${label}" title="${label}">${icon(light ? 'moon' : 'sun')}</button>`;
}
async function toggleClientTheme() {
  const next = clientTheme() === 'light' ? 'navy' : 'light';
  if (Store.live) {
    const before = Live.user.theme;
    Live.user.theme = next;
    App.render();
    try { await Live.setTheme(next); }
    catch (e) { Live.user.theme = before; App.render(); toast('לא הצלחנו לשמור את הבחירה. נסו שוב.'); return; }
  } else {
    try { localStorage.setItem('casa-client-theme', next); } catch (e) {}
    App.render();
  }
  toast(next === 'light' ? 'עברנו לרקע בהיר' : 'חזרנו לרקע הכהה');
}

function navMode() { return (Store.session && Store.session.nav) || 'tabs'; }

// "Previous / next" between client sections, so the tabs can be read in order.
function pager(page) {
  const i = CLIENT_NAV.findIndex((n) => n[0] === page);
  if (i < 0) return '';
  const prev = CLIENT_NAV[i - 1], next = CLIENT_NAV[i + 1];
  return `<nav class="pager" aria-label="מעבר בין אזורים">
    ${prev ? `<a class="prev" href="#/${prev[0]}"><span class="k">${icon('arrowPrev')}הקודם</span><span class="v">${prev[2]}</span></a>` : ''}
    ${next ? `<a class="next" href="#/${next[0]}"><span class="k">הבא${icon('arrowNext')}</span><span class="v">${next[2]}</span></a>` : ''}
  </nav>`;
}

function clientMasthead(page, unread, tasks, staffSession) {
  const items = [...CLIENT_NAV, CLIENT_EXTRA[0]];
  const sep = (p) => (NAV_GROUPS[p] ? `<span class="nav-sep" aria-hidden="true" title="${NAV_GROUPS[p]}"></span>` : '');
  return `
  <header class="masthead">
    <div class="masthead-top">
      ${wordmark()}
      ${staffSession ? '<span class="bo-banner" style="margin-inline-start:12px">תצוגת לקוח</span>' : ''}
      <span class="spacer"></span>
      <button class="icon-btn" id="open-search" aria-label="חיפוש">${icon('search')}</button>
      <a class="icon-btn" href="#/notifications" aria-label="התראות${unread ? `, ${unread} חדשות` : ''}">${icon('bell')}${unread ? `<span class="badge-dot">${unread}</span>` : ''}</a>
      ${themeButton()}
      <button class="icon-btn" id="nav-mode" aria-label="תפריט צד במקום טאבים" title="תפריט צד במקום טאבים">${icon('sidebar')}</button>
      ${staffSession ? `<button class="icon-btn" id="switch-view" aria-label="חזרה ל-Back Office" title="חזרה ל-Back Office">${icon('grid')}</button>` : ''}
      <div class="who"><span class="avatar">${initials(currentUserName())}</span><span>${esc(currentUserName())}</span></div>
      ${Store.live ? `<button class="icon-btn" id="set-pass" aria-label="סיסמה" title="בחירת סיסמה">${icon('key')}</button>` : ''}
      <button class="icon-btn" id="logout" aria-label="יציאה">${icon('logout')}</button>
    </div>
    <div class="navtabs-wrap">
      <span class="fade r"></span><span class="fade l"></span>
      <button class="nudge r" data-nudge="1" aria-label="טאבים קודמים">${icon('back')}</button>
      <nav class="navtabs" aria-label="תפריט ראשי">
        ${items.map(([p, ic, l]) => {
          const c = p === 'tasks' ? tasks : 0;
          return `${sep(p)}<a href="#/${p}" ${p === page ? 'aria-current="page"' : ''}>${icon(ic)}<span>${l}</span>${c ? `<span class="count">${c}</span>` : ''}</a>`;
        }).join('')}
      </nav>
      <button class="nudge l" data-nudge="-1" aria-label="טאבים נוספים">${icon('chevron')}</button>
    </div>
  </header>`;
}

function bindNavTabs(app, pageChanged) {
  const wrap = app.querySelector('.navtabs-wrap');
  if (!wrap) return;
  const strip = wrap.querySelector('.navtabs');
  const update = () => {
    // RTL: scrollLeft is 0 at the start (right edge) and negative towards the end.
    const max = strip.scrollWidth - strip.clientWidth;
    const pos = Math.abs(strip.scrollLeft);
    wrap.classList.toggle('can-r', pos > 4);
    wrap.classList.toggle('can-l', pos < max - 4);
  };
  strip.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  wrap.querySelectorAll('[data-nudge]').forEach((b) => (b.onclick = () => strip.scrollBy({ left: Number(b.dataset.nudge) * strip.clientWidth * 0.6 })));
  const cur = strip.querySelector('[aria-current="page"]');
  if (cur && pageChanged) {
    const sr = strip.getBoundingClientRect(), cr = cur.getBoundingClientRect();
    strip.scrollLeft += (cr.left + cr.width / 2) - (sr.left + sr.width / 2);
  }
  update();
}

function shellView(page, view, staff) {
  const tasks = openTasksCount();
  const unread = unreadCount();
  const staffSession = Store.session.role === 'staff';
  if (!staff && navMode() === 'tabs') {
    return `
    <div class="shell tabs-mode">
      ${clientMasthead(page, unread, tasks, staffSession)}
      <main class="main" id="main">${staffSession ? staffBar(page) : ''}${view.html}${pager(page)}</main>
      ${resetLink()}
    </div>`;
  }
  const sidebar = staff
    ? `<div class="nav-group">BACK OFFICE</div><nav>${STAFF_NAV.filter((n) => (!['bo-new', 'bo-office', 'bo-quotes', 'bo-caspit', 'bo-mail'].includes(n[0]) || isJorge()) && (!['bo-quotes', 'bo-caspit', 'bo-mail'].includes(n[0]) || Store.live)).map((n) => navLink(n, page, n[0] === 'bo-leads' ? siteLeadsNew() : 0)).join('')}</nav>`
    : `<nav>${CLIENT_NAV.map((n) => `${NAV_GROUPS[n[0]] ? `</nav><div class="nav-group">${NAV_GROUPS[n[0]]}</div><nav>` : ''}${navLink(n, page, n[0] === 'tasks' ? tasks : 0)}`).join('')}</nav>
       <div class="nav-group">עזרה</div>
       <nav>${navLink(CLIENT_EXTRA[0], page)}${navLink(CLIENT_EXTRA[1], page, unread)}</nav>`;
  const who = Store.live ? currentUserName() : staff ? TEAM.pm.name : 'אורי אברהמי';
  return `
  <div class="shell">
    <aside class="sidebar" aria-label="תפריט ראשי">
      <div class="brand">${staff ? '<img src="assets/img/logo.png" alt="Casa Pueblo"><div class="tagline">CASA | הבית שלי</div>' : wordmark()}</div>
      ${sidebar}
      <div class="side-foot">
        ${!staff ? `<button class="btn btn-sm" style="background:rgba(255,255,255,.08);color:#fff;width:100%;margin-bottom:10px" id="nav-mode">${icon('layout')}תפריט טאבים למעלה</button>` : ''}
        ${staffSession ? `<button class="btn btn-sm" style="background:rgba(255,255,255,.1);color:#fff;width:100%;margin-bottom:10px" id="switch-view">${staff ? 'צפייה כלקוח' : 'חזרה ל-Back Office'}</button>` : ''}
        ${Store.live ? '' : '<button class="btn btn-sm" style="background:transparent;color:#c7d2e0;padding:0" id="reset-demo">איפוס נתוני ההדגמה</button>'}
      </div>
    </aside>
    <div class="content">
      <header class="topbar">
        ${staff ? '<img class="logo" src="assets/img/logo.png" alt="Casa Pueblo">' : `<span class="logo-wm">${wordmark()}</span>`}
        <span class="page-title">${esc(view.title)}</span>
        ${staff ? '<span class="bo-banner">צוות</span>' : ''}
        ${staffSession && !staff ? '<span class="bo-banner">תצוגת לקוח</span>' : ''}
        <span class="spacer"></span>
        <button class="icon-btn" id="open-search" aria-label="חיפוש">${icon('search')}</button>
        ${staff ? '' : themeButton()}
        ${staff ? '' : `<a class="icon-btn" href="#/notifications" aria-label="התראות${unread ? `, ${unread} חדשות` : ''}">${icon('bell')}${unread ? `<span class="badge-dot">${unread}</span>` : ''}</a>`}
        <div class="who"><span class="avatar ${staff ? 'navy' : ''}">${initials(who)}</span><span>${esc(who)}</span></div>
        ${Store.live ? `<button class="icon-btn" id="set-pass" aria-label="סיסמה" title="בחירת סיסמה">${icon('key')}</button>` : ''}
        <button class="icon-btn" id="logout" aria-label="יציאה">${icon('logout')}</button>
      </header>
      <main class="main" id="main">${staffSession && !staff ? staffBar(page) : ''}${view.html}${staff ? '' : pager(page)}</main>
    </div>
    ${staff ? staffTabbar(page) : clientTabbar(page, tasks)}
  </div>`;
}

function clientTabbar(page, tasks) {
  const inMore = !CLIENT_TABS.some((t) => t[0] === page);
  return `<nav class="tabbar" aria-label="ניווט">
    ${CLIENT_TABS.map(([p, ic, l]) => `<a href="#/${p}" ${p === page ? 'aria-current="page"' : ''}>${icon(ic)}<span>${l}</span></a>`).join('')}
    <a href="#" id="open-more" ${inMore ? 'aria-current="page"' : ''}>${icon('more')}<span>עוד</span>${tasks ? `<span class="badge-dot" style="top:4px;left:calc(50% - 22px)">${tasks}</span>` : ''}</a>
  </nav>`;
}
function staffTabbar(page) {
  return `<nav class="tabbar" aria-label="ניווט" style="grid-template-columns:repeat(4,1fr)">
    ${STAFF_NAV.slice(0, 4).map(([p, ic, l]) => { const n = p === 'bo-leads' ? siteLeadsNew() : 0; return `<a href="#/${p}" ${p === page ? 'aria-current="page"' : ''}>${icon(ic)}<span>${l}</span>${n ? `<span class="badge-dot" style="top:4px;left:calc(50% - 22px)">${n}</span>` : ''}</a>`; }).join('')}
  </nav>`;
}

function resetLink() {
  if (Store.live) return `<footer class="site-foot"><span>CASA PUEBLO · הבית שלכם, המקצוענות שלנו.</span></footer>`;
  return `<footer class="site-foot"><span>CASA PUEBLO · הבית שלכם, המקצוענות שלנו.</span><button class="link-btn" id="reset-demo">איפוס נתוני ההדגמה</button></footer>`;
}

function bindShell(app) {
  app.querySelector('#logout').onclick = logout;
  const sp = app.querySelector('#set-pass');
  if (sp) sp.onclick = () => passwordModal();
  app.querySelector('#open-search').onclick = openSearch;
  const tt = app.querySelector('#theme-toggle');
  if (tt) tt.onclick = toggleClientTheme;
  const nm = app.querySelector('#nav-mode');
  if (nm) nm.onclick = () => {
    Store.session.nav = navMode() === 'tabs' ? 'side' : 'tabs';
    Store.save();
    App.render();
  };
  const more = app.querySelector('#open-more');
  if (more) more.onclick = (e) => { e.preventDefault(); openMore(); };
  bindStaffBar(app);
  const sw = app.querySelector('#switch-view');
  if (sw) sw.onclick = () => {
    Store.session.view = App.isStaffView() ? 'client' : 'staff';
    Store.save();
    App.go(Store.session.view === 'staff' ? 'bo-project' : 'home');
  };
  const rd = app.querySelector('#reset-demo');
  if (rd) rd.onclick = () => {
    if (!confirm('לאפס את כל השינויים שנעשו בהדגמה?')) return;
    Store.reset();
    toast('נתוני ההדגמה אופסו');
    App.render();
  };
}

function openMore() {
  const tasks = openTasksCount();
  const unread = unreadCount();
  const items = [...CLIENT_NAV.filter((n) => !CLIENT_TABS.some((t) => t[0] === n[0])), ...CLIENT_EXTRA];
  const staffSession = Store.session.role === 'staff';
  openModal({
    title: 'כל האזורים',
    body: `<div class="more-sheet">
      ${items.map(([p, ic, l]) => {
        const c = p === 'tasks' ? tasks : p === 'notifications' ? unread : 0;
        return `${NAV_GROUPS[p] ? `<div class="more-grp">${NAV_GROUPS[p]}</div>` : p === 'help' ? '<div class="more-grp">עזרה</div>' : ''}<a href="#/${p}" data-close>${icon(ic)}<span>${l}</span>${c ? `<span class="count">${c}</span>` : ''}</a>`;
      }).join('')}
    </div>
    <hr class="sep">
    ${staffSession ? `<button class="btn btn-ghost btn-block" id="mv-staff" style="margin-bottom:8px">חזרה ל-Back Office</button>` : ''}
    ${Store.live ? '' : '<button class="btn btn-quiet btn-block" id="mv-reset">איפוס נתוני ההדגמה</button>'}`,
    onOpen(el) {
      el.querySelectorAll('.more-sheet a').forEach((a) => a.addEventListener('click', () => closeModal()));
      const s = el.querySelector('#mv-staff');
      if (s) s.onclick = () => { closeModal(); Store.session.view = 'staff'; Store.save(); App.go('bo-project'); };
      const mr = el.querySelector('#mv-reset');
      if (mr) mr.onclick = () => { if (confirm('לאפס את כל השינויים שנעשו בהדגמה?')) { Store.reset(); closeModal(); toast('נתוני ההדגמה אופסו'); App.render(); } };
    },
  });
}

/* ---------- search ---------- */
function openSearch() {
  openModal({
    title: 'חיפוש',
    body: `<input class="input" type="search" id="gs" placeholder="תכנית, חומר, מסמך, בעל מקצוע…" autocomplete="off"><div class="search-results" id="gs-res"><p class="small muted">נסו למשל: חשמל, Porcelanosa, חשבונית, נגר</p></div>`,
    onOpen(el) {
      const inp = el.querySelector('#gs');
      setTimeout(() => inp.focus(), 50);
      inp.oninput = () => (el.querySelector('#gs-res').innerHTML = searchResults(inp.value.trim()));
      el.querySelector('#gs-res').addEventListener('click', (e) => { if (e.target.closest('a')) closeModal(); });
    },
  });
}
function searchResults(term) {
  if (term.length < 2) return '<p class="small muted">הקלידו לפחות 2 תווים</p>';
  const d = Store.data;
  const t = term.toLowerCase();
  const hit = (...xs) => xs.filter(Boolean).join(' ').toLowerCase().includes(t);
  const mark = (s) => esc(s).replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (m) => `<mark>${m}</mark>`);
  const staff = App.isStaffView();
  const pre = staff ? '' : '';
  const groups = [
    ['תכניות', 'plans', d.plans.filter((p) => hit(p.title, p.cat)).map((p) => [`plans?id=${p.id}`, `${p.title} · V${p.versions[0].v}`])],
    ['חומרים ובחירות', 'materials', d.materials.filter((m) => hit(m.name, m.maker, m.model, m.color, m.space, m.supplier, m.sku)).map((m) => [`materials?id=${m.id}`, `${m.name} · ${m.space}${m.maker ? ' · ' + m.maker : ''}`])],
    ['מסמכים', 'documents', d.documents.filter((x) => hit(x.title, x.cat)).map((x) => [`documents?cat=${encodeURIComponent(x.cat)}`, x.title])],
    ['בעלי מקצוע', 'pros', d.pros.filter((p) => hit(p.name, p.company, p.cat)).map((p) => [`pros?q=${encodeURIComponent(p.cat)}`, `${p.cat} · ${p.name} · ${p.company}`])],
    ['הוצאות', 'finance', d.expenses.filter((e) => hit(e.item, e.supplier, e.cat, e.maker)).map((e) => [`finance?tab=expenses&cat=${encodeURIComponent(e.cat)}`, `${e.supplier} · ${e.item} · ${ils(e.total)}`])],
    ['יומן הפרויקט', 'photos', d.updates.filter((u) => hit(u.title, u.desc, u.stage)).map((u) => [`photos?stage=${encodeURIComponent(u.stage)}`, u.title])],
  ].filter((g) => g[2].length);
  if (!groups.length) return `<div class="empty">לא נמצאו תוצאות עבור "${esc(term)}"</div>`;
  if (staff) return `<p class="small muted">החיפוש מציג את נתוני בית אברהמי. כדי לפתוח תוצאה עוברים לתצוגת לקוח.</p>` + groups.map(([g, ic, items]) => `<div class="grp">${g}</div>${items.slice(0, 6).map(([, label]) => `<a href="#">${icon(ic)}<span>${mark(label)}</span></a>`).join('')}`).join('');
  return groups.map(([g, ic, items]) => `<div class="grp">${g}</div>${items.slice(0, 6).map(([href, label]) => `<a href="#/${pre}${href}">${icon(ic)}<span>${mark(label)}</span></a>`).join('')}`).join('');
}

/* ---------- boot ---------- */
async function bootLive() {
  Store.live = true;
  Store.load();
  document.getElementById('app').innerHTML = '<div class="login-panel" style="min-height:100vh"><p class="ink-2">טוען…</p></div>';
  let ok = false;
  try { ok = await Live.init(); } catch (e) { toast('אין חיבור למערכת: ' + e.message); }
  if (!ok) {
    Store.session = null;
    App.render();
    // An email link that was already used (or expired) lands here with an error in the URL.
    const err = document.getElementById('lg-err');
    if (Live.linkError && err) err.textContent = 'הקישור מהמייל כבר שומש או שפג תוקפו (כל קישור עובד פעם אחת). אם יש לכם סיסמה, היכנסו איתה. אם לא, שלחו קישור חדש.';
    return;
  }
  if (Live.user.media) {
    try { await MediaApp.load(); } catch (e) { MediaApp.feed = []; toast('טעינת התמונות נכשלה: ' + e.message); }
    Store.session = { role: 'media', view: 'media' };
    App.render();
    if (Live.cameFromLink && !Live.linkError) passwordModal({ fromLink: true });
    return;
  }
  const staff = Live.user.staff || Live.anyDesigner();
  const prev = Store.session || {};
  Store.session = { role: staff ? 'staff' : 'client', view: staff ? (prev.view || 'staff') : 'client', nav: prev.nav || 'tabs', pid: prev.pid };
  await Live.open(prev.pid);
  if (!Store.data && staff) { Store.data = emptyProjectData({}); Store.data.portfolio = []; Store.data.empty = true; }
  try { localStorage.setItem(LIVE_SESSION_KEY, JSON.stringify(Store.session)); } catch (e) { /* ignore */ }
  App.render();
  if (Live.cameFromLink && !Live.linkError) passwordModal({ fromLink: true });
}
window.addEventListener('beforeunload', (e) => { if (Store.live && (Live.dirty || Live.saving)) { Live.flush(); e.preventDefault(); e.returnValue = ''; } });
if (window.CASA_MODE === 'live' && !Live.enabled()) {
  // app.html before the database is connected: say so instead of silently showing the demo.
  document.body.className = 'theme-navy';
  document.getElementById('app').innerHTML = `<div class="login-panel" style="min-height:100vh"><div class="login-box">${wordmark('lg')}
    <h1>המערכת בהקמה</h1><p class="lede">עוד רגע זה עולה. בינתיים אפשר להסתכל באב־הטיפוס.</p>
    <a class="btn btn-primary btn-block" href="index.html">לאב־הטיפוס</a></div></div>`;
} else if (Live.enabled()) {
  window.addEventListener('hashchange', () => { closeAllModals(); App.render(); });
  bootLive();
} else {
Store.load();
if (window.CASA_SHOWCASE) bootShowcase();
// ?as=client / ?as=staff opens the demo straight in that role (handy for presentations).
else (() => {
  const as = new URLSearchParams(location.search).get('as');
  const nav = new URLSearchParams(location.search).get('nav');
  if (as === 'client' || as === 'staff') { Store.session = { role: as, view: as, nav: nav === 'side' ? 'side' : 'tabs' }; Store.save(); }
})();
window.addEventListener('hashchange', () => { closeAllModals(); App.render(); });
App.render();
}
function closeAllModals() { while (modalStack.length) closeModal(); }

/* ---------- demo.html: the sales demo ----------
   What a client sees, with the demo family "אברהמי". No login, no Back Office, and every visit starts fresh.
   Phone, mail and WhatsApp links inside the demo are fictional, so they are switched off; only "דברו איתנו" works. */
function bootShowcase() {
  Store.data = seedData();
  Store.session = { role: 'client', view: 'client', nav: 'tabs' };
  Store.save();
  document.body.classList.add('showcase');
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="tel:"], a[href^="mailto:"], a[href*="wa.me"], a[href*="whatsapp.com"]');
    if (!a || a.hasAttribute('data-cta')) return;
    e.preventDefault();
    e.stopPropagation();
    toast('בהדגמה אנשי הקשר בדויים. בפורטל האמיתי זה פותח שיחה, מייל או וואטסאפ.');
  }, true);
  let seen = false;
  try { seen = sessionStorage.getItem('casa-showcase-welcome') === '1'; } catch (e) { /* ignore */ }
  if (!seen) setTimeout(showcaseWelcome, 400);
}
function showcaseLink() {
  const phone = '972526248756'; // Jorge's work phone
  const text = 'שלום חורחה, ראיתי את ההדגמה של הפורטל של קאסה פואבלו ואשמח לשמוע עוד';
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
function showcaseBar() {
  return `<div class="showcase-bar" role="note">
    <span class="sc-txt"><b>הדגמה</b><span class="sc-long"> · כך נראה האזור האישי של לקוחות קאסה פואבלו. אפשר ללחוץ על הכול.</span></span>
    <a class="sc-cta" data-cta href="${showcaseLink()}" target="_blank" rel="noopener">${icon('whatsapp')}<span>רוצים כזה לבית שלכם? דברו איתנו</span></a>
  </div>`;
}
function showcaseWelcome() {
  try { sessionStorage.setItem('casa-showcase-welcome', '1'); } catch (e) { /* ignore */ }
  openModal({
    title: 'ברוכים הבאים ל־CASA | הבית שלי',
    body: `<p style="margin-top:0">זה האזור האישי שכל לקוח של קאסה פואבלו מקבל לפרויקט שלו. כאן אתם רואים אותו דרך פרויקט לדוגמה: <b>בית אברהמי</b>.</p>
      <ul class="sc-list">
        <li>תמונות ויומן מהשטח, עם תאריכים ושלבי עבודה</li>
        <li>התכניות העדכניות, הבחירות והחומרים</li>
        <li>מה מחכה לאישור שלכם, ומה שילמתם ומה נשאר</li>
        <li>מסמכים, אנשי מקצוע ואחריות, וסיכום שבועי בכל יום שישי</li>
      </ul>
      <p class="small muted" style="margin-bottom:0">המשפחה והנתונים בדויים. אפשר ללחוץ, לאשר ולהעלות. שום דבר לא נשמר, ובכל כניסה ההדגמה מתחילה מחדש.</p>`,
    foot: `<button class="btn btn-primary" data-close>יאללה, להתחיל</button>`,
  });
}
