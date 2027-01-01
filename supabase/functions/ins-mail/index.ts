// The letter to the insurance agent before the works start (js/quote-path.js). Jorge only, and only when he presses "send".
// POST {action: 'send', quote_id, path, file_name, subject, text, test}
//   path: the Word letter, already stored under quotes/internal/<quote_id>/. text: the email, plain, as Jorge saw it.
//   test: true sends to Jorge himself. Otherwise to the agent kept in quote_catalog.data.ins: the browser cannot choose the address.
// Sent through Resend with the key that doc-mail keeps in the vault. The same email is never sent twice within a day:
// the key below is made from its content, and a second try is answered by Resend without sending.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const FROM = 'Casa Pueblo <ji@casa-pueblo.co.il>';
const JORGE = 'ji@casa-pueblo.co.il';
const LOGO = 'https://casapuebloji-design.github.io/casa-pueblo/assets/img/logo-trim.png';
const FONT = 'font-family:Arial,Helvetica,sans-serif';
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const toB64 = (buf: Uint8Array) => { let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return btoa(s); };

// Plain on purpose: it should look like a letter from a person. Table cells, because Outlook pads only those.
function html(text: string): string {
  const body = text.trim().split(/\n{2,}/).map((p) => `<p dir="rtl" style="margin:0 0 14px;text-align:right;${FONT}">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td dir="rtl" style="padding:20px;text-align:right;color:#1f2937;font-size:15px;line-height:1.6;${FONT}">
${body}
<img src="${LOGO}" alt="CASA PUEBLO" width="170" style="display:block;margin:6px 0 10px auto;width:170px;height:auto;border:0">
<p dir="rtl" style="margin:0;text-align:right;color:#1f4e79;font-size:14px;${FONT}">זרחין 7, רעננה<br>נייד: <span dir="ltr">052-6248756</span><br><a href="mailto:${JORGE}" style="color:#0563c1">${JORGE}</a><br><a href="https://www.casa-pueblo.co.il" style="color:#0563c1">www.casa-pueblo.co.il</a></p>
</td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = jwt ? await sb.auth.getUser(jwt) : { data: { user: null } };
    if (!u || !u.user) return json({ error: 'unauthorized' }, 401);
    const { data: prof } = await sb.from('profiles').select('is_admin').eq('id', u.user.id).maybeSingle();
    if (!prof || !prof.is_admin) return json({ error: 'רק חורחה יכול לשלוח את המכתב' }, 403);

    const b = await req.json().catch(() => ({}));
    if (b.action !== 'send') return json({ error: 'unknown action' }, 400);
    const quote = String(b.quote_id || ''), path = String(b.path || ''), text = String(b.text || '').trim(), subject = String(b.subject || '').replace(/\s+/g, ' ').trim();
    if (!/^[0-9a-f-]{36}$/.test(quote) || !path.startsWith(`quotes/internal/${quote}/`) || path.includes('..') || !path.endsWith('.docx')) return json({ error: 'המכתב לא נמצא' }, 400);
    if (!text || !subject) return json({ error: 'חסר נוסח המייל' }, 400);

    const [{ data: cat }, { data: q }, { data: key }] = await Promise.all([
      sb.from('quote_catalog').select('ins:data->ins').eq('id', 1).maybeSingle(),
      sb.from('quotes').select('id, project_id').eq('id', quote).maybeSingle(),
      sb.rpc('caspit_get_secret', { secret_name: 'resend_api_key' }),
    ]);
    if (!q) return json({ error: 'הצעת המחיר לא נמצאה' }, 404);
    if (!key) return json({ error: 'השליחה במייל עוד לא הוגדרה (מיילים ללקוחות)' }, 400);
    const agent = String((cat as any)?.ins?.email || '').trim().toLowerCase();
    const to = b.test ? JORGE : agent;
    if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/.test(to)) return json({ error: 'כתובת המייל של סוכנת הביטוח חסרה או לא תקינה' }, 400);

    const { data: blob, error } = await sb.storage.from('files').download(path);
    if (error || !blob) return json({ error: 'קובץ המכתב לא נמצא, לכן לא נשלח כלום' }, 400);
    const name = (String(b.file_name || 'מכתב לחברת הביטוח.docx')).replace(/[\\/:*?"<>|]/g, '').trim();
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([quote, to, subject, text, b.test ? path : ''])));
    const once = [...new Uint8Array(hash)].map((x) => x.toString(16).padStart(2, '0')).join('');
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `ins-mail/${once}` },
      body: JSON.stringify({ from: FROM, to: [to], ...(b.test ? {} : { bcc: [JORGE] }), reply_to: JORGE, subject: (b.test ? 'ניסיון: ' : '') + subject, html: html(text), text, attachments: [{ filename: name, content: toB64(new Uint8Array(await blob.arrayBuffer())) }] }),
    });
    const t = await r.text();
    let j: any = {};
    try { j = JSON.parse(t); } catch { /* not JSON */ }
    if (!r.ok || !j.id) {
      if (r.status === 409) return json({ error: 'המייל הזה כבר נשלח היום, ולכן לא נשלח שוב. בדוק את העותק בתיבת המייל שלך.' }, 409);
      console.log('resend refused', r.status, t.slice(0, 300));
      return json({ error: `המייל לא נשלח: ${String(j.message || r.status).slice(0, 200)}` }, 502);
    }
    if (!b.test) await sb.from('audit_log').insert({ project_id: q.project_id, actor: u.user.id, actor_email: u.user.email, action: 'mail', detail: { doc: subject, to: [to] } });
    return json({ id: j.id, to });
  } catch (e) {
    console.log('ins-mail error', (e as Error).message);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
