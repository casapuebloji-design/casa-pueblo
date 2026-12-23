// Weekly backup of "מסמכי המשרד" to Jorge's OneDrive (scripts/office-backup.js on the office computer).
// Read-only: lists office_docs and returns short-lived download links. Nothing else in the project is reachable.
// Auth: header x-backup-token; its sha256 is kept in app_settings.office_backup_token_sha256
// (the token itself lives only on the office computer, in %USERPROFILE%\.casa\office-backup-token).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  try {
    const token = req.headers.get('x-backup-token') || '';
    if (token.length < 30) return json({ error: 'unauthorized' }, 401);
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: setting } = await sb.from('app_settings').select('value').eq('key', 'office_backup_token_sha256').maybeSingle();
    if (!setting || !same(await sha256(token), String(setting.value))) return json({ error: 'unauthorized' }, 401);

    const { data: rows, error } = await sb.from('office_docs').select('id, group_id, cat, title, ext, size, path, superseded_at, created_at').order('created_at');
    if (error) throw error;
    const docs = (rows || []).filter((r) => String(r.path).startsWith('office/'));
    const urls: Record<string, string> = {};
    for (let i = 0; i < docs.length; i += 100) {
      const { data } = await sb.storage.from('files').createSignedUrls(docs.slice(i, i + 100).map((r) => r.path), 600);
      (data || []).forEach((x) => { if (x.signedUrl && x.path) urls[x.path] = x.signedUrl; });
    }
    return json({ docs: docs.map(({ path, ...r }) => ({ ...r, url: urls[path] || null })) });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
