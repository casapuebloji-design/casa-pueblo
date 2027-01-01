/* "מסמכי המשרד": the office's templates (contracts, quotes, bills of quantities, letters). Jorge only.
   Live: table office_docs + files under office/internal/ in the private bucket (admin only, see the migration).
   Demo: Store.data.officeDocs, metadata only.
   Versions: rows of one document share group_id; the current one has no superseded_at. */

const OFFICE_CATS = ['הסכמים מול לקוחות', 'חוזים מול קבלנים', 'הצעות מחיר', 'כתבי כמויות', 'מחירונים וחשמל', 'מכתבים והודעות', 'נייר מכתבים', 'כללי'];

function seedOfficeDocs() {
  const at = (d) => d + 'T09:00:00Z';
  const row = (id, cat, title, ext, d, extra = {}) => ({ id, group_id: 'g' + id, cat, title, ext, size: 48000, path: '', created_at: at(d), superseded_at: null, ...extra });
  return [
    row('o1', 'הסכמים מול לקוחות', 'הסכם התקשרות מול לקוחות', 'docx', '2026-11-02'),
    row('o2', 'חוזים מול קבלנים', 'חוזה מול קבלן שיפוצים', 'docx', '2026-09-14'),
    row('o3', 'הצעות מחיר', 'הצעת מחיר שיפוץ דירה בטבלה', 'docx', '2026-08-24'),
    row('o4', 'כתבי כמויות', 'כתב כמויות כללי משרד', 'xlsx', '2026-08-24'),
    row('o5', 'כתבי כמויות', 'כתב כמויות כללי משרד', 'xlsx', '2026-07-21', { group_id: 'go4', superseded_at: at('2026-08-24') }),
    row('o6', 'מכתבים והודעות', 'מכתב לחברת הביטוח לפני תחילת עבודה', 'docx', '2026-01-25', { fields: ['תאריך', 'תאריך התחלה', 'משך', 'שם הלקוח', 'כתובת', 'שווי השיפוץ'] }),
    row('o7', 'נייר מכתבים', 'נייר מכתבים קאסה פואבלו', 'docx', '2026-03-10'),
  ];
}

const OFFICE_CLIENTS = 'מסמכים של לקוחות';

const Office = {
  rows: null,
  loading: false,
  urls: {},

  list() {
    if (!Store.live) {
      if (!Store.data.officeDocs) { Store.data.officeDocs = seedOfficeDocs(); Store.save(); }
      return Store.data.officeDocs;
    }
    return this.rows;
  },

  // A page that is still loading calls load() on every render. While a load is running, hand back the same promise,
  // so the page waits for it instead of re-rendering in an endless loop (the browser froze on refresh, 28.12.2026).
  load() { if (!this._p) this._p = this._load().finally(() => { this._p = null; }); return this._p; },
  async _load() {
    if (!Store.live || this.loading) return;
    this.loading = true;
    try {
      const { data, error } = await Live.sb.from('office_docs').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      this.rows = data || [];
      // PDFs open in the browser: sign them now so the link is a plain <a> (an await before window.open gets blocked on iPad).
      const pdfs = this.rows.filter((r) => !r.superseded_at && officeInline(r.ext) && !this.urls[r.path]).map((r) => r.path);
      if (pdfs.length) {
        const { data: s } = await Live.sb.storage.from('files').createSignedUrls(pdfs, 60 * 60 * 12);
        (s || []).forEach((x) => { if (x.signedUrl) this.urls[x.path] = x.signedUrl; });
      }
    } catch (e) {
      this.rows = this.rows || [];
      toast('לא הצלחנו לטעון את המסמכים: ' + e.message);
    }
    this.loading = false;
  },

  current() { return (this.list() || []).filter((r) => !r.superseded_at); },
  versions(groupId) { return (this.list() || []).filter((r) => r.group_id === groupId && r.superseded_at).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))); },

  async uploadFile(file) {
    const ext = officeExt(file.name);
    const path = `office/internal/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext ? '.' + ext : ''}`;
    const { error } = await Live.sb.storage.from('files').upload(path, file, { contentType: file.type || undefined });
    if (error) throw error;
    return path;
  },

  // A new document, or (prev given) a new version that replaces prev.
  async add({ file, title, cat, note }, prev) {
    const row = { cat, title, note: note || null, ext: officeExt(file ? file.name : ''), size: file ? file.size : null };
    if (prev) row.group_id = prev.group_id;
    // A Word template with {fields} gets the "מילוי ללקוח" button.
    if (file && row.ext === 'docx') { try { const f = await officeFields(await file.arrayBuffer()); if (f.length) row.fields = f; } catch (e) { /* not a template: no button */ } }
    if (!Store.live) {
      const list = this.list();
      if (prev) prev.superseded_at = new Date().toISOString();
      list.unshift({ ...row, id: 'o' + Date.now(), group_id: row.group_id || 'g' + Date.now(), path: '', created_at: new Date().toISOString(), superseded_at: null });
      Store.save();
      return;
    }
    row.path = await this.uploadFile(file);
    const { error } = await Live.sb.from('office_docs').insert(row);
    if (error) throw error;
    if (prev) {
      const { error: e2 } = await Live.sb.from('office_docs').update({ superseded_at: new Date().toISOString() }).eq('id', prev.id);
      if (e2) throw e2;
    }
    await this.load();
  },

  // Title / category / note apply to every version of the document.
  async edit(doc, { title, cat, note }) {
    if (!Store.live) {
      this.list().filter((r) => r.group_id === doc.group_id).forEach((r) => Object.assign(r, { title, cat }));
      doc.note = note;
      Store.save();
      return;
    }
    const { error } = await Live.sb.from('office_docs').update({ title, cat }).eq('group_id', doc.group_id);
    if (error) throw error;
    const { error: e2 } = await Live.sb.from('office_docs').update({ note: note || null }).eq('id', doc.id);
    if (e2) throw e2;
    await this.load();
  },

  // Removes rows (and their files). Used for one old version, or for a whole document with its versions.
  async remove(rows) {
    if (!Store.live) {
      const ids = new Set(rows.map((r) => r.id));
      Store.data.officeDocs = this.list().filter((r) => !ids.has(r.id));
      Store.save();
      return;
    }
    const paths = rows.map((r) => r.path).filter(Boolean);
    if (paths.length) await Live.sb.storage.from('files').remove(paths);
    const { error } = await Live.sb.from('office_docs').delete().in('id', rows.map((r) => r.id));
    if (error) throw error;
    await this.load();
  },

  // Word / Excel files download under their Hebrew name; the browser's download needs no pop-up permission.
  async download(doc) {
    if (!Store.live || !doc.path) { toast('בגרסה המלאה הקובץ יורד כאן'); return; }
    const name = `${doc.title}${doc.ext ? '.' + doc.ext : ''}`.replace(/[\\/:*?"<>|]+/g, '-');
    const { data, error } = await Live.sb.storage.from('files').createSignedUrl(doc.path, 600, { download: name });
    if (error || !data) { toast('ההורדה נכשלה: ' + (error ? error.message : '')); return; }
    location.href = data.signedUrl;
    toast('הקובץ ירד. לפתיחה לוחצים עליו בחלון ההורדות של הדפדפן');
  },

  async viewUrl(doc) {
    if (this.urls[doc.path]) return this.urls[doc.path];
    const { data } = await Live.sb.storage.from('files').createSignedUrl(doc.path, 60 * 60 * 12);
    if (data) this.urls[doc.path] = data.signedUrl;
    return data ? data.signedUrl : '';
  },
};

function officeExt(name) { const m = /\.([a-z0-9]{1,5})$/i.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
function officeInline(ext) { return ['pdf', 'jpg', 'jpeg', 'png', 'webp'].includes(String(ext).toLowerCase()); }
// File name to title: no extension, no trailing date ("... 24-08-26"), underscores as spaces.
function officeTitleFrom(name) { return (name || '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/_+/g, ' ').replace(/\s*\d{1,2}[-.]\d{1,2}[-.]\d{2,4}\s*$/, '').replace(/^טמפלייט( של)?\s+|\s+טמפלייט$/g, '').trim(); }
// A first guess at the category from the file name; Jorge can change it before uploading.
function officeGuessCat(name) {
  const n = name || '';
  if (/נייר מכתבים/.test(n)) return 'נייר מכתבים';
  if (/כתב כמויות/.test(n)) return 'כתבי כמויות';
  if (/מחירון|חשמל/.test(n)) return 'מחירונים וחשמל';
  if (/הצעת מחיר|פירוט עבודות/.test(n)) return 'הצעות מחיר';
  if (/קבלן|kablan/i.test(n)) return 'חוזים מול קבלנים';
  if (/הסכם|ליווי|תכנון ופיקוח/.test(n)) return 'הסכמים מול לקוחות';
  if (/מכתב|הודעת|aviso|ביטוח/i.test(n)) return 'מכתבים והודעות';
  return 'כללי';
}
function officeSize(b) { if (!b) return ''; return b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(b / 1024)) + 'KB'; }
function officeIco(ext) {
  const e = String(ext || '').toLowerCase();
  const label = e === 'docx' || e === 'doc' ? 'DOC' : e === 'xlsx' || e === 'xls' || e === 'csv' ? 'XLS' : (e || 'קובץ').toUpperCase().slice(0, 4);
  return `<div class="file-ico ${label === 'DOC' ? 'doc' : label === 'XLS' ? 'xls' : label === 'PDF' ? 'pdf' : ['JPG', 'JPEG', 'PNG', 'WEBP'].includes(label) ? 'img' : ''}">${esc(label)}</div>`;
}
function officeCats() {
  const extra = [...new Set(Office.current().map((r) => r.cat))].filter((c) => !OFFICE_CATS.includes(c));
  return [...OFFICE_CATS.slice(0, -1), ...extra, OFFICE_CATS[OFFICE_CATS.length - 1]];
}

// The "open" action: PDFs and pictures as a link that opens in a new tab, everything else downloads.
function officeOpenBtn(doc, label = 'פתיחה') {
  if (officeInline(doc.ext) && Store.live && Office.urls[doc.path]) return `<a class="btn btn-sm btn-ghost" href="${esc(Office.urls[doc.path])}" target="_blank" rel="noopener">${icon('eye')}${label}</a>`;
  return `<button class="btn btn-sm btn-ghost" data-odl="${esc(doc.id)}">${icon('download')}${officeInline(doc.ext) ? label : 'הורדה'}</button>`;
}

// The name itself opens the document too: that is where people click first.
function officeName(doc) {
  if (officeInline(doc.ext) && Store.live && Office.urls[doc.path]) return `<a class="doc-name" href="${esc(Office.urls[doc.path])}" target="_blank" rel="noopener">${esc(doc.title)}</a>`;
  return `<button class="link-btn doc-name" ${dvCan(doc.ext) ? 'data-oview' : 'data-odl'}="${esc(doc.id)}">${esc(doc.title)}</button>`;
}

function officeRow(doc) {
  const old = Office.versions(doc.group_id).length;
  const sub = [fmtDate(String(doc.created_at).slice(0, 10)), officeSize(doc.size), old ? `<button class="link-btn small" data-over="${esc(doc.group_id)}">${old === 1 ? 'גרסה קודמת אחת' : old + ' גרסאות קודמות'}</button>` : ''].filter(Boolean).join(' · ');
  return `<li class="row">${officeIco(doc.ext)}<div class="main-col"><div class="title">${officeName(doc)}</div><div class="sub">${sub}</div>${doc.note ? `<div class="sub" style="margin-top:2px">${esc(doc.note)}</div>` : ''}</div>
    <div class="end">${doc.fields && doc.fields.length ? `<button class="btn btn-sm btn-primary" data-ofill="${esc(doc.id)}">${icon('edit')}מילוי ללקוח</button>` : ''}${dvCan(doc.ext) ? `<button class="btn btn-sm btn-ghost" data-oview="${esc(doc.id)}">${icon('eye')}צפייה</button>` : ''}${officeOpenBtn(doc)}<button class="btn btn-sm btn-ghost" data-onew="${esc(doc.id)}">${icon('upload')}גרסה חדשה</button><button class="icon-btn" aria-label="עריכה" title="עריכה" data-oedit="${esc(doc.id)}">${icon('edit')}</button></div></li>`;
}

function officeView(doc) {
  if (!Store.live || !doc.path) { toast('בגרסה המלאה המסמך נפתח כאן'); return; }
  openDocView({ name: `${doc.title}.${doc.ext}`, path: doc.path, download: () => Office.download(doc) });
}

// The documents made for clients, kept with their quotes (see quote-files.js), under each client's name.
Office.loadClients = async function () {
  if (!Store.live || (this.clientsAt && Date.now() - this.clientsAt < 5000)) return false;
  this.clientsAt = Date.now();
  const { data, error } = await Live.sb.from('quotes').select('id, client, files:data->files, xl:data->xl').order('updated_at', { ascending: false });
  if (error) { toast('לא הצלחנו לטעון את מסמכי הלקוחות: ' + error.message); return false; }
  const next = (data || []).flatMap((q) => [...(q.files || []), ...(q.xl && q.xl.path ? [{ name: q.xl.file, path: q.xl.path, at: q.xl.at, xl: true }] : [])].map((f) => ({ ...f, client: q.client || 'לקוח ללא שם', quote: q.id })));
  const changed = JSON.stringify(next) !== JSON.stringify(this.clients);
  this.clients = next;
  return changed;
};
function officeClientsHtml(files) {
  const names = [...new Set(files.map((f) => f.client))].sort((a, b) => a.localeCompare(b, 'he'));
  return `<article class="card" style="margin-bottom:14px"><div class="card-pad" style="padding-bottom:6px"><h3 style="margin:0">${OFFICE_CLIENTS}</h3><p class="small muted" style="margin:4px 0 0">ההסכמים, הצעות המחיר והאקסל שנשמרו מתוך הצעת המחיר של כל לקוח.</p></div>
    ${names.map((n) => `<h4 class="of-client">${esc(n)}</h4><ul class="rows">${files.filter((f) => f.client === n).map((f) => { const i = Office.clients.indexOf(f), ext = officeExt(f.name); return `<li class="row">${officeIco(ext)}<div class="main-col"><div class="title"><button class="link-btn doc-name" data-cview="${i}">${esc(f.name.replace(/\.[a-z0-9]{1,5}$/i, ''))}</button></div><div class="sub">${f.at ? qfTime(f.at) : ''}${f.xl ? ' · האקסל שנטען' : ''}</div></div>
      <div class="end">${dvCan(ext) ? `<button class="btn btn-sm btn-ghost" data-cview="${i}">${icon('eye')}צפייה</button>` : ''}<button class="btn btn-sm btn-ghost" data-cdl="${i}">${icon('download')}הורדה</button><a class="btn btn-sm btn-ghost" href="#/bo-quotes?id=${esc(f.quote)}">להצעת המחיר</a></div></li>`; }).join('')}</ul>`).join('')}</article>`;
}

function openOfficeUpload(prev) {
  const cats = officeCats();
  formModal({
    title: prev ? `גרסה חדשה: ${prev.title}` : 'מסמך חדש',
    intro: prev ? 'הקובץ החדש יופיע כגרסה העדכנית. הגרסה הנוכחית תישמר ב"גרסאות קודמות".' : 'רק אתה רואה את המסמכים האלה. לא הלקוחות ולא הצוות.',
    fields: [
      { id: 'file', label: 'קובץ (Word, Excel, PDF)', type: 'file' },
      ...(prev ? [] : [
        { id: 'title', label: 'שם המסמך (אם ריק: שם הקובץ)', placeholder: 'למשל: הסכם התקשרות מול לקוחות' },
        { id: 'cat', label: 'קטגוריה', type: 'select', options: [...cats, ['__new', 'קטגוריה חדשה…']], value: cats[0] },
        { id: 'catnew', label: 'שם הקטגוריה החדשה (רק אם בחרת "קטגוריה חדשה")', placeholder: 'למשל: ביטוח' },
      ]),
      { id: 'note', label: 'הערה (לא חובה)', placeholder: prev ? 'למשל: עודכנו המחירים' : '' },
    ],
    submit: prev ? 'העלאת הגרסה' : 'העלאה',
    validate(v) {
      if (Store.live && !(v.file && v.file[0])) return 'צריך לבחור קובץ';
      if (!prev && v.cat === '__new' && !v.catnew) return 'צריך לכתוב את שם הקטגוריה החדשה';
      return '';
    },
    async onSave(v) {
      const file = v.file && v.file[0];
      try {
        if (prev) await Office.add({ file, title: prev.title, cat: prev.cat, note: v.note }, prev);
        else await Office.add({ file, title: v.title || officeTitleFrom(file && file.name) || 'מסמך', cat: v.cat === '__new' ? v.catnew.slice(0, 40) : v.cat, note: v.note });
        if (App.route.page === 'bo-office') App.render();
        return prev ? 'הגרסה החדשה עלתה' : 'המסמך עלה';
      } catch (e) { return 'ההעלאה נכשלה: ' + e.message; }
    },
  });
}

// New documents, one or many at once: pick the files, check the suggested name and category of each, upload.
function openOfficeBulk() {
  let files = [];
  const done = new Set(); // a retry after a failure skips what already went up
  const catOpts = (sel) => { const cats = officeCats(); return [...(cats.includes(sel) ? cats : [sel, ...cats]).map((c) => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`), '<option value="__new">קטגוריה חדשה…</option>'].join(''); };
  openModal({
    title: 'מסמכים חדשים',
    wide: true,
    body: `<p class="ink-2" style="margin-top:0">רק אתה רואה את המסמכים האלה, לא הלקוחות ולא הצוות. אפשר לבחור כמה קבצים ביחד (במחשב: Ctrl + לחיצה, או Ctrl+A בתיקייה). השם והקטגוריה מוצעים לפי שם הקובץ, ואפשר לשנות אותם לפני ההעלאה.</p>
      <label class="field"><span>קבצים (Word, Excel, PDF)</span><input class="input" type="file" id="ob-files" multiple></label>
      <div id="ob-list"></div><p class="form-hint" id="ob-msg"></p>`,
    foot: `<button class="btn btn-primary" id="ob-save" disabled>${icon('upload')}העלאה</button><button class="btn btn-ghost" data-close>ביטול</button>`,
    onOpen(el) {
      const list = el.querySelector('#ob-list');
      const save = el.querySelector('#ob-save');
      el.querySelector('#ob-files').onchange = (e) => {
        files = [...e.target.files];
        done.clear();
        save.disabled = !files.length;
        save.innerHTML = `${icon('upload')}העלאה${files.length > 1 ? ` (${files.length})` : ''}`;
        list.innerHTML = files.length ? `<ul class="rows ob-rows">${files.map((f, i) => `<li class="row">${officeIco(officeExt(f.name))}<div class="main-col">
            <input class="input" data-ot="${i}" value="${esc(officeTitleFrom(f.name))}" aria-label="שם המסמך">
            <div class="sub" style="margin-top:4px"><bdi>${esc(f.name)}</bdi> · ${officeSize(f.size)}</div></div>
            <div class="end"><select class="input" data-oc="${i}" aria-label="קטגוריה" style="width:auto">${catOpts(officeGuessCat(f.name))}</select></div></li>`).join('')}</ul>` : '';
        list.querySelectorAll('[data-oc]').forEach((s) => (s.onchange = () => {
          if (s.value !== '__new') return;
          const name = (prompt('שם הקטגוריה החדשה (מילה או שתיים)') || '').trim().slice(0, 40);
          if (!name) { s.selectedIndex = 0; return; }
          const o = document.createElement('option'); o.textContent = name; s.insertBefore(o, s.lastElementChild); s.value = name;
        }));
      };
      save.onclick = async () => {
        if (save.disabled || !files.length) return;
        save.disabled = true;
        const msg = el.querySelector('#ob-msg');
        const failed = [];
        for (let i = 0; i < files.length; i++) {
          if (done.has(i)) continue;
          msg.textContent = `מעלה ${i + 1} מתוך ${files.length}…`;
          const title = el.querySelector(`[data-ot="${i}"]`).value.trim() || officeTitleFrom(files[i].name) || 'מסמך';
          try { await Office.add({ file: files[i], title, cat: el.querySelector(`[data-oc="${i}"]`).value }); done.add(i); } catch (e) { failed.push(files[i].name + ': ' + e.message); }
        }
        if (failed.length) { msg.style.color = 'var(--st-red)'; msg.textContent = 'לא עלו: ' + failed.join(' · '); save.disabled = false; App.render(); return; }
        closeModal();
        toast(files.length > 1 ? `${files.length} מסמכים עלו` : 'המסמך עלה');
        if (App.route.page === 'bo-office') App.render();
      };
    },
  });
}

function openOfficeEdit(doc) {
  const cats = officeCats();
  formModal({
    title: 'עריכת פרטי המסמך',
    fields: [
      { id: 'title', label: 'שם המסמך', value: doc.title, required: true },
      { id: 'cat', label: 'קטגוריה', type: 'select', options: cats.includes(doc.cat) ? cats : [doc.cat, ...cats], value: doc.cat },
      { id: 'note', label: 'הערה', value: doc.note || '' },
    ],
    async onSave(v) {
      try { await Office.edit(doc, v); if (App.route.page === 'bo-office') App.render(); return 'נשמר'; } catch (e) { return 'השמירה נכשלה: ' + e.message; }
    },
  });
  const foot = document.querySelector('#fm-save').parentElement;
  const del = document.createElement('button');
  del.className = 'btn btn-quiet';
  del.style.marginInlineStart = 'auto';
  del.textContent = 'מחיקת המסמך';
  del.onclick = async () => {
    const all = (Office.list() || []).filter((r) => r.group_id === doc.group_id);
    if (!confirm(`למחוק את "${doc.title}"${all.length > 1 ? ` ואת ${all.length - 1} הגרסאות הקודמות שלו` : ''}? אי אפשר לשחזר.`)) return;
    try { await Office.remove(all); closeModal(); toast('המסמך נמחק'); App.render(); } catch (e) { toast('המחיקה נכשלה: ' + e.message); }
  };
  foot.appendChild(del);
}

function openOfficeVersions(groupId) {
  const cur = Office.current().find((r) => r.group_id === groupId);
  const fill = (el) => {
    const old = Office.versions(groupId);
    el.querySelector('.modal-body').innerHTML = old.length ? `<ul class="rows older-plans">${old.map((r) => `<li class="row">${officeIco(r.ext)}<div class="main-col"><div class="title">${fmtDate(String(r.created_at).slice(0, 10))}</div><div class="sub">${[officeSize(r.size), r.note ? esc(r.note) : ''].filter(Boolean).join(' · ')}</div></div>
      <div class="end"><button class="btn btn-sm btn-ghost" data-vdl="${esc(r.id)}">${icon('download')}${officeInline(r.ext) ? 'פתיחה' : 'הורדה'}</button><button class="icon-btn" aria-label="מחיקת הגרסה" title="מחיקת הגרסה" data-vdel="${esc(r.id)}">${icon('close')}</button></div></li>`).join('')}</ul>` : '<div class="empty">אין גרסאות קודמות</div>';
    el.querySelectorAll('[data-vdl]').forEach((b) => (b.onclick = async () => {
      const r = old.find((x) => String(x.id) === b.dataset.vdl);
      if (officeInline(r.ext) && Store.live) { const w = window.open('', '_blank'); const u = await Office.viewUrl(r); if (u) w.location = u; else w.close(); }
      else Office.download({ ...r, title: `${r.title} ${fmtDate(String(r.created_at).slice(0, 10)).replace(/\//g, '-')}` });
    }));
    el.querySelectorAll('[data-vdel]').forEach((b) => (b.onclick = async () => {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; toast('ללחוץ שוב כדי למחוק את הגרסה'); return; }
      try { await Office.remove([old.find((x) => String(x.id) === b.dataset.vdel)]); fill(el); App.render(); } catch (e) { toast('המחיקה נכשלה: ' + e.message); }
    }));
  };
  openModal({ title: `גרסאות קודמות: ${cur ? cur.title : ''}`, body: '', onOpen: fill });
}

/* ---------- auto-fill: a Word template with {fields} becomes a client's document ----------
   The template keeps Jorge's layout; {שם הלקוח} etc. are replaced in the browser (PizZip + docxtemplater, loaded only when needed).
   An empty field stays a "_____" line in the document, to be filled by hand. */
const OFFICE_LIBS = ['https://cdn.jsdelivr.net/npm/pizzip@3.3.0/dist/pizzip.min.js', 'https://cdn.jsdelivr.net/npm/docxtemplater@3.71.3/build/docxtemplater.min.js'];
let officeLibsP = null;
function officeLibs() {
  return officeLibsP || (officeLibsP = OFFICE_LIBS.reduce((p, src) => p.then(() => new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => { officeLibsP = null; no(new Error('לא הצלחנו לטעון את רכיב המילוי. בודקים את החיבור לאינטרנט ומנסים שוב.')); };
    document.head.appendChild(s);
  })), Promise.resolve()));
}

// The {fields} of a .docx, in the order they appear (body, headers and footers).
// {#list}…{/list} is a repeating part, filled by the screen that owns it, so neither it nor what is inside it is a field.
async function officeFields(buf) {
  await officeLibs();
  const zip = new PizZip(buf);
  const parts = Object.keys(zip.files).filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n));
  const text = parts.map((n) => zip.file(n).asText().replace(/<[^>]+>/g, '')).join(' ');
  return [...new Set([...text.replace(/\{#([^{}]+)\}[\s\S]*?\{\/\1\}/g, ' ').matchAll(/\{([^{}#/^]{1,40})\}/g)].map((m) => m[1].trim()).filter(Boolean))];
}

// Whom to fill for: the projects in the portal and the open items in "על הפרק".
function officeSources() {
  const out = [];
  const proj = (id, name, p, family) => out.push({ key: 'p' + id, label: `פרויקט: ${name}`, client: p.client || (family ? `משפחת ${family}` : ''), address: p.address || '', start: p.start || '', end: p.handover || '', amount: p.contract || '' });
  if (Store.live) (Live.rows || []).forEach((r) => proj(r.id, r.name, (r.data && r.data.project) || {}, r.family));
  else if (Store.data.project) proj(1, Store.data.project.name, Store.data.project, Store.data.project.family);
  (Leads.list() || []).filter((l) => l.status === 'lead' || l.status === 'hot' || l.status === 'won')
    .forEach((l) => out.push({ key: 'l' + l.id, label: `על הפרק: ${l.client}`, client: l.client || '', address: l.city || '', startMonth: l.start_month || '', months: l.duration_months || '', amount: l.amount || '' }));
  return out;
}

// What the portal already knows for a field name. Unknown names start empty.
function officePrefill(tag, s) {
  const t = tag.replace(/\s+/g, ' ');
  if (/^תאריך( החתימה| המכתב)?$/.test(t)) return fmtDate(TODAY);
  if (t === 'סוג השירות') return AGREE_SERVICE.home;
  if (!s) return '';
  const days = s.start && s.end ? daysBetween(s.start, s.end) : 0;
  const months = s.months || (days > 0 ? Math.max(1, Math.round(days / 30.4)) : '');
  const weeks = days > 0 ? Math.max(1, Math.round(days / 7)) : s.months ? Math.round(s.months * 4.33) : '';
  if (t === 'שם הלקוח') return s.client || '';
  if (t === 'כתובת') return s.address || '';
  if (t === 'תאריך התחלה') return s.start ? fmtDate(s.start) : s.startMonth ? s.startMonth.split('-').reverse().join('/') : '';
  if (t === 'משך') return months ? `${months} ${+months === 1 ? 'חודש' : 'חודשים'}` : '';
  if (t === 'מספר שבועות') return weeks ? String(weeks) : '';
  if (t === 'שווי השיפוץ') return s.amount ? moneyFmt(Math.round(moneyNum(s.amount) / (1 + QUOTE_VAT))) : ''; // the insurance letter says "plus VAT"
  if (/^(סכום התמורה|סכום)$/.test(t)) return s.amount ? moneyFmt(s.amount) : '';
  return '';
}

Office.templateBytes = async function (doc) {
  if (!Store.live || !doc.path) throw new Error('בהדגמה אין קובץ אמיתי למילוי');
  const { data, error } = await Live.sb.storage.from('files').download(doc.path);
  if (error) throw error;
  return data.arrayBuffer();
};

// need: a tag the template must have, or it is an older version of it. blob: true returns { name, blob } instead of downloading.
async function officeGenerate(doc, values, { need, blob: only } = {}) {
  await officeLibs();
  const zip = new PizZip(await Office.templateBytes(doc));
  const has = (tag) => zip.file('word/document.xml').asText().replace(/<[^>]+>/g, '').includes(`{${tag}}`);
  if (need && !has(need)) throw new Error(`ב"מסמכי המשרד" נמצאת גרסה ישנה של "${doc.title}". מעלים שם את התבנית החדשה בכפתור "גרסה חדשה", ומנסים שוב.`);
  // The agreement filled by hand, not from a quote: the fixed milestones, with lines for the amounts.
  if (has('#אבני דרך') && !values['אבני דרך']) {
    if (!Quotes.cat) await Quotes.load();
    values['אבני דרך'] = ((Quotes.cat && Quotes.cat.data.ms) || []).map((t) => agreeRow(t, '_____'));
  }
  const tpl = new window.docxtemplater(zip, { paragraphLoop: true, linebreaks: true, nullGetter: () => '_____' });
  tpl.render(values);
  agreeWaves(tpl.getZip());
  const blob = tpl.getZip().generate({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const who = values['שם הלקוח'] || '';
  const name = `${doc.title}${who ? ' - ' + who : ''}.docx`.replace(/[\\/:*?"<>|]+/g, '-');
  if (only) return { name, blob };
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return name;
}

async function openOfficeFill(doc) {
  officeLibs().catch(() => {}); // start loading the fill component while the form is open
  if (Store.live && !Leads.rows) await Leads.load();
  const srcs = officeSources();
  openModal({
    title: `מילוי: ${doc.title}`,
    body: `<p class="ink-2" style="margin-top:0">בוחרים לקוח, והפרטים שכבר יש עליו בפורטל ממולאים לבד. מה שחסר משלימים כאן. שדה שנשאר ריק יופיע במסמך כקו "_____" להשלמה ביד.</p>
      <label class="field"><span>לקוח</span><select class="input" id="off-src"><option value="">מילוי ידני</option>${srcs.map((s) => `<option value="${esc(s.key)}">${esc(s.label)}</option>`).join('')}</select></label>
      <div class="form-grid two" id="off-fields"></div><p class="form-hint" id="off-msg"></p>`,
    foot: `<button class="btn btn-primary" id="off-go">${icon('download')}הפקת המסמך</button><button class="btn btn-ghost" data-close>ביטול</button>`,
    onOpen(el) {
      const box = el.querySelector('#off-fields');
      const sel = el.querySelector('#off-src');
      const draw = () => {
        const s = srcs.find((x) => x.key === sel.value);
        box.innerHTML = doc.fields.map((f, i) => `<label class="field"><span>${esc(f)}</span><input class="input" data-ff="${i}" value="${esc(officePrefill(f, s))}"></label>`).join('');
      };
      draw();
      sel.onchange = draw;
      el.querySelector('#off-go').onclick = async (ev) => {
        const btn = ev.currentTarget;
        if (btn.disabled) return;
        btn.disabled = true;
        const msg = el.querySelector('#off-msg');
        msg.style.color = '';
        msg.textContent = 'מכין את המסמך…';
        const values = {};
        doc.fields.forEach((f, i) => { const v = el.querySelector(`[data-ff="${i}"]`).value.trim(); if (v) values[f] = v; });
        try {
          const name = await officeGenerate(doc, values);
          closeModal();
          toast(`הורד: ${name}. שומרים אותו בתיקיית הלקוח`);
        } catch (e) {
          msg.style.color = 'var(--st-red)';
          msg.textContent = 'ההפקה נכשלה: ' + (e.message || e);
          btn.disabled = false;
        }
      };
    },
  });
}

Pages['bo-office'] = (q) => {
  const head = (p) => `<div class="page-head"><div><h1>מסמכי המשרד</h1><p>${p}</p></div>${isJorge() ? `<button class="btn btn-accent" id="of-add">${icon('plus')}מסמך חדש</button>` : ''}</div>`;
  if (!isJorge()) return { title: 'מסמכי המשרד', html: head('המסמכים האלה פתוחים רק לחורחה.').replace(/<button[\s\S]*<\/button>/, ''), mount() {} };
  const all = Office.list();
  if (!all) return { title: 'מסמכי המשרד', html: head('טוען…'), mount() { Office.load().then(() => App.route.page === 'bo-office' && App.render()); } };
  const cur = Office.current();
  const cats = officeCats();
  const mine = Office.clients || [];
  const cat = q.cat && (cats.includes(q.cat) || q.cat === OFFICE_CLIENTS) ? q.cat : '';
  const term = (q.c || '').trim();
  const shown = cur.filter((r) => (!cat || r.cat === cat) && (!term || [r.title, r.cat, r.note].join(' ').includes(term)));
  const files = mine.filter((f) => (!cat || cat === OFFICE_CLIENTS) && (!term || `${f.client} ${f.name}`.includes(term)));
  const groups = cats.map((c) => [c, shown.filter((r) => r.cat === c).sort((a, b) => a.title.localeCompare(b.title, 'he'))]).filter(([, xs]) => xs.length);
  return {
    title: 'מסמכי המשרד',
    html: `
      ${head('תבניות והמסמכים הקבועים של המשרד: הסכמים, חוזים, הצעות מחיר, כתבי כמויות ומכתבים. רק אתה רואה אותם. כל מסמך מופיע בגרסה העדכנית, והקודמות נשמרות בצד. לחיצה על שם המסמך פותחת אותו לקריאה כאן בפורטל. כדי לערוך, מורידים אותו.')}
      <div class="chips" role="group" aria-label="סינון לפי קטגוריה">
        <button class="chip" aria-pressed="${!cat}" data-ocat="">הכל<span class="n">${cur.length + mine.length}</span></button>
        ${mine.length ? `<button class="chip" aria-pressed="${cat === OFFICE_CLIENTS}" data-ocat="${OFFICE_CLIENTS}">${OFFICE_CLIENTS}<span class="n">${mine.length}</span></button>` : ''}
        ${cats.filter((c) => cur.some((r) => r.cat === c)).map((c) => `<button class="chip" aria-pressed="${c === cat}" data-ocat="${esc(c)}">${esc(c)}<span class="n">${cur.filter((r) => r.cat === c).length}</span></button>`).join('')}
      </div>
      <div class="toolbar"><input class="input search-input" type="search" id="of-c" placeholder="חיפוש מסמך" value="${esc(term)}"></div>
      ${files.length ? officeClientsHtml(files) : ''}
      ${groups.length ? groups.map(([c, xs]) => `<article class="card" style="margin-bottom:14px"><div class="card-pad" style="padding-bottom:6px"><h3 style="margin:0">${esc(c)}</h3></div><ul class="rows">${xs.map(officeRow).join('')}</ul></article>`).join('')
        : files.length ? '' : `<div class="empty">${cur.length ? 'לא נמצאו מסמכים בחיפוש הזה' : 'עוד אין מסמכים. לוחצים על "מסמך חדש" ומעלים את הראשון.'}</div>`}`,
    mount(root) {
      root.querySelector('#of-add').onclick = () => openOfficeBulk();
      root.querySelectorAll('[data-ocat]').forEach((b) => (b.onclick = () => App.go('bo-office', { cat: b.dataset.ocat, c: term }, true)));
      const s = root.querySelector('#of-c');
      s.oninput = () => App.go('bo-office', { cat, c: s.value }, true);
      Office.loadClients().then((changed) => { if (changed && App.route.page === 'bo-office' && !modalStack.length) App.render(); });
      root.querySelectorAll('[data-cview]').forEach((b) => (b.onclick = () => qfOpen(mine[b.dataset.cview])));
      root.querySelectorAll('[data-cdl]').forEach((b) => (b.onclick = () => qfGet(mine[b.dataset.cdl])));
      const byId = (id) => cur.find((r) => String(r.id) === id);
      root.querySelectorAll('[data-odl]').forEach((b) => (b.onclick = () => Office.download(byId(b.dataset.odl))));
      root.querySelectorAll('[data-oview]').forEach((b) => (b.onclick = () => officeView(byId(b.dataset.oview))));
      root.querySelectorAll('[data-onew]').forEach((b) => (b.onclick = () => openOfficeUpload(byId(b.dataset.onew))));
      root.querySelectorAll('[data-oedit]').forEach((b) => (b.onclick = () => openOfficeEdit(byId(b.dataset.oedit))));
      root.querySelectorAll('[data-over]').forEach((b) => (b.onclick = () => openOfficeVersions(b.dataset.over)));
      root.querySelectorAll('[data-ofill]').forEach((b) => (b.onclick = () => openOfficeFill(byId(b.dataset.ofill))));
    },
  };
};
