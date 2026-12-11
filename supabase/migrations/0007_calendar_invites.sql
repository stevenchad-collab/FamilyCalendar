-- Captured from production 2026-12-11; this table and function were originally created in the SQL editor.

create table if not exists calendar_invites (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references calendars on delete cascade,
  email text not null,
  role text not null default 'editor',
  invited_by uuid default auth.uid(),
  created_at timestamptz default now(),
  claimed_at timestamptz
);

alter table calendar_invites enable row level security;
drop policy if exists inv_member on calendar_invites;
create policy inv_member on calendar_invites for all
  using (is_member(calendar_id)) with check (is_member(calendar_id));

CREATE OR REPLACE FUNCTION public.claim_invites()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
declare uid uuid := auth.uid(); em text := lower(auth.jwt() ->> 'email');
begin
  if uid is null or em is null then return; end if;
  insert into calendar_members (calendar_id, user_id, role)
    select i.calendar_id, uid, case when i.role = 'viewer' then 'viewer' else 'editor' end
    from calendar_invites i
    where lower(i.email) = em and i.claimed_at is null
  on conflict (calendar_id, user_id) do nothing;
  update calendar_invites set claimed_at = now()
    where lower(email) = em and claimed_at is null;
end; $function$;
