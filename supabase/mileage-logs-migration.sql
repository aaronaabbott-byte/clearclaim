-- Mileage Log drafts. Run once in the Supabase SQL editor. Re-runnable.
--
-- Families build a mileage log over a whole month and attach supporting docs per
-- trip (a route map, attendance/enrollment proof, a receipt) as they go, so
-- nothing is forgotten at submission time. The trip rows — including references
-- to the uploaded files — live here so the draft survives across sessions and
-- devices. The actual files live in the "documents" storage bucket (same bucket
-- claims use); only their storage paths are stored in `trips`.
--
-- One active draft per user (primary key user_id); saving it as a travel claim
-- clears the row.
create table if not exists mileage_logs (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  kid_id        uuid,
  trip_kind     text,
  date          text,
  student_name  text,
  trips         jsonb,     -- [{id,date,startName,startAddr,endName,endAddr,roundTrip,miles,attachments:{map,attendance,receipt}}]
  updated_at    timestamptz not null default now()
);

alter table mileage_logs enable row level security;

drop policy if exists mileage_logs_own_all on mileage_logs;
create policy mileage_logs_own_all on mileage_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
