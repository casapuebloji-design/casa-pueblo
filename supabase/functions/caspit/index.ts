// Caspit (כספית בענן) → the portal. See supabase/migrations/20261224000000_caspit.sql.
// Actions (POST JSON {action, ...}):
//   Jorge only (his portal login): status, connect {user, pwd, osek}, disconnect, customers, link {project_id, customer_id, customer_name}, unlink {project_id}, sync
//   pg_cron (header x-cron-secret): sync
// sync: for each linked project, every Caspit document of its customer that the portal has not seen yet
// (tax invoice, receipt, invoice-receipt, work order) is saved as a PDF in the project's documents, with a bell notification.
// Linking records the customer's existing documents as already seen, so only documents issued from then on are imported.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4';

const API = 'https://app.caspitweb.biz/api/v1';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const INV_CAT = 'חשבוניות קאסה פואבלו';
// TrxTypeId → how it appears in the portal
const KINDS: Record<number, { cat: string; name: string; note: (t: string) => string }> = {
  1: { cat: INV_CAT, name: 'חשבונית מס', note: (t) => `חשבונית חדשה מקאסה פואבלו: ${t}. היא נמצאת ב"מסמכים והסכמים" ובעמוד הכספים` },
  7: { cat: INV_CAT, name: 'חשבונית מס קבלה', note: (t) => `חשבונית חדשה מקאסה פואבלו: ${t}. היא נמצאת ב"מסמכים והסכמים" ובעמוד הכספים` },
  2: { cat: 'קבלות', name: 'קבלה', note: (t) => `קבלה חדשה מקאסה פואבלו: ${t}. היא נמצאת ב"מסמכים והסכמים"` },
  14: { cat: 'הזמנת עבודה', name: 'הזמנת עבודה', note: (t) => `הזמנת עבודה חדשה מקאסה פואבלו: ${t}. היא נמצאת ב"מסמכים והסכמים"` },
};

type Creds = { user: string; pwd: string; osek: string };
type Doc = { DocumentId: string; TrxTypeId: number; Number: string; Date: string; Total: number; CustomerId: string };

class CaspitError extends Error {
  code: string;
  constructor(msg: string, code = '') { super(msg); this.code = code; }
}
// Caspit refused the stored login itself: retrying every hour would lock the user, so the connection is dropped.
const LOGIN_REFUSED = ['BAD_PASSWORD', 'USER_LOCKED', 'USER_DOES_NOT_EXIST', 'OSEK'];

const LOGIN_WHY: Record<string, string> = {
  USER_DOES_NOT_EXIST: 'שם המשתמש לא קיים בכספית',
  BAD_PASSWORD: 'הסיסמה לא נכונה (או שאות גדולה/קטנה בשם המשתמש שונה)',
};

async function tokenOnce(c: Creds) {
  const r = await fetch(`${API}/Token?user=${encodeURIComponent(c.user)}&pwd=${encodeURIComponent(c.pwd)}&osekMorshe=${encodeURIComponent(c.osek || '')}`);
  const t = (await r.text()).trim();
  if (r.ok) return { token: t.replace(/^"|"$/g, '') };
  const result = (t.match(/Login Result=(\w+)/) || [])[1] || (/osekmorshe/i.test(t) ? 'OSEK' : '');
  console.log('caspit login refused', r.status, result || t.slice(0, 80).replace(/'[^']*'/g, "'…'")); // never the password
  return { status: r.status, result };
}

// Logs in to Caspit, once: Caspit locks a user after a few wrong passwords (USER_LOCKED), so never retry by ourselves.
// iPads capitalise the first letter of the user name, and Caspit then answers BAD_PASSWORD: the message says so.
async function caspitLogin(c: Creds): Promise<{ token: string; creds: Creds }> {
  const r = await tokenOnce(c);
  if (r.token) return { token: r.token, creds: c };
  if (r.result === 'OSEK') throw new CaspitError('כספית לא אישרה את מספר העוסק, או שאין לחשבון רישיון ל-API. אפשר גם להשאיר את מספר העוסק ריק', 'OSEK');
  if (r.result === 'USER_LOCKED') throw new CaspitError('המשתמש ננעל בכספית אחרי כמה ניסיונות כניסה שגויים. צריך לשחרר אותו בכספית (או דרך התמיכה שלהם) לפני שמנסים שוב', 'USER_LOCKED');
  if (r.result === 'BAD_PASSWORD' && c.user !== c.user.toLowerCase()) throw new CaspitError('כספית לא אישרה את הכניסה: הסיסמה לא נכונה, או ששם המשתמש נכתב באות גדולה. כדאי לבדוק לפני ניסיון נוסף, כי אחרי כמה ניסיונות שגויים כספית נועלת את המשתמש', 'BAD_PASSWORD');
  if (r.result === 'BAD_PASSWORD') throw new CaspitError('כספית לא אישרה את הכניסה: הסיסמה לא נכונה. כדאי לבדוק לפני ניסיון נוסף, כי אחרי כמה ניסיונות שגויים כספית נועלת את המשתמש', 'BAD_PASSWORD');
  if (LOGIN_WHY[r.result!]) throw new CaspitError(`כספית לא אישרה את הכניסה: ${LOGIN_WHY[r.result!]}`, r.result);
  throw new CaspitError(`כספית לא אישרה את הכניסה (${r.result || 'שגיאה ' + r.status})`);
}
const caspitToken = async (c: Creds) => (await caspitLogin(c)).token;

async function caspitGet(token: string, path: string, params: Record<string, string | number> = {}) {
  const qs = new URLSearchParams({ token, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  const r = await fetch(`${API}/${path}?${qs}`);
  if (!r.ok) throw new CaspitError(`כספית החזירה שגיאה ${r.status} (${path})`);
  return r.json();
}

// All pages of a list (pages start at 0).
async function caspitAll(token: string, path: string, params: Record<string, string | number> = {}, maxPages = 20) {
  const out: any[] = [];
  for (let page = 0; page < maxPages; page++) {
    const j = await caspitGet(token, path, { ...params, page });
    out.push(...(j.Results || []));
    if (page + 1 >= (j.TotalPages || 0)) break;
  }
  return out;
}

const customerDocs = (token: string, customerId: string): Promise<Doc[]> => caspitAll(token, 'Documents', { CustomerId: customerId });

async function getCreds(sb: SupabaseClient): Promise<Creds | null> {
  const { data } = await sb.rpc('caspit_get_secret', { secret_name: 'caspit_credentials' });
  if (!data) return null;
  try { const c = JSON.parse(data); return c && c.user ? c : null; } catch { return null; }
}

// Israel time, for the bell notification and the activity log ("YYYY-MM-DD HH:MM").
function israelNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

// "17/12316" → "12316" (the branch prefix is not part of the number people know).
const shortNo = (n: string) => String(n || '').replace(/^\d+\//, '');

async function sync(sb: SupabaseClient) {
  const creds = await getCreds(sb);
  if (!creds) return { imported: 0, skipped: 'not connected' };
  const { data: links } = await sb.from('caspit_links').select('project_id, customer_id, customer_name');
  if (!links || !links.length) {
    await sb.from('caspit_state').update({ last_sync_at: new Date().toISOString(), last_error: null, last_imported: 0 }).eq('id', 1);
    return { imported: 0 };
  }
  let imported = 0;
  const errors: string[] = [];
  let token = '';
  try { token = await caspitToken(creds); } catch (e) {
    const refused = e instanceof CaspitError && LOGIN_REFUSED.includes(e.code);
    if (refused) {
      await sb.rpc('caspit_set_secret', { secret_name: 'caspit_credentials', secret_value: '' });
      await sb.from('caspit_state').update({ caspit_user: null, osek: null, connected_at: null }).eq('id', 1);
    }
    const msg = refused ? `החיבור נותק כי כספית סירבה לפרטי הכניסה (אולי הסיסמה שונתה). צריך להתחבר מחדש. ${(e as Error).message}` : String((e as Error).message);
    await sb.from('caspit_state').update({ last_sync_at: new Date().toISOString(), last_error: msg }).eq('id', 1);
    throw e;
  }
  const { data: archived } = await sb.from('projects').select('id').eq('archived', true);
  const skip = new Set((archived || []).map((r) => r.id));
  for (const l of links) {
    if (skip.has(l.project_id)) continue;
    try {
      const docs = (await customerDocs(token, l.customer_id)).filter((d) => KINDS[d.TrxTypeId]);
      if (!docs.length) continue;
      const { data: seen } = await sb.from('caspit_docs').select('document_id').in('document_id', docs.map((d) => d.DocumentId));
      const known = new Set((seen || []).map((r) => r.document_id));
      // oldest first, so the newest ends up on top of the list
      const fresh = docs.filter((d) => !known.has(d.DocumentId)).sort((a, b) => String(a.Date).localeCompare(String(b.Date)));
      for (const d of fresh) {
        const r = await fetch(`${API}/Pdf/${encodeURIComponent(d.DocumentId)}?token=${encodeURIComponent(token)}`);
        if (!r.ok) throw new CaspitError(`לא הצלחתי להוריד את ה-PDF של ${d.Number} (${r.status})`);
        const pdf = new Uint8Array(await r.arrayBuffer());
        const no = shortNo(d.Number);
        const path = `${l.project_id}/${Date.now()}-caspit-${no.replace(/[^\w-]+/g, '_') || 'doc'}.pdf`;
        const up = await sb.storage.from('files').upload(path, pdf, { contentType: 'application/pdf' });
        if (up.error) throw up.error;
        const k = KINDS[d.TrxTypeId];
        const kindTitle = k.cat === INV_CAT ? 'חשבונית' : k.name;
        const title = no ? `${kindTitle} ${no}` : k.name;
        const date = String(d.Date || '').slice(0, 10) || israelNow().slice(0, 10);
        const stamp = Date.now();
        const doc: Record<string, unknown> = {
          id: `d${stamp}c`, cat: k.cat, title, date, type: 'PDF', size: (pdf.byteLength / 1048576).toFixed(1) + 'MB', path: 'f:' + path,
          caspit: { id: d.DocumentId, kind: k.name },
        };
        if (k.cat === INV_CAT) doc.inv = { no, amount: Math.round(Number(d.Total) || 0) };
        const when = israelNow();
        const ok = await sb.rpc('caspit_add_doc', {
          pid: l.project_id,
          rec: { document_id: d.DocumentId, trx_type: d.TrxTypeId, number: d.Number, doc_date: date, total: d.Total, path },
          doc,
          note: { id: `n${stamp}c`, text: k.note(title), when, read: false, link: 'documents' },
          log: { when, who: 'כספית', what: `מסמך מכספית: ${title}` },
        });
        if (ok.error) throw ok.error;
        if (ok.data) imported++;
        else await sb.storage.from('files').remove([path]); // already imported by a parallel run
      }
    } catch (e) {
      errors.push(`${l.customer_name || l.customer_id}: ${(e as Error).message}`);
    }
  }
  await sb.from('caspit_state').update({ last_sync_at: new Date().toISOString(), last_error: errors.length ? errors.join(' · ') : null, last_imported: imported }).eq('id', 1);
  return { imported, errors };
}

async function status(sb: SupabaseClient) {
  const [{ data: st }, { data: links }, { data: recent }] = await Promise.all([
    sb.from('caspit_state').select('caspit_user, osek, connected_at, last_sync_at, last_error, last_imported').eq('id', 1).maybeSingle(),
    sb.from('caspit_links').select('project_id, customer_id, customer_name, linked_at'),
    sb.from('caspit_docs').select('project_id, trx_type, number, doc_date, total, created_at').eq('imported', true).order('created_at', { ascending: false }).limit(15),
  ]);
  const creds = await getCreds(sb);
  return { connected: !!creds, ...(st || {}), links: links || [], recent: recent || [] };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    // pg_cron
    const cron = req.headers.get('x-cron-secret');
    if (cron) {
      const { data: secret } = await sb.rpc('caspit_get_secret', { secret_name: 'caspit_cron_secret' });
      if (!secret || cron !== secret) return json({ error: 'unauthorized' }, 401);
      return json(await sync(sb));
    }

    // Jorge
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = jwt ? await sb.auth.getUser(jwt) : { data: { user: null } };
    if (!u || !u.user) return json({ error: 'unauthorized' }, 401);
    const { data: prof } = await sb.from('profiles').select('is_admin').eq('id', u.user.id).maybeSingle();
    if (!prof || !prof.is_admin) return json({ error: 'רק חורחה יכול לנהל את החיבור לכספית' }, 403);

    if (action === 'status') return json(await status(sb));

    if (action === 'connect') {
      const creds = { user: String(body.user || '').trim(), pwd: String(body.pwd || ''), osek: String(body.osek || '').replace(/\D/g, '') };
      if (!creds.user || !creds.pwd) return json({ error: 'צריך למלא שם משתמש וסיסמה' }, 400);
      const ok = (await caspitLogin(creds)).creds; // throws with a clear message if Caspit refuses
      const { error } = await sb.rpc('caspit_set_secret', { secret_name: 'caspit_credentials', secret_value: JSON.stringify(ok) });
      if (error) throw error;
      await sb.from('caspit_state').update({ caspit_user: ok.user, osek: ok.osek || null, connected_at: new Date().toISOString(), last_error: null }).eq('id', 1);
      return json(await status(sb));
    }

    if (action === 'disconnect') {
      const { error } = await sb.rpc('caspit_set_secret', { secret_name: 'caspit_credentials', secret_value: '' });
      if (error) throw error;
      await sb.from('caspit_state').update({ caspit_user: null, osek: null, connected_at: null }).eq('id', 1);
      return json(await status(sb));
    }

    const creds = await getCreds(sb);
    if (!creds) return json({ error: 'כספית עוד לא מחוברת' }, 400);

    if (action === 'customers') {
      const token = await caspitToken(creds);
      const all = await caspitAll(token, 'Contacts', { pageSize: 500 }, 10);
      const list = all
        .map((c) => ({ id: c.ContactId, name: (c.BusinessName || c.Name || '').trim(), contact: (c.Name && c.BusinessName && c.Name !== c.BusinessName) ? c.Name : '', number: c.Number, city: c.City || '' }))
        .filter((c) => c.name)
        .sort((a, b) => a.name.localeCompare(b.name, 'he'));
      return json({ customers: list });
    }

    if (action === 'link') {
      const pid = String(body.project_id || ''), cid = String(body.customer_id || '');
      if (!pid || !cid) return json({ error: 'חסר פרויקט או לקוח' }, 400);
      const token = await caspitToken(creds);
      // Baseline: what the customer already has is marked as seen, so only new documents are imported.
      const docs = await customerDocs(token, cid);
      if (docs.length) {
        const { error } = await sb.from('caspit_docs').upsert(docs.map((d) => ({
          document_id: d.DocumentId, project_id: pid, trx_type: d.TrxTypeId, number: d.Number,
          doc_date: String(d.Date || '').slice(0, 10) || null, total: d.Total, imported: false,
        })), { onConflict: 'document_id', ignoreDuplicates: true });
        if (error) throw error;
      }
      const { error } = await sb.from('caspit_links').upsert({ project_id: pid, customer_id: cid, customer_name: String(body.customer_name || ''), linked_at: new Date().toISOString(), linked_by: u.user.id });
      if (error) throw error;
      return json({ ...(await status(sb)), baseline: docs.length });
    }

    if (action === 'unlink') {
      const { error } = await sb.from('caspit_links').delete().eq('project_id', String(body.project_id || ''));
      if (error) throw error;
      return json(await status(sb));
    }

    if (action === 'sync') {
      const r = await sync(sb);
      return json({ ...(await status(sb)), result: r });
    }

    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    const msg = String((e as Error).message || e);
    return json({ error: msg }, e instanceof CaspitError ? 502 : 500);
  }
});
