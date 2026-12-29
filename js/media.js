/* Photos-only access: people in public.media_emails (Back Office → הרשאות) see the photo journal of all active
   projects and nothing else. The limit is enforced in the database (media_feed / can_read_media), not here. */
const MediaApp = {
  feed: null,
  pid: '',
  kind: 'all',

  async load() {
    this.feed = await Live.mediaFeed();
    this.pid = this.feed.length ? this.feed[0].id : '';
    await this.signCurrent();
  },
  current() { return this.feed.find((p) => p.id === this.pid); },
  async signCurrent() { const p = this.current(); if (p) await Live.signAll(p.updates); },

  render(app) {
    const p = this.current();
    const all = [];
    const wanted = (src) => this.kind === 'all' || isVideo(src) === (this.kind === 'video');
    const groups = (p ? p.updates : []).map((u) => ({ u, photos: u.photos.filter((s) => typeof s === 'string' && wanted(s)) })).filter((g) => g.photos.length);
    const tile = (u, src) => { all.push({ src, title: u.title || '', sub: fmtDate(u.date) }); return luxImg(src, all.length - 1, u.title || '', fmtDate(u.date)); };
    const body = groups.map(({ u, photos }) => `<section class="media-group">
      <div class="media-head"><h2>${esc(u.title || '')}</h2><span class="small muted">${fmtDate(u.date)} · ${stagesOf(u).filter(Boolean).map(esc).join(', ')}</span></div>
      <div class="mosaic">${photos.map((s) => tile(u, s)).join('')}</div></section>`).join('');
    document.body.className = 'theme-navy';
    document.title = 'תמונות וסרטונים · CASA | הבית שלי';
    app.innerHTML = `<div class="shell tabs-mode">
      <header class="masthead"><div class="masthead-top">${wordmark()}<span class="spacer"></span>
        <div class="who"><span>${esc(Live.user.email)}</span></div>
        <button class="icon-btn" id="set-pass" aria-label="סיסמה" title="בחירת סיסמה">${icon('key')}</button>
        <button class="icon-btn" id="logout" aria-label="יציאה" title="יציאה">${icon('logout')}</button></div></header>
      <main class="main" id="main">
        <div class="page-head"><div><h1>תמונות וסרטונים</h1><p>לחיצה על תמונה או סרטון פותחת אותם בגדול, ושם נמצא כפתור ההורדה.</p></div></div>
        <div class="chips" role="group" aria-label="פרויקט">${this.feed.map((x) => `<button class="chip" data-mp="${esc(x.id)}" aria-pressed="${x.id === this.pid}">${esc(x.name)}</button>`).join('')}</div>
        <div class="chips" role="group" aria-label="סוג" style="margin-top:10px">${[['all', 'הכול'], ['image', 'תמונות'], ['video', 'סרטונים']].map(([k, l]) => `<button class="chip" data-mk="${k}" aria-pressed="${k === this.kind}">${l}</button>`).join('')}</div>
        ${body || '<div class="empty">אין כאן עדיין תמונות או סרטונים</div>'}
      </main></div>`;
    app.querySelector('#logout').onclick = logout;
    app.querySelector('#set-pass').onclick = () => passwordModal();
    app.querySelectorAll('[data-mp]').forEach((b) => (b.onclick = async () => {
      this.pid = b.dataset.mp;
      await this.signCurrent();
      App.render();
    }));
    app.querySelectorAll('[data-mk]').forEach((b) => (b.onclick = () => { this.kind = b.dataset.mk; App.render(); }));
    app.querySelectorAll('[data-lb]').forEach((b) => (b.onclick = () => openLightbox(all, Number(b.dataset.lb))));
  },
};

// Download link for a journal photo: the team and photos-only users, live files only.
function mediaDownloadUrl(it) {
  if (!Store.live || !Store.session || !['staff', 'media'].includes(Store.session.role) || !String(it.src).startsWith('f:')) return '';
  const url = media(it.src);
  if (!url) return '';
  const file = String(it.src).split('/').pop().replace(/^\d+-[a-z0-9]+-/, '');
  return `${url}&download=${encodeURIComponent(file)}`;
}
