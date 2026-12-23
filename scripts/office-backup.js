// גיבוי "מסמכי המשרד" מהפורטל לתיקייה ב־OneDrive. רץ פעם בשבוע מ־Task Scheduler במחשב המשרד.
// שימוש: node scripts/office-backup.js [תיקיית יעד]
// הסיסמה של הגיבוי נמצאת רק במחשב הזה: %USERPROFILE%\.casa\office-backup-token (לא בריפו, הוא ציבורי).
// מה נשמר: כל מסמך בגרסה העדכנית תחת <קטגוריה>\<שם>.<סיומת>, גרסאות קודמות תחת <קטגוריה>\גרסאות קודמות\.
// מסמך שנמחק בפורטל לא נמחק מהגיבוי. קובץ שכבר הורד ולא השתנה לא יורד שוב.
const fs = require('fs');
const os = require('os');
const path = require('path');

const FN = 'https://yomliylemvynbjpowbkw.supabase.co/functions/v1/office-backup';
const DEST = process.argv[2] || 'C:\\OD\\OneDrive\\משרד\\טמפלייטים\\גיבוי מהפורטל';
const MANIFEST = path.join(DEST, '.backup-manifest.json');

const clean = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'מסמך';
const ddmmyy = (iso) => { const d = new Date(iso); return [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map((n) => String(n).padStart(2, '0')).join('-'); };

function relPath(doc) {
  const file = `${clean(doc.title)}${doc.superseded_at ? ' ' + ddmmyy(doc.created_at) : ''}${doc.ext ? '.' + doc.ext : ''}`;
  return doc.superseded_at ? path.join(clean(doc.cat), 'גרסאות קודמות', file) : path.join(clean(doc.cat), file);
}

function writeLog(lines) {
  fs.mkdirSync(DEST, { recursive: true });
  fs.writeFileSync(path.join(DEST, 'גיבוי אחרון.txt'), '\ufeff' + lines.join('\r\n') + '\r\n');
}

(async () => {
  const started = new Date();
  const stamp = started.toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });
  try {
    const token = fs.readFileSync(path.join(os.homedir(), '.casa', 'office-backup-token'), 'utf8').trim();
    const r = await fetch(FN, { method: 'POST', headers: { 'x-backup-token': token } });
    const body = await r.json();
    if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);

    const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : {};
    const used = new Set();
    let fresh = 0, moved = 0, same = 0;
    const failed = [];
    for (const doc of body.docs) {
      let rel = relPath(doc);
      // Two documents with the same name in one folder: the second gets a number.
      for (let n = 2; used.has(rel.toLowerCase()); n++) rel = rel.replace(/(\.[^.\\]+)?$/, ` (${n})$1`);
      used.add(rel.toLowerCase());
      const full = path.join(DEST, rel);
      const prev = manifest[doc.id];
      try {
        if (prev && prev.rel === rel && fs.existsSync(full) && (!doc.size || fs.statSync(full).size === Number(doc.size))) { same++; continue; }
        fs.mkdirSync(path.dirname(full), { recursive: true });
        // Renamed, moved to another category, or replaced by a newer version: move the file already backed up.
        if (prev && prev.rel !== rel && fs.existsSync(path.join(DEST, prev.rel)) && !fs.existsSync(full)) {
          fs.renameSync(path.join(DEST, prev.rel), full);
          moved++;
        } else {
          if (!doc.url) throw new Error('אין קישור להורדה');
          const res = await fetch(doc.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          fs.writeFileSync(full, Buffer.from(await res.arrayBuffer()));
          fresh++;
        }
        manifest[doc.id] = { rel, at: started.toISOString() };
      } catch (e) {
        failed.push(`${rel}: ${e.message}`);
      }
    }
    fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1));
    const lines = [
      `גיבוי מסמכי המשרד מהפורטל`,
      `תאריך: ${stamp}`,
      `מסמכים בפורטל: ${body.docs.length} (מתוכם ${body.docs.filter((d) => !d.superseded_at).length} עדכניים)`,
      `הורדו עכשיו: ${fresh} · הועברו/שונה שמם: ${moved} · ללא שינוי: ${same}`,
      ...(failed.length ? ['', `לא הצליחו (${failed.length}):`, ...failed] : ['', 'הכול תקין.']),
    ];
    writeLog(lines);
    console.log(lines.join('\n'));
    process.exit(failed.length ? 1 : 0);
  } catch (e) {
    writeLog(['גיבוי מסמכי המשרד מהפורטל', `תאריך: ${stamp}`, '', `הגיבוי נכשל: ${e.message}`]);
    console.error('backup failed:', e.message);
    process.exit(1);
  }
})();
