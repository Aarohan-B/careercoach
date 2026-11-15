-- Per-user rate limiting for the OpenAI-backed routes (/api/start, /api/respond).
--
-- No extra infrastructure: each call appends a row under the caller's own RLS
-- and counts that caller's rows in a sliding window. Users can insert and read
-- their own rows but cannot update or delete them, so they cannot reset their
-- own counter. (A guest can still mint a new anonymous user to get a fresh
-- counter, which is what CAPTCHA on anonymous sign-ins is for.)

create table public.api_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  route text not null check (route in ('start', 'respond')),
  created_at timestamptz not null default now()
);

comment on table public.api_usage is
  'One row per paid API call, for per-user sliding-window rate limits.';

create index api_usage_user_id_created_at_idx
  on public.api_usage (user_id, created_at desc);

alter table public.api_usage enable row level security;

create policy "api_usage: owner can read"
  on public.api_usage for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "api_usage: owner can record"
  on public.api_usage for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

revoke all on table public.api_usage from anon, authenticated;
grant select, insert on table public.api_usage to authenticated;
grant all on table public.api_usage to service_role;

-- Records one call and returns how many calls the caller has made in the last
-- p_window_seconds (this one included). SECURITY INVOKER: it runs under the
-- caller's RLS and can only ever touch the caller's own rows.
create function public.record_api_call(p_route text, p_window_seconds integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  insert into public.api_usage (user_id, route) values (v_uid, p_route);

  select count(*)::integer
  into v_count
  from public.api_usage
  where user_id = v_uid
    and created_at > now() - make_interval(secs => greatest(p_window_seconds, 1));

  return v_count;
end;
$$;

revoke execute on function public.record_api_call(text, integer) from public, anon;
grant execute on function public.record_api_call(text, integer) to authenticated, service_role;
