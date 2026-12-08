-- =====================================================================
-- Team management from the portal: invites carry the person's name, so
-- the member row gets it whether they first sign in with a password the
-- admin set or with an email link.
-- =====================================================================

alter table public.team_invites add column if not exists full_name text
  check (full_name is null or char_length(full_name) between 1 and 80);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  invite public.team_invites%rowtype;
begin
  select * into invite from public.team_invites where email = lower(new.email);
  if not found then
    raise exception 'MADVERT_NOT_INVITED: % is not on the team invite list', new.email
      using errcode = 'P0001';
  end if;

  insert into public.team_members (id, email, full_name, role)
  values (
    new.id,
    lower(new.email),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(invite.full_name, ''),
      initcap(split_part(new.email, '@', 1))
    ),
    invite.role
  )
  on conflict (id) do nothing;

  update public.team_invites set accepted_at = now() where email = invite.email;
  return new;
end;
$$;

revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;
