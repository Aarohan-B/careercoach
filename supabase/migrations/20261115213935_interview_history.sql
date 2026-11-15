-- Interview history: profiles, sessions, turns, and per-dimension scores.
--
-- Access model
--   * Every table lives in `public` (exposed through the Data API) and has RLS
--     enabled, with one explicit policy per operation scoped to the owner.
--   * Policies target the `authenticated` role only. Anonymous sign-ins use that
--     same role (their JWT carries `is_anonymous: true`), so guests and full
--     accounts behave identically; the `anon` role (no session at all) gets no
--     grants and no policies, so it can read or write nothing.
--   * Grants are explicit: since 2026-10-30 Supabase no longer grants new public
--     tables to the API roles by default, and being explicit keeps local stacks
--     (which still do) at least privilege too.
--   * Child tables carry `user_id` so their policies never join. A composite
--     foreign key `(session_id, user_id) -> interview_sessions (id, user_id)`
--     means a child row can only point at a session owned by the same user its
--     own `user_id` names, and the policy pins that `user_id` to the caller, so
--     nobody can attach a row to someone else's session.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at honest.
-- ---------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function private.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user, created by trigger (anonymous users too).
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'One row per auth user (anonymous guests included), created by private.handle_new_user.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Runs as the function owner because the inserting role (supabase_auth_admin)
-- has no grant on public.profiles. It lives in the unexposed `private` schema,
-- pins search_path to '' and fully qualifies every name. Anonymous users have
-- empty metadata, which simply leaves display_name null.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(
    left(
      btrim(
        coalesce(
          new.raw_user_meta_data ->> 'full_name',
          new.raw_user_meta_data ->> 'name',
          ''
        )
      ),
      100
    ),
    ''
  );
begin
  if tg_op = 'INSERT' then
    insert into public.profiles (id, display_name)
    values (new.id, v_name)
    on conflict (id) do nothing;
  elsif v_name is not null then
    -- A guest who links Google later picks up their name, but a name the user
    -- already has is never overwritten.
    update public.profiles
    set display_name = v_name
    where id = new.id
      and display_name is null;
  end if;
  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create trigger on_auth_user_metadata_updated
  after update of raw_user_meta_data on auth.users
  for each row execute function private.handle_new_user();

alter table public.profiles enable row level security;

create policy "profiles: owner can read"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles: owner can update"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

-- ---------------------------------------------------------------------------
-- interview_sessions: one interview, its resume state, and the final report.
-- ---------------------------------------------------------------------------
create table public.interview_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,

  -- What the candidate picked on the setup screen.
  mode text not null
    check (mode in ('basic', 'detailed', 'fast', 'pressure', 'pinpoint')),
  occupation text not null check (char_length(occupation) between 1 and 200),
  -- Questions the interview asks: the stepper value, or 1 for Pinpoint.
  total_questions smallint not null check (total_questions between 1 and 10),
  -- Pinpoint takes; 1 for the other modes.
  total_takes smallint not null default 1 check (total_takes between 1 and 10),
  question_source text not null default 'generate'
    check (question_source in ('generate', 'own')),
  own_question text check (char_length(own_question) <= 4000),

  status text not null default 'in_progress'
    check (status in ('in_progress', 'completed', 'abandoned')),

  -- Resume state: everything page.tsx needs to put the candidate back on the
  -- question they were answering. Turns already given live in interview_turns.
  current_question text not null check (char_length(current_question) between 1 and 4000),
  q_count smallint not null default 1 check (q_count between 1 and 10),
  take smallint not null default 1 check (take between 1 and 10),
  probe_id text
    check (probe_id in ('relevance', 'substance', 'insight', 'impact', 'delivery')),
  probe_name text check (char_length(probe_name) <= 50),
  probe_depth smallint not null default 0 check (probe_depth between 0 and 10),

  -- Final report, filled in when status becomes 'completed'. The columns are
  -- for listing and filtering; `report` is the exact object the UI rendered.
  grade text check (grade in ('A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F')),
  total_score smallint check (total_score between 0 and 100),
  summary text,
  strengths text[] not null default '{}',
  improvements text[] not null default '{}',
  report jsonb check (report is null or jsonb_typeof(report) = 'object'),

  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,

  -- Target of the child tables' composite foreign keys.
  constraint interview_sessions_id_user_id_key unique (id, user_id),
  constraint interview_sessions_completed_has_report check (
    status <> 'completed'
    or (report is not null and grade is not null and total_score is not null and completed_at is not null)
  )
);

comment on table public.interview_sessions is
  'One interview per row: setup choices, resume state while in progress, and the report once completed.';

-- History list and the policy column: newest first, per user.
create index interview_sessions_user_id_started_at_idx
  on public.interview_sessions (user_id, started_at desc);

-- At most one interview in progress per user; that is the one the setup screen
-- offers to resume. Starting a new one abandons the old one first.
create unique index interview_sessions_one_in_progress_idx
  on public.interview_sessions (user_id)
  where status = 'in_progress';

create trigger interview_sessions_set_updated_at
  before update on public.interview_sessions
  for each row execute function private.set_updated_at();

alter table public.interview_sessions enable row level security;

create policy "interview_sessions: owner can read"
  on public.interview_sessions for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "interview_sessions: owner can create"
  on public.interview_sessions for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "interview_sessions: owner can update"
  on public.interview_sessions for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "interview_sessions: owner can delete"
  on public.interview_sessions for delete
  to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.interview_sessions from anon, authenticated;
grant select, insert, update, delete on table public.interview_sessions to authenticated;
grant all on table public.interview_sessions to service_role;

-- ---------------------------------------------------------------------------
-- interview_turns: one answered question (or Pinpoint take).
-- ---------------------------------------------------------------------------
create table public.interview_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  user_id uuid not null default auth.uid(),
  -- 0-based position in the session's history; with the unique constraint
  -- below, a retried save upserts instead of duplicating.
  turn_index smallint not null check (turn_index between 0 and 99),
  question text not null check (char_length(question) <= 4000),
  transcript text not null check (char_length(transcript) <= 20000),
  wpm smallint not null check (wpm between 0 and 1000),
  take smallint check (take between 1 and 10),
  -- Pressure: the weak area this answer's follow-up went after.
  probe_id text
    check (probe_id in ('relevance', 'substance', 'insight', 'impact', 'delivery')),
  probe_name text check (char_length(probe_name) <= 50),
  filler_rate numeric(5, 1) check (filler_rate >= 0),
  -- AnswerFeedback exactly as /api/respond returned it (scoring modes only).
  feedback jsonb check (feedback is null or jsonb_typeof(feedback) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint interview_turns_session_turn_key unique (session_id, turn_index),
  constraint interview_turns_session_owner_fkey
    foreign key (session_id, user_id)
    references public.interview_sessions (id, user_id)
    on delete cascade
);

comment on table public.interview_turns is
  'Answered questions of a session, in order. Audio is never stored; only the transcript.';

-- Covers the composite owner FK exactly (cascade deletes, FK checks).
create index interview_turns_session_id_user_id_idx
  on public.interview_turns (session_id, user_id);
-- Policy column.
create index interview_turns_user_id_idx on public.interview_turns (user_id);

create trigger interview_turns_set_updated_at
  before update on public.interview_turns
  for each row execute function private.set_updated_at();

alter table public.interview_turns enable row level security;

create policy "interview_turns: owner can read"
  on public.interview_turns for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "interview_turns: owner can create"
  on public.interview_turns for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "interview_turns: owner can update"
  on public.interview_turns for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- No delete grant or policy: turns go away with their session (cascade).
revoke all on table public.interview_turns from anon, authenticated;
grant select, insert, update on table public.interview_turns to authenticated;
grant all on table public.interview_turns to service_role;

-- ---------------------------------------------------------------------------
-- session_dimension_scores: the final report's rubric, one row per dimension,
-- so the per-dimension trend is a plain indexed query.
-- ---------------------------------------------------------------------------
create table public.session_dimension_scores (
  session_id uuid not null,
  user_id uuid not null default auth.uid(),
  dimension text not null
    check (dimension in ('relevance', 'substance', 'insight', 'impact', 'delivery')),
  -- null = the model abstained on this dimension; trends skip those rows.
  score smallint check (score between 1 and 20),
  note text not null default '' check (char_length(note) <= 2000),
  -- The session's completion time, copied here so the trend never joins.
  recorded_at timestamptz not null default now(),

  primary key (session_id, dimension),
  constraint session_dimension_scores_session_owner_fkey
    foreign key (session_id, user_id)
    references public.interview_sessions (id, user_id)
    on delete cascade
);

comment on table public.session_dimension_scores is
  'Final rubric scores per completed session, denormalised for the history trend.';

-- Trend query: one user's scored dimensions in time order. Partial, because
-- abstained (null) dimensions never appear in a trend.
create index session_dimension_scores_trend_idx
  on public.session_dimension_scores (user_id, dimension, recorded_at)
  where score is not null;
-- Covers the composite owner FK exactly (cascade deletes, FK checks).
create index session_dimension_scores_session_id_user_id_idx
  on public.session_dimension_scores (session_id, user_id);
-- Policy column for every other access path (including null scores).
create index session_dimension_scores_user_id_idx
  on public.session_dimension_scores (user_id);

alter table public.session_dimension_scores enable row level security;

create policy "session_dimension_scores: owner can read"
  on public.session_dimension_scores for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "session_dimension_scores: owner can create"
  on public.session_dimension_scores for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "session_dimension_scores: owner can update"
  on public.session_dimension_scores for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on table public.session_dimension_scores from anon, authenticated;
grant select, insert, update on table public.session_dimension_scores to authenticated;
grant all on table public.session_dimension_scores to service_role;
