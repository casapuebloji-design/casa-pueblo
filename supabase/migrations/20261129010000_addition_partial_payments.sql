-- Additions can be paid in parts (changes[].payments: [{date, amount}]). Like changes[].paid, only Jorge records them.
-- Applied by patching the current save_project in place.
do $mig$
declare d text;
begin
  select pg_get_functiondef('public.save_project(uuid,jsonb,integer)'::regprocedure) into d;
  if position($q$(n -> 'payments')$q$ in d) = 0 then
    if position($q$(n -> 'paid') is distinct from (o -> 'paid')$q$ in d) = 0 then raise exception 'pattern not found'; end if;
    d := replace(d, $q$(n -> 'paid') is distinct from (o -> 'paid')$q$, $q$(n -> 'paid') is distinct from (o -> 'paid') or (n -> 'payments') is distinct from (o -> 'payments')$q$);
    execute d;
  end if;
end $mig$;
