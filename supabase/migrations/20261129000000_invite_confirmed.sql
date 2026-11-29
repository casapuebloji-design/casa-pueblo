-- An invited client gets a ready, confirmed account at invite time. The login email that follows is then the
-- regular login link (Magic Link template), never the "Confirm signup" email, whose body arrived without a link (26.11.2026).
create or replace function public.invite_member(pid uuid, member_email text, member_role text default 'בן משפחה')
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid; em text := lower(trim(member_email));
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  insert into invites (project_id, email, role) values (pid, em, member_role)
  on conflict (project_id, email) do update set role = excluded.role;
  select id into uid from auth.users where lower(email) = em;
  if uid is not null then
    insert into project_members (project_id, user_id, role) values (pid, uid, member_role)
    on conflict (project_id, user_id) do update set role = excluded.role;
    update invites set accepted_at = now() where project_id = pid and email = em;
    -- someone who never clicked the old confirmation email: confirm now, so the login link works
    update auth.users set email_confirmed_at = now() where id = uid and email_confirmed_at is null;
    return 'added';
  end if;
  uid := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em, '', now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, 'email', jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true), null, now(), now());
  -- the on_auth_user_created trigger adds the profile and the project membership from the invite
  insert into audit_log (project_id, actor, action, detail) values (pid, auth.uid(), 'invite', jsonb_build_object('email', em));
  return 'invited';
end $$;
