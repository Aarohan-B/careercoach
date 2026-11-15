-- RLS and integrity tests for the interview history schema.
-- Run with: npx supabase@2 test db   (needs the local stack: supabase start)
--
-- User A is a full account, user B an anonymous guest. Both use the
-- `authenticated` role, so B doubles as "another user" for every isolation check.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(54);

-- ---------------------------------------------------------------------------
-- Setup (as postgres)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, is_anonymous)
values
  ('11111111-1111-1111-1111-111111111111', 'a@example.com', '{"full_name": "Alex A"}', false),
  ('22222222-2222-2222-2222-222222222222', null, '{}', true);

select is(
  (select count(*)::int from pg_class
   where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity),
  0,
  'every table in public has RLS enabled'
);

select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public' and (qual = 'true' or with_check = 'true')),
  0,
  'no policy is a blanket using (true) / with check (true)'
);

select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public' and roles <> '{authenticated}'),
  0,
  'every policy targets the authenticated role only'
);

select is(
  (select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Alex A',
  'signup trigger creates a profile with the metadata name'
);

select ok(
  exists (select 1 from public.profiles where id = '22222222-2222-2222-2222-222222222222' and display_name is null),
  'signup trigger creates a profile for an anonymous user'
);

select ok(
  (select prosecdef and proconfig @> array['search_path=""']
   from pg_proc where oid = 'private.handle_new_user'::regproc),
  'handle_new_user is security definer with an empty search_path'
);

-- ---------------------------------------------------------------------------
-- User A creates a session with a turn and scores
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);

select lives_ok(
  $$ insert into public.interview_sessions (id, mode, occupation, total_questions, current_question)
     values ('aaaaaaaa-0000-0000-0000-000000000001', 'pressure', 'Engineer', 3, 'Tell me about a bug.') $$,
  'A can create a session (user_id defaults to auth.uid())'
);

select is(
  (select user_id from public.interview_sessions where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'session user_id defaulted to the caller'
);

select lives_ok(
  $$ insert into public.interview_turns (session_id, turn_index, question, transcript, wpm, probe_id, probe_name)
     values ('aaaaaaaa-0000-0000-0000-000000000001', 0, 'Tell me about a bug.', 'I fixed it.', 140, 'impact', 'Impact') $$,
  'A can add a turn to their own session'
);

select lives_ok(
  $$ insert into public.interview_turns (session_id, turn_index, question, transcript, wpm)
     values ('aaaaaaaa-0000-0000-0000-000000000001', 0, 'Tell me about a bug.', 'I fixed it, retried.', 141)
     on conflict (session_id, turn_index) do update set transcript = excluded.transcript, wpm = excluded.wpm $$,
  'saving the same turn_index again upserts'
);

select is(
  (select count(*)::int from public.interview_turns where session_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  1,
  'a retried turn save does not duplicate the turn'
);

select lives_ok(
  $$ insert into public.session_dimension_scores (session_id, dimension, score, note)
     values ('aaaaaaaa-0000-0000-0000-000000000001', 'relevance', 15, 'ok'),
            ('aaaaaaaa-0000-0000-0000-000000000001', 'insight', null, 'abstained') $$,
  'A can add dimension scores (including an abstained null) to their own session'
);

select throws_ok(
  $$ insert into public.interview_sessions (mode, occupation, total_questions, current_question)
     values ('basic', 'Engineer', 3, 'Second?') $$,
  '23505',
  null,
  'a user can have only one in-progress session'
);

select throws_ok(
  $$ update public.interview_sessions set status = 'completed'
     where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '23514',
  null,
  'a session cannot be completed without its report'
);

select throws_ok(
  $$ insert into public.interview_sessions (mode, occupation, total_questions, current_question, status)
     values ('bogus', 'Engineer', 3, 'Q', 'abandoned') $$,
  '23514',
  null,
  'mode is constrained to the five modes'
);

select throws_ok(
  $$ insert into public.session_dimension_scores (session_id, dimension, score)
     values ('aaaaaaaa-0000-0000-0000-000000000001', 'delivery', 21) $$,
  '23514',
  null,
  'dimension scores are constrained to 1-20'
);

select is(
  (select public.record_api_call('respond', 3600)), 1, 'record_api_call counts the first call'
);
select is(
  (select public.record_api_call('start', 3600)), 2, 'record_api_call counts calls across routes'
);

select throws_ok(
  $$ delete from public.api_usage $$,
  '42501',
  null,
  'a user cannot delete their own rate-limit rows'
);

-- ---------------------------------------------------------------------------
-- User B (anonymous guest) creates their own data
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated", "is_anonymous": true}', true);

select lives_ok(
  $$ insert into public.interview_sessions (id, mode, occupation, total_questions, total_takes, current_question, question_source, own_question)
     values ('bbbbbbbb-0000-0000-0000-000000000001', 'pinpoint', 'Designer', 1, 3, 'Why us?', 'own', 'Why us?') $$,
  'an anonymous user can create a session'
);

select lives_ok(
  $$ insert into public.interview_turns (session_id, turn_index, question, transcript, wpm, take)
     values ('bbbbbbbb-0000-0000-0000-000000000001', 0, 'Why us?', 'Because.', 120, 1) $$,
  'an anonymous user can add a turn to their own session'
);

-- Reads: B sees only B's rows.
select is((select count(*)::int from public.interview_sessions), 1, 'B sees only their own sessions');
select is((select count(*)::int from public.interview_turns), 1, 'B sees only their own turns');
select is((select count(*)::int from public.session_dimension_scores), 0, 'B sees none of A''s dimension scores');
select is((select count(*)::int from public.profiles), 1, 'B sees only their own profile');
select is((select count(*)::int from public.api_usage), 0, 'B sees none of A''s rate-limit rows');

-- Updates and deletes on A's rows touch nothing.
select is_empty(
  $$ update public.interview_sessions set occupation = 'hacked'
     where id = 'aaaaaaaa-0000-0000-0000-000000000001' returning id $$,
  'B cannot update A''s session'
);
select is_empty(
  $$ update public.interview_turns set transcript = 'hacked'
     where session_id = 'aaaaaaaa-0000-0000-0000-000000000001' returning id $$,
  'B cannot update A''s turns'
);
select is_empty(
  $$ update public.session_dimension_scores set score = 1
     where session_id = 'aaaaaaaa-0000-0000-0000-000000000001' returning dimension $$,
  'B cannot update A''s dimension scores'
);
select is_empty(
  $$ update public.profiles set display_name = 'hacked'
     where id = '11111111-1111-1111-1111-111111111111' returning id $$,
  'B cannot update A''s profile'
);
select is_empty(
  $$ delete from public.interview_sessions
     where id = 'aaaaaaaa-0000-0000-0000-000000000001' returning id $$,
  'B cannot delete A''s session'
);
select throws_ok(
  $$ delete from public.interview_turns where session_id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501',
  null,
  'nobody can delete turns directly (they go with their session)'
);
select throws_ok(
  $$ delete from public.session_dimension_scores where session_id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501',
  null,
  'nobody can delete dimension scores directly'
);

-- Inserts that name A, or point at A's session.
select throws_ok(
  $$ insert into public.interview_sessions (user_id, mode, occupation, total_questions, current_question, status)
     values ('11111111-1111-1111-1111-111111111111', 'basic', 'Spoof', 1, 'Q', 'abandoned') $$,
  '42501',
  null,
  'B cannot create a session owned by A'
);
select throws_ok(
  $$ insert into public.interview_turns (session_id, turn_index, question, transcript, wpm)
     values ('aaaaaaaa-0000-0000-0000-000000000001', 5, 'Q', 'injected', 100) $$,
  '23503',
  null,
  'B cannot attach a turn (as B) to A''s session'
);
select throws_ok(
  $$ insert into public.interview_turns (session_id, user_id, turn_index, question, transcript, wpm)
     values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 5, 'Q', 'injected', 100) $$,
  '42501',
  null,
  'B cannot attach a turn (as A) to A''s session'
);
select throws_ok(
  $$ insert into public.session_dimension_scores (session_id, dimension, score)
     values ('aaaaaaaa-0000-0000-0000-000000000001', 'delivery', 20) $$,
  '23503',
  null,
  'B cannot attach a dimension score to A''s session'
);
select throws_ok(
  $$ insert into public.api_usage (user_id, route)
     values ('11111111-1111-1111-1111-111111111111', 'respond') $$,
  '42501',
  null,
  'B cannot spend A''s rate limit'
);

-- Moving B's own rows onto A.
select throws_ok(
  $$ update public.interview_sessions set user_id = '11111111-1111-1111-1111-111111111111'
     where id = 'bbbbbbbb-0000-0000-0000-000000000001' $$,
  '42501',
  null,
  'B cannot hand their session to A'
);
select throws_ok(
  $$ update public.interview_turns set session_id = 'aaaaaaaa-0000-0000-0000-000000000001', turn_index = 50
     where session_id = 'bbbbbbbb-0000-0000-0000-000000000001' $$,
  '23503',
  null,
  'B cannot move their turn into A''s session'
);

select throws_ok(
  $$ select private.set_updated_at() $$,
  '42501',
  null,
  'the private schema is not callable from the API roles'
);

-- ---------------------------------------------------------------------------
-- No session at all: the anon role gets nothing.
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;

select throws_ok($$ select 1 from public.interview_sessions $$, '42501', null, 'anon cannot read sessions');
select throws_ok($$ select 1 from public.interview_turns $$, '42501', null, 'anon cannot read turns');
select throws_ok($$ select 1 from public.session_dimension_scores $$, '42501', null, 'anon cannot read dimension scores');
select throws_ok($$ select 1 from public.profiles $$, '42501', null, 'anon cannot read profiles');
select throws_ok($$ select 1 from public.api_usage $$, '42501', null, 'anon cannot read rate-limit rows');
select throws_ok(
  $$ insert into public.interview_sessions (user_id, mode, occupation, total_questions, current_question)
     values ('11111111-1111-1111-1111-111111111111', 'basic', 'Spoof', 1, 'Q') $$,
  '42501',
  null,
  'anon cannot create sessions'
);
select throws_ok(
  $$ select public.record_api_call('respond', 60) $$,
  '42501',
  null,
  'anon cannot call record_api_call'
);

-- ---------------------------------------------------------------------------
-- Back to A: their data is intact, and deleting a session cascades.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);

select is(
  (select occupation from public.interview_sessions where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'Engineer',
  'A''s session survived B''s attempts unchanged'
);
select is(
  (select transcript from public.interview_turns where session_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'I fixed it, retried.',
  'A''s turn survived B''s attempts unchanged'
);
select lives_ok(
  $$ update public.interview_sessions
     set status = 'completed', grade = 'B', total_score = 84, report = '{"grade": "B"}', completed_at = now()
     where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  'A can complete their session with a report'
);
select lives_ok(
  $$ delete from public.interview_sessions where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  'A can delete their own session'
);

reset role;
select is(
  (select count(*)::int from public.interview_turns where session_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  + (select count(*)::int from public.session_dimension_scores where session_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  0,
  'deleting a session cascades to its turns and dimension scores'
);
select is(
  (select count(*)::int from public.interview_turns where session_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  1,
  'deleting A''s session leaves B''s data alone'
);

select * from finish();
rollback;
