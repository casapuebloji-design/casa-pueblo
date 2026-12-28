// Email to the family for each new Casa Pueblo invoice, receipt or work order. See supabase/migrations/20261227000000_doc_mail.sql.
// Actions (POST JSON {action, ...}):
//   pg_cron / the projects trigger (header x-cron-secret): process
//   Jorge only (his portal login): status, set_key {key}, test, enable, disable, retry {id}, process
// The Resend API key is kept in Supabase Vault (resend_api_key) and is never sent back to the browser.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const FROM = 'Casa Pueblo <ji@casa-pueblo.co.il>';
const JORGE = 'ji@casa-pueblo.co.il';
const PORTAL = 'https://casapuebloji-design.github.io/casa-pueblo/app.html';
const LOGO = 'https://casapuebloji-design.github.io/casa-pueblo/assets/img/logo-trim.png';
const INV_CAT = 'חשבוניות קאסה פואבלו';
const MAX_ATTACH = 15 * 1024 * 1024; // Resend allows 40MB per email; bigger files go as a link only
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const fmtDate = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const ils = (n: number) => '₪' + Math.round(n).toLocaleString('en-US');
const FONT = 'font-family:Arial,Helvetica,sans-serif';

// What kind of document it is, in the words the family sees
function kindOf(doc: any): { noun: string; headline: string } {
  const k = doc.caspit?.kind;
  if (k === 2) return { noun: 'קבלה', headline: 'קבלה חדשה מקאסה פואבלו' };
  if (doc.cat === INV_CAT || k === 1 || k === 7) return { noun: 'חשבונית', headline: 'חשבונית חדשה מקאסה פואבלו' };
  return { noun: 'הזמנת עבודה', headline: 'הזמנת עבודה חדשה מקאסה פואבלו' };
}

function emailHtml(doc: any, project: string, attached: boolean): string {
  const { headline } = kindOf(doc);
  const amount = doc.inv && Number(doc.inv.amount) ? ils(Number(doc.inv.amount)) : '';
  const rows = [['פרויקט', project], ['מסמך', doc.title], ['תאריך', fmtDate(doc.date)], ...(amount ? [['סכום', amount]] : [])]
    .filter(([, v]) => v)
    .map(([k, v]) => {
      const val = k === 'סכום' ? `<span dir="ltr" style="unicode-bidi:embed;white-space:nowrap">\u202A${esc(v)}\u202C</span>` : esc(v);
      return `<tr><td style="padding:6px 0 6px 18px;color:#6b7280;white-space:nowrap;${FONT}">${esc(k)}</td><td style="padding:6px 0;font-weight:bold;color:#1e3554;${FONT}">${val}</td></tr>`;
    }).join('');
  // Built from tables: Outlook on Windows draws backgrounds and padding only on table cells, not on <div>s.
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f5f3ef">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f3ef" style="background:#f5f3ef"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" dir="rtl" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
  <tr><td dir="rtl" bgcolor="#ffffff" style="background:#ffffff;border:1px solid #e7e2d9;border-radius:14px;padding:28px 26px;text-align:right;color:#1f2937;font-size:15px;line-height:1.7;${FONT}">
    <img src="${LOGO}" alt="CASA PUEBLO" width="170" style="display:block;margin:0 0 18px auto;width:170px;max-width:170px;height:auto;border:0">
    <h1 style="font-size:20px;font-weight:normal;color:#1e3554;margin:0 0 14px;${FONT}">${esc(headline)}</h1>
    <p style="margin:0 0 12px">שלום,</p>
    <table role="presentation" dir="rtl" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 14px;font-size:15px;${FONT}">${rows}</table>
    <p style="margin:0 0 20px">${attached ? 'המסמך מצורף למייל הזה, והוא שמור גם' : 'המסמך שמור'} באזור האישי שלכם בפורטל, בעמוד "מסמכים והסכמים".</p>
    <table role="presentation" dir="rtl" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px"><tr><td bgcolor="#1e3554" style="background:#1e3554;border-radius:999px;padding:10px 24px;line-height:20px;mso-line-height-rule:exactly;${FONT}"><a href="${PORTAL}#/documents" style="color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;line-height:20px;${FONT}">לצפייה בפורטל</a></td></tr></table>
    <p style="margin:0;color:#4b5563;font-size:14px">לשאלות אפשר פשוט להשיב למייל הזה.</p>
  </td></tr>
  <tr><td dir="rtl" style="padding:16px 4px 0;text-align:right;font-size:13px;color:#6b7280;${FONT}">חורחה עברין · CASA PUEBLO · <span dir="ltr">052-6248756</span> · <a href="https://www.casa-pueblo.co.il" style="color:#b5562f;white-space:nowrap">casa-pueblo.co.il</a></td></tr>
</table>
</td></tr></table>
</body></html>`;
}

async function resendKey(sb: SupabaseClient): Promise<string> {
  const { data } = await sb.rpc('caspit_get_secret', { secret_name: 'resend_api_key' });
  return String(data || '');
}

async function resendSend(key: string, payload: Record<string, unknown>): Promise<{ id?: string; error?: string }> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const t = await r.text();
  let j: any = {};
  try { j = JSON.parse(t); } catch { /* not JSON */ }
  if (r.ok && j.id) return { id: j.id };
  const msg = String(j.message || t || r.status);
  console.log('resend refused', r.status, msg.slice(0, 300));
  if (r.status === 401 || /api key is invalid/i.test(msg)) return { error: 'Resend לא מכיר את המפתח. צריך ליצור מפתח חדש ב־Resend (API Keys) ולשמור אותו כאן שוב.' };
  if (/domain.*not verified|verify a domain|not verified/i.test(msg)) return { error: 'הדומיין casa-pueblo.co.il עוד לא מאומת ב־Resend. אחרי שספירו מוסיפים את רשומות ה־DNS, לוחצים ב־Resend על "I\'ve added the records" ומחכים לסימון Verified.' };
  if (r.status === 429) return { error: 'Resend ביקש להאט (יותר מדי מיילים בבת אחת). ננסה שוב בעוד כמה דקות.' };
  return { error: `Resend החזיר שגיאה: ${msg.slice(0, 200)}` };
}

const toB64 = (buf: Uint8Array) => { let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return btoa(s); };

async function sendOne(sb: SupabaseClient, key: string, row: any): Promise<void> {
  const doc = row.doc || {};
  const done = (patch: Record<string, unknown>) => sb.from('doc_mails').update(patch).eq('id', row.id);
  const [{ data: proj }, { data: inv }, { data: staff }] = await Promise.all([
    sb.from('projects').select('name, archived').eq('id', row.project_id).maybeSingle(),
    sb.from('invites').select('email').eq('project_id', row.project_id),
    sb.from('profiles').select('email').eq('is_staff', true),
  ]);
  if (!proj) { await done({ status: 'skipped', error: 'הפרויקט לא נמצא' }); return; }
  const staffSet = new Set((staff || []).map((p: any) => String(p.email || '').toLowerCase()));
  const to = [...new Set((inv || []).map((i: any) => String(i.email || '').trim().toLowerCase()).filter((e) => e.includes('@') && !staffSet.has(e)))];
  if (!to.length) { await done({ status: 'skipped', error: 'אין למי לשלוח: אף אחד מהמשפחה לא הוזמן לפרויקט הזה' }); return; }

  // the PDF, from the private bucket
  let attachments: unknown[] = [];
  const path = String(doc.path || '').replace(/^f:/, '');
  if (path && !/^https?:/.test(path)) {
    const { data: blob, error } = await sb.storage.from('files').download(path);
    if (!error && blob && blob.size <= MAX_ATTACH) {
      const ext = (path.split('.').pop() || 'pdf').toLowerCase();
      const name = `${String(doc.title || 'מסמך').replace(/[\\/:*?"<>|]/g, '').trim() || 'מסמך'}.${ext}`;
      attachments = [{ filename: name, content: toB64(new Uint8Array(await blob.arrayBuffer())) }];
    } else if (error) console.log('attachment download failed', path, error.message);
  }

  const { noun } = kindOf(doc);
  const subject = `${doc.title || noun} מקאסה פואבלו · ${proj.name}`;
  const r = await resendSend(key, { from: FROM, to, bcc: [JORGE], reply_to: JORGE, subject, html: emailHtml(doc, proj.name, attachments.length > 0), attachments });
  if (r.error) {
    await done({ status: 'failed', error: r.error, recipients: to });
    await sb.from('mail_state').update({ last_error: r.error }).eq('id', 1);
    return;
  }
  await done({ status: 'sent', sent_at: new Date().toISOString(), resend_id: r.id, recipients: to, error: attachments.length || !path ? null : 'נשלח בלי הקובץ המצורף (גדול מדי או לא נמצא), עם קישור לפורטל' });
  await sb.from('audit_log').insert({ project_id: row.project_id, actor: null, actor_email: 'mail', action: 'mail', detail: { doc: doc.title, to } });
  await sb.from('mail_state').update({ last_error: null }).eq('id', 1);
}

async function processQueue(sb: SupabaseClient): Promise<Record<string, unknown>> {
  const { data: st } = await sb.from('mail_state').select('*').eq('id', 1).maybeSingle();
  if (!st || !st.enabled) return { sent: 0, skipped: 'off' };
  const key = await resendKey(sb);
  if (!key) return { sent: 0, skipped: 'no key' };
  // documents from before sending was turned on are never sent
  await sb.from('doc_mails').update({ status: 'skipped', error: 'עלה לפני שהשליחה הופעלה' }).in('status', ['pending', 'failed']).lt('created_at', st.enabled_at);
  // a send that crashed midway
  await sb.from('doc_mails').update({ status: 'failed' }).eq('status', 'sending').lt('created_at', new Date(Date.now() - 10 * 60000).toISOString());
  const { data: rows } = await sb.from('doc_mails').select('*').in('status', ['pending', 'failed']).lt('attempts', 3)
    .gte('created_at', new Date(Date.now() - 3 * 86400000).toISOString()).order('id').limit(20);
  let sent = 0;
  for (const row of rows || []) {
    // claim it, so two runs at the same moment never send the same document twice
    const { data: claimed } = await sb.from('doc_mails').update({ status: 'sending', attempts: row.attempts + 1 })
      .eq('id', row.id).in('status', ['pending', 'failed']).select('*');
    if (!claimed || !claimed.length) continue;
    try { await sendOne(sb, key, claimed[0]); } catch (e) {
      await sb.from('doc_mails').update({ status: 'failed', error: String((e as Error).message || e).slice(0, 300) }).eq('id', row.id);
    }
    const { data: after } = await sb.from('doc_mails').select('status').eq('id', row.id).maybeSingle();
    if (after?.status === 'sent') sent++;
  }
  return { sent };
}

async function status(sb: SupabaseClient) {
  const [{ data: st }, { data: recent }, { data: projects }, { data: inv }, key] = await Promise.all([
    sb.from('mail_state').select('*').eq('id', 1).maybeSingle(),
    sb.from('doc_mails').select('id, project_id, doc, created_at, status, attempts, recipients, error, sent_at').order('id', { ascending: false }).limit(20),
    sb.from('projects').select('id, name').eq('archived', false),
    sb.from('invites').select('project_id, email'),
    resendKey(sb),
  ]);
  const who: Record<string, string[]> = {};
  (inv || []).forEach((i: any) => { (who[i.project_id] ||= []).push(i.email); });
  return {
    ...(st || {}),
    key_set: !!key,
    recent: (recent || []).map((r: any) => ({ ...r, title: r.doc?.title, doc: undefined })),
    projects: (projects || []).map((p: any) => ({ id: p.id, name: p.name, recipients: who[p.id] || [] })),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    const cron = req.headers.get('x-cron-secret');
    if (cron) {
      const { data: secret } = await sb.rpc('caspit_get_secret', { secret_name: 'mail_cron_secret' });
      if (!secret || cron !== secret) return json({ error: 'unauthorized' }, 401);
      return json(await processQueue(sb));
    }

    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = jwt ? await sb.auth.getUser(jwt) : { data: { user: null } };
    if (!u || !u.user) return json({ error: 'unauthorized' }, 401);
    const { data: prof } = await sb.from('profiles').select('is_admin').eq('id', u.user.id).maybeSingle();
    if (!prof || !prof.is_admin) return json({ error: 'רק חורחה יכול לנהל את המיילים ללקוחות' }, 403);

    if (action === 'status') return json(await status(sb));

    if (action === 'set_key') {
      const key = String(body.key || '').trim();
      if (!/^re_[A-Za-z0-9_]{10,}$/.test(key)) return json({ error: 'זה לא נראה כמו מפתח של Resend. מפתח מתחיל ב־re_ ומעתיקים אותו מ־Resend → API Keys מיד כשיוצרים אותו.' }, 400);
      const { error } = await sb.rpc('caspit_set_secret', { secret_name: 'resend_api_key', secret_value: key });
      if (error) throw error;
      await sb.from('mail_state').update({ key_set_at: new Date().toISOString(), last_error: null, last_test_ok: null }).eq('id', 1);
      return json(await status(sb));
    }

    if (action === 'test') {
      const key = await resendKey(sb);
      if (!key) return json({ error: 'קודם שומרים מפתח של Resend.' }, 400);
      const sample = { title: 'חשבונית 12345 (דוגמה)', date: new Date().toISOString().slice(0, 10), cat: INV_CAT, inv: { amount: 1000 } };
      const r = await resendSend(key, { from: FROM, to: [JORGE], subject: 'מייל בדיקה מהפורטל: כך הלקוח יראה חשבונית חדשה', html: emailHtml(sample, 'פרויקט לדוגמה', true) });
      await sb.from('mail_state').update({ last_test_at: new Date().toISOString(), last_test_ok: !r.error, last_error: r.error || null }).eq('id', 1);
      if (r.error) return json({ error: r.error }, 502);
      return json({ ...(await status(sb)), test_sent: true });
    }

    if (action === 'enable' || action === 'disable') {
      if (action === 'enable' && !(await resendKey(sb))) return json({ error: 'קודם שומרים מפתח של Resend.' }, 400);
      await sb.from('mail_state').update(action === 'enable' ? { enabled: true, enabled_at: new Date().toISOString() } : { enabled: false }).eq('id', 1);
      return json(await status(sb));
    }

    if (action === 'retry') {
      await sb.from('doc_mails').update({ status: 'pending', attempts: 0, error: null, created_at: new Date().toISOString() }).eq('id', Number(body.id)).in('status', ['failed', 'skipped']);
      const r = await processQueue(sb);
      return json({ ...(await status(sb)), result: r });
    }

    if (action === 'process') return json({ ...(await status(sb)), result: await processQueue(sb) });

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.log('doc-mail error', (e as Error).message);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
