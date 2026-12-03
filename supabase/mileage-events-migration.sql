-- Mileage Log usage events. Run once in the Supabase SQL editor. Re-runnable.
--
-- A plain PDF/JPEG download happens entirely in the browser, so without this the
-- admin "Mileage logged" card can't see anyone who just downloads a log (which is
-- most people). The browser logs one row here each time a mileage file is
-- generated — download OR save — so admin reflects real usage. This is a usage
-- signal only; the saved travel claim (claims.miles) is what counts against caps.
create table if not exists mileage_events (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  kid_id        uuid,
  miles         numeric,
  reimbursement numeric,
  trips         int,
  kind          text,      -- 'pdf' | 'jpeg' | 'save'
  saved         boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists mileage_events_time_idx on mileage_events(created_at);
create index if not exists mileage_events_user_idx on mileage_events(user_id);

alter table mileage_events enable row level security;

-- A family logs its own events and can read its own. Admins read all via the
-- service role (which bypasses RLS), so there's no broad read policy here.
drop policy if exists mileage_events_own_insert on mileage_events;
drop policy if exists mileage_events_own_select on mileage_events;
create policy mileage_events_own_insert on mileage_events
  for insert with check (auth.uid() = user_id);
create policy mileage_events_own_select on mileage_events
  for select using (auth.uid() = user_id);
