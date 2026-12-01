-- Architecture, design and supervision payments (designMilestones): like casaMilestones, only Jorge changes them.
do $mig$
declare d text;
begin
  select pg_get_functiondef('public.save_project(uuid,jsonb,integer)'::regprocedure) into d;
  if position('designMilestones' in d) = 0 then
    d := replace(d, $q$if coalesce(old_d -> 'casaMilestones', '[]') is distinct from coalesce(new_data -> 'casaMilestones', '[]')$q$,
      $q$if coalesce(old_d -> 'casaMilestones', '[]') is distinct from coalesce(new_data -> 'casaMilestones', '[]') or coalesce(old_d -> 'designMilestones', '[]') is distinct from coalesce(new_data -> 'designMilestones', '[]')$q$);
    execute d;
  end if;
end $mig$;
