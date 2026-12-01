-- 01.12.2026: "version conflict" was raised with SQLSTATE 40001 (serialization_failure). PostgREST retries such
-- transactions by itself, and with a stale expected_version the retry never succeeds: every conflict became an endless
-- loop of save_project calls (~1/sec each). Over days they filled the connection pool, and on 30.11 every request,
-- including creating a new project, timed out (504). A plain error (P0001) goes straight back to the browser,
-- which reloads the project (Live.flush).
do $mig$
declare d text;
begin
  select pg_get_functiondef('public.save_project(uuid,jsonb,integer)'::regprocedure) into d;
  if position($q$errcode = '40001'$q$ in d) > 0 then
    d := replace(d, $q$raise exception 'version conflict' using errcode = '40001'$q$, $q$raise exception 'version conflict' using errcode = 'P0001', hint = 'reload'$q$);
    execute d;
  end if;
end $mig$;
