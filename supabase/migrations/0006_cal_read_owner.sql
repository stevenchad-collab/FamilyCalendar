-- Let owners read their own calendars even before their calendar_members row exists.
-- Fixes "new row violates row-level security policy for table calendars" on
-- insert(...).select(): RETURNING is checked against the SELECT policy, and
-- is_member(id) is false until the membership row is inserted afterwards.
drop policy if exists cal_read on calendars;
create policy cal_read on calendars for select using ((owner_id = auth.uid()) OR is_member(id));
