-- Grade Tracker (grades 6–12) + High School Transcript.
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- Two tables, both owned by the signed-in parent through row-level security:
--   transcript_profiles  one row per student: transcript header fields
--   transcript_courses   one row per course, grades 6–12
--
-- Note on names: the transcript keeps its own `student_full_name` (the legal
-- name printed on the transcript). The app prefills it from kids.first_name +
-- kids.last_name when last_name exists, but never depends on that column.

-- ---------------------------------------------------------------------------
-- transcript_profiles
-- ---------------------------------------------------------------------------
create table if not exists transcript_profiles (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users(id) on delete cascade,
  kid_id                uuid not null references kids(id) on delete cascade,
  student_full_name     text,
  student_address       text,
  student_phone         text,
  student_email         text,
  parent_guardian_name  text,            -- printed in Student Information (defaults to the administrator)
  date_of_birth         text,            -- optional; stored as entered (YYYY-MM-DD from the date picker)
  graduation_date       text,            -- expected or actual, e.g. "May 2028"
  school_name           text,            -- homeschool name, e.g. "Abbott Home Academy"
  school_address        text,
  school_phone          text,
  school_email          text,
  administrator_name    text,            -- parent/administrator who signs the transcript
  grading_scale         jsonb,           -- [{letter, min, points}]; null = standard 10-point 4.0 scale
  weighted_gpa_enabled  boolean not null default true,
  weighting_method      text not null default 'bonus',  -- bonus (+0.5 H / +1.0 AP, DE) | ar5 (Arkansas 5.0) | ar6 (Arkansas 6.0, class of 2031+)
  test_scores           jsonb not null default '[]'::jsonb,  -- [{test, score, date}] e.g. ACT, SAT, CLT
  notes                 text,            -- honors, awards, other notes (one per line)
  transcript_layout     text not null default 'grade',  -- grade | subject
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- Columns added after the first draft of this file (keeps re-runs safe).
alter table transcript_profiles add column if not exists student_address text;
alter table transcript_profiles add column if not exists student_phone text;
alter table transcript_profiles add column if not exists student_email text;
alter table transcript_profiles add column if not exists parent_guardian_name text;
alter table transcript_profiles add column if not exists transcript_layout text not null default 'grade';
alter table transcript_profiles add column if not exists weighting_method text not null default 'bonus';

-- One profile per student (the app upserts on kid_id).
create unique index if not exists transcript_profiles_kid_id_key on transcript_profiles(kid_id);
create index if not exists transcript_profiles_user_id_idx on transcript_profiles(user_id);

alter table transcript_profiles enable row level security;

drop policy if exists transcript_profiles_own_all on transcript_profiles;
create policy transcript_profiles_own_all on transcript_profiles
  for all using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from kids k where k.id = kid_id and k.user_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- transcript_courses
-- ---------------------------------------------------------------------------
create table if not exists transcript_courses (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null references auth.users(id) on delete cascade,
  kid_id                    uuid not null references kids(id) on delete cascade,
  grade_level               integer not null check (grade_level between 6 and 12),
  school_year               text,        -- e.g. "2026–2027"
  term                      text not null default 'Full Year'
                              check (term in ('Full Year', 'Fall', 'Spring', 'Summer')),
  subject_area              text,        -- English, Math, Science, Social Studies, Foreign Language, Fine Arts, Electives, PE/Health, Bible/Other
  course_title              text not null,
  course_level              text not null default 'Standard'
                              check (course_level in ('Standard', 'Honors', 'AP', 'Dual Enrollment')),
  letter_grade              text check (letter_grade is null or letter_grade in
                              ('A+','A','A-','B+','B','B-','C+','C','C-','D+','D','D-','F','P','IP')),
  numeric_grade             numeric check (numeric_grade is null or (numeric_grade >= 0 and numeric_grade <= 100)),
  credits                   numeric not null default 1.0 check (credits > 0 and credits <= 10),
  include_on_hs_transcript  boolean not null default true,  -- app sets false for 6–8 unless the parent marks HS credit
  institution               text,        -- optional: college / provider / exam (CLEP); printed as a footnote
  college_credit_hours      numeric check (college_credit_hours is null or (college_credit_hours > 0 and college_credit_hours <= 30)),  -- dual/concurrent credit: semester hours earned at the college
  sort_order                integer,
  created_at                timestamptz not null default now()
);

alter table transcript_courses add column if not exists institution text;
alter table transcript_courses add column if not exists college_credit_hours numeric;

create index if not exists transcript_courses_kid_idx on transcript_courses(kid_id, grade_level, sort_order);
create index if not exists transcript_courses_user_id_idx on transcript_courses(user_id);

alter table transcript_courses enable row level security;

drop policy if exists transcript_courses_own_all on transcript_courses;
create policy transcript_courses_own_all on transcript_courses
  for all using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from kids k where k.id = kid_id and k.user_id = auth.uid())
  );
