/* The client's documents made from a quote (quote, agreement): saved to the client's folder on the computer, and kept in the portal.
   The folder is chosen once per quote (Edge and Chrome on a computer); the browser remembers it on that computer only.
   Elsewhere (iPad, Firefox) the file goes to the regular downloads. The portal copy is under quotes/internal/, admin only:
   the family never sees it. data.files = [{ name, path, at }]. */

const qfDb = () => new Promise((ok, no) => {
  const q = indexedDB.open('casa-folders', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('dirs');
  q.onsuccess = () => ok(q.result);
  q.onerror = () => no(q.error);
});
async function qfStore(mode, run) {
  const db = await qfDb();
  try { return await new Promise((ok, no) => { const q = run(db.transaction('dirs', mode).objectStore('dirs')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); } finally { db.close(); }
}
const qfCan = () => typeof window.showDirectoryPicker === 'function';
const qfDir = (id) => (qfCan() ? qfStore('readonly', (s) => s.get(id)).catch(() => null) : Promise.resolve(null));

async function qfPick(id) {
  const dir = await window.showDirectoryPicker({ id: 'casa-clients', mode: 'readwrite' });
  await qfStore('readwrite', (s) => s.put(dir, id));
  return dir;
}
// Asked right at the click: the browser allows its permission question only then.
async function qfReady(id) {
  const dir = await qfDir(id);
  if (!dir) return null;
  const ask = { mode: 'readwrite' };
  if ((await dir.queryPermission(ask)) === 'granted' || (await dir.requestPermission(ask)) === 'granted') return dir;
  return null;
}
// Never over a file that is already there: Jorge may have changed it in Word.
async function qfWrite(dir, name, blob) {
  const dot = name.lastIndexOf('.'), base = name.slice(0, dot), ext = name.slice(dot);
  for (let i = 1; i < 200; i++) {
    const n = i === 1 ? name : `${base} (${i})${ext}`;
    try { await dir.getFileHandle(n); } catch (e) {
      if (e.name !== 'NotFoundError') throw e;
      const w = await (await dir.getFileHandle(n, { create: true })).createWritable();
      await w.write(blob); await w.close();
      return n;
    }
  }
  throw new Error('יש בתיקייה יותר מדי קבצים באותו שם');
}
function qfDownload(blob, name) {
  const url = URL.createObjectURL(blob), a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// make() builds the file. Returns what to tell Jorge.
async function qfSave(r, name, make) {
  let dir = null, note = '';
  try { dir = await qfReady(r.id); } catch (e) { note = ' לא הייתה גישה לתיקיית הלקוח.'; }
  const blob = await make();
  let where = '';
  if (dir) {
    try { where = `נשמר בתיקייה "${dir.name}": ${await qfWrite(dir, name, blob)}.`; } catch (e) { note = e.name === 'NotFoundError' ? ' תיקיית הלקוח לא נמצאה, צריך לבחור אותה שוב.' : ` השמירה בתיקיית הלקוח נכשלה (${e.message}).`; }
  }
  if (!where) { qfDownload(blob, name); where = `ירד לתיקיית ההורדות: ${name}.`; }
  try {
    const path = `quotes/internal/${r.id}/${Date.now()}.${name.split('.').pop()}`;
    const { error } = await Live.sb.storage.from('files').upload(path, blob, { contentType: blob.type || undefined });
    if (error) throw error;
    (r.data.files = r.data.files || []).unshift({ name, path, at: new Date().toISOString() });
    Quotes.mark('quote');
    where += ' עותק נשמר גם בפורטל.';
  } catch (e) { note += ' העותק בפורטל לא נשמר: ' + e.message; }
  return where + note;
}

const qfTime = (t) => { const x = new Date(t); return `${fmtDate(t.slice(0, 10))} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
async function qfGet({ path, name }) {
  const { data, error } = await Live.sb.storage.from('files').createSignedUrl(path, 60, { download: name });
  if (error) return toast('הקובץ לא נפתח: ' + error.message);
  const a = Object.assign(document.createElement('a'), { href: data.signedUrl }); document.body.appendChild(a); a.click(); a.remove();
}
// Word and Excel open for reading in the portal, anything else downloads.
const qfOpen = (f) => (dvCan(officeExt(f.name)) ? openDocView({ name: f.name, path: f.path, download: () => qfGet(f) }) : qfGet(f));

function qfHtml(r) {
  const d = r.data, files = d.files || [];
  return `<section class="card card-pad qf"><h3>${icon('documents', 'xs')} המסמכים של ${esc(r.client || 'הלקוח')}</h3>
    ${qfCan() ? `<p class="small" id="qf-dir">&nbsp;</p>` : ''}
    ${files.length || (d.xl && d.xl.path) ? `<ul>${files.map((f, i) => `<li><button class="link-btn" data-qf="${i}">${esc(f.name)}</button><span class="small muted">${qfTime(f.at)}</span><button class="link-btn small" data-qfdel="${i}">מחיקה</button></li>`).join('')}
      ${d.xl && d.xl.path ? `<li><button class="link-btn" data-qfx>${esc(d.xl.file)}</button><span class="small muted">האקסל שנטען</span></li>` : ''}</ul>` : '<p class="small muted">כאן יישמר כל מסמך שמורידים: הצעת המחיר וההסכם.</p>'}
    <p class="small muted">${icon('shield', 'xs')} רק אתה רואה אותם. הלקוח לא.</p></section>`;
}

function qfMount(root) {
  const r = Quotes.cur, box = root.querySelector('.qf');
  if (!box) return;
  const line = box.querySelector('#qf-dir');
  const show = async () => {
    if (!line) return;
    const dir = await qfDir(r.id);
    line.innerHTML = `${dir ? `המסמכים נשמרים בתיקייה <b>${esc(dir.name)}</b>` : 'המסמכים יורדים לתיקיית ההורדות'} <button class="btn btn-sm ${dir ? 'btn-ghost' : 'btn-primary'}" id="qf-pick">${dir ? 'החלפת תיקייה' : 'בחירת תיקיית הלקוח'}</button>`;
    line.querySelector('#qf-pick').onclick = async () => { try { await qfPick(r.id); toast('מעכשיו המסמכים של הלקוח נשמרים שם'); } catch (e) { if (e.name !== 'AbortError') toast('התיקייה לא נבחרה: ' + e.message); } show(); };
  };
  show();
  box.addEventListener('click', async (e) => {
    const x = e.target.dataset, files = r.data.files || [];
    if (x.qf !== undefined) qfOpen(files[x.qf]);
    if (x.qfx !== undefined) qfOpen({ path: r.data.xl.path, name: r.data.xl.file });
    if (x.qfdel !== undefined && confirm(`למחוק מהפורטל את "${files[x.qfdel].name}"? הקובץ שבתיקייה במחשב לא נמחק.`)) {
      const [f] = files.splice(+x.qfdel, 1);
      Quotes.mark('quote'); await Quotes.flush('quote');
      if (!Quotes.dirty.quote) Live.sb.storage.from('files').remove([f.path]);
      App.render();
    }
  });
}
