# Supabase integration

Auth, saved interviews, resume, and a history dashboard for Career Coach.
Branch: `supabase-integration`.

## Findings (investigation, 2026-11-15)

- **Next.js 16.3.2** (App Router, React 19, Turbopack). `middleware.ts` is now
  **`proxy.ts`** (`export function proxy`, Node runtime by default). `cookies()`
  is async. Server Functions are reachable by direct POST, so each one must
  verify the caller itself (`node_modules/next/dist/docs/01-app/01-getting-started/07-mutating-data.md`).
  `error.js` receives `retry()` (16.2+).
- **@supabase/ssr 0.12.7 / supabase-js 2.119.0**, installed but unused before.
  Current docs (fetched from supabase.com, not from memory):
  - Protect pages/data with **`getClaims()`**: it verifies the JWT signature
    (locally via JWKS with asymmetric keys; otherwise through the Auth server).
    Never trust `getSession()` on the server. `getUser()` only when a fresh
    user record is needed.
  - Cookie pattern: `getAll` / `setAll(cookiesToSet, headers)`. The second
    argument carries `Cache-Control/Expires/Pragma` no-store headers that the
    proxy must copy onto the response.
  - Keys: `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
    (`sb_publishable_…`). No secret / service-role key anywhere.
  - **Breaking (2026-10-30, all projects):** new `public` tables are *not*
    exposed to the Data API by default; explicit `GRANT`s are required.
  - Anonymous users use the `authenticated` role with an `is_anonymous` claim.
    Converting them requires **manual linking** to be enabled.
- **Shared types**: `Turn`/`Report` lived only inside `app/page.tsx` (and a
  copy in `/api/respond`). `RubricScore`, `DimensionId`, `AnswerFeedback`,
  `FillerHit` are exported from `lib/`. The shared shapes now live in
  `lib/interview.ts`; `lib/` scoring logic is untouched.
- **Tooling**: no Docker, no global Supabase CLI. The CLI runs via
  `npx supabase@2` (v2.122.1; v3 is out, local-by-default). The CLI is **not
  logged in** (no access token), so no `link` / `db push` / remote type
  generation from here.

## Sign-in required (2026-11-18)

The app now requires an account; guest (anonymous) use is switched off.

- `proxy.ts` redirects every page request without a signed-in, non-anonymous
  session to `/login?next=…`. Public: `/login` and `/auth/*`. `/api/*` is not
  redirected; those routes answer 401 themselves. With the Supabase env vars
  missing the proxy returns 503 (fail closed).
- `getAuthedUser()` treats an anonymous session as signed out, so pages, API
  routes and Server Functions all reject leftover guest sessions.
- Hosted auth config: anonymous sign-ins and manual linking **off**;
  `site_url` = `https://careercoach-taupe.vercel.app`; redirect URLs include
  production, Vercel previews (`https://careercoach-*-aarohan2.vercel.app/**`)
  and localhost.
- The guest-related rows in the tables below describe the earlier design; any
  guest data already saved stays in the database, unreachable from the app.

## Email and sign-in flow (2026-11-25)

- Auth email goes through **Resend SMTP** (`smtp.resend.com:465`, sender
  `no-reply@trycareercoach.com`). The API key lives in `supabase/.env`
  (`RESEND_API_KEY`, git-ignored) and is sent as a secret by `config push`.
- `site_url` is `https://www.trycareercoach.com`, so every email link points
  there. Branded token-hash templates are live (`supabase/templates/`).
- Sign-up shows "check your inbox" and waits. The email link opens
  `/auth/confirm` → `/auth/confirmed`, which tells the waiting tab over a
  `BroadcastChannel` (`lib/auth-channel.ts`); that tab signs in and continues,
  and the link's tab closes itself after a 4s countdown. With no waiting tab
  (another browser or device) it continues into the app instead.
- A failed sign-in shows a "create an account / reset password" prompt.
  Supabase gives the same error for an unknown email and a wrong password (no
  account enumeration), so the prompt offers both.

## Decisions

| Topic | Decision |
|---|---|
| Persistence timing | Session row created once the first question is known; each turn upserted after `/api/respond` succeeds; session completed with report + dimension rows. `/api/respond` contract unchanged. |
| Where writes run | Server Functions (`app/actions/interview.ts`) using the cookie-bound server client under RLS. No service-role key. |
| Guests | Supabase anonymous sign-in, started **in the browser** on first load (not in `proxy.ts`, so crawlers never mint users). Upgrade by `updateUser({ email })`, then `updateUser({ password })` once the email is confirmed (Supabase requires that order for anonymous users): same `auth.uid()`, nothing to migrate. |
| API protection | `/api/start` and `/api/respond` return **401** without a `getClaims()`-verified session, **429** above a per-user hourly limit (default 60 calls, `API_RATE_LIMIT_PER_HOUR`). The limiter fails open and logs if the DB is unreachable. |
| Rate limiting | Postgres table `api_usage` + `record_api_call()` (security invoker). Users can insert/read only their own rows and cannot delete them. |
| One live interview | Partial unique index: at most one `in_progress` session per user. Starting a new interview abandons the old one. |
| Stale sessions | An `in_progress` session untouched for 14 days is marked `abandoned` instead of being offered for resume. |
| Policy role | All policies `to authenticated` with `(select auth.uid())` ownership. Guests and full accounts are treated identically. The `anon` role (no session) has no grants or policies. |
| Audio | Never stored (unchanged). Transcripts are stored. |
| Sign-in method | **Email + password only** (no magic link, no Google). Sign in, create account (email confirmation on), forgot password, and choose/change password, all on `/login`. Passwords: 8+ characters with letters and digits. |
| CAPTCHA | Optional Turnstile token for `signInAnonymously`, `signInWithPassword`, `signUp` and `resetPasswordForEmail` when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set (loaded from Cloudflare's script, no npm dependency). |
| Email links | The hosted project uses Supabase's **default** templates: their links finish at `/auth/confirm?code=…` (PKCE, so they must be opened in the same browser). Token-hash templates that work in any browser are in `supabase/templates/` but commented out in `config.toml`: the free tier rejects custom templates without custom SMTP. |
| Types | `lib/supabase/database.types.ts` is hand-written in the generator's exact shape because no database was reachable. Regenerate with `npm run gen:types` once linked. |

## Schema (`supabase/migrations/`)

`20261115213935_interview_history.sql`

- `profiles(id → auth.users on delete cascade, display_name, created_at, updated_at)`,
  created by `private.handle_new_user()` on `auth.users` insert. That function is
  `security definer`, `set search_path = ''`, fully qualified, in the unexposed
  `private` schema with EXECUTE revoked, and works for anonymous users (null name).
- `interview_sessions`: setup choices (`mode` CHECK on the 5 modes, `occupation`,
  `total_questions`, `total_takes`, `question_source`, `own_question`), `status`
  (`in_progress|completed|abandoned`), resume state (`current_question`,
  `q_count`, `take`, `probe_id`, `probe_name`, `probe_depth`), report columns
  (`grade`, `total_score`, `summary`, `strengths[]`, `improvements[]`) and the
  exact `report jsonb` snapshot. A CHECK makes `completed` require the report.
  `unique (id, user_id)` is the target of the children's composite FKs.
- `interview_turns`: `turn_index` with `unique (session_id, turn_index)` so a
  retried or double-submitted save upserts; `question`, `transcript`, `wpm`,
  `take`, `probe_*`, `filler_rate`, `feedback jsonb`.
- `session_dimension_scores`: PK `(session_id, dimension)`, `score` nullable
  1–20 (null = abstained, skipped in trends), `note`, and `recorded_at` copied
  from completion so the trend never joins.
- `updated_at` triggers; `uuid` PKs; `timestamptz`; length/range CHECKs.
- Indexes: `(user_id, started_at desc)` on sessions; `(session_id, user_id)`
  exactly covering each composite FK; `user_id` on every child (policy column);
  a partial trend index `(user_id, dimension, recorded_at) where score is not null`.

`20261115213936_api_rate_limit.sql`: `api_usage` + `public.record_api_call(route, window)`.

### Policy design

- RLS on every table, one policy per operation, all `to authenticated`, all
  `(select auth.uid()) = user_id` (or `= id` for profiles). UPDATE policies have
  both `using` and `with check`. No `using (true)`.
- **Child rows cannot point at another user's session.** The child's `user_id`
  is pinned to the caller by the policy, and the composite FK
  `(session_id, user_id) → interview_sessions(id, user_id)` only resolves if
  that same user owns the session. FK checks bypass RLS, which is exactly why
  the composite key (rather than `session_id` alone) is needed.
- Least-privilege grants (`revoke all … from anon, authenticated` first):
  sessions S/I/U/D; turns and scores S/I/U (they go with their session via
  cascade); profiles S + UPDATE(display_name); api_usage S/I.

## App wiring

```
proxy.ts                       session refresh (getClaims), no-store headers, no redirects
lib/supabase/{env,client,server,proxy}.ts   typed clients; getAuthedUser() = getClaims()
lib/supabase/guest.ts          ensureSession(): anonymous sign-in once per browser
lib/supabase/captcha.ts        optional Turnstile token
lib/api-guard.ts               401 / 429 for the paid routes
lib/db/interviews.ts           typed data access + input coercion (untrusted client data)
app/actions/interview.ts       Server Functions: start / record answer / resume / abandon / delete
app/login, app/auth/confirm    email + password, guest upgrade, reset, code + token-hash confirm
components/report.tsx          report UI extracted from page.tsx (behavior-preserving)
app/history, app/history/[id]  list + trend (inline SVG), full report, delete
```

Failure handling: Server Functions never throw; they return `{ ok: false }`, the
page shows a non-blocking grey notice, and the server logs only the operation,
Postgres code and message (no transcripts or emails). Edge cases:

- **Refresh mid-answer**: the setup screen offers *Resume interview* on the
  saved current question. The unsent recording is lost (audio is never stored).
- **Refresh while `/api/respond` is in flight**: that turn was never saved, so
  resume returns to the same question.
- **Double submit**: blocked by `isBusy`; saves are idempotent upserts.
- **Pinpoint / Pressure**: `take`, `probe`, `probe_depth` saved per step and
  restored on resume.
- **Abandoned for days**: resumable for 14 days, then auto-abandoned.
- `?dev=1` typed answers flow through the same save path.

## Verification

- `npm run lint`, `npm run typecheck`, `npm run build`: pass.
- **RLS tests** `supabase/tests/database/rls.test.sql` (54 pgTAP assertions):
  run against PGlite (Postgres 17 in WASM, with pgTAP) using a stub of
  Supabase's `auth` schema and roles. Not yet run under `supabase test db`
  (needs Docker).
- **Advisor-equivalent checks** run against the migrated database: no tables
  without RLS, no unwrapped `auth.uid()`, no permissive `true` policies, FKs
  and policy columns indexed, security definer functions pinned, nothing
  granted to `anon`.
- Production server: unauthenticated and forged-cookie calls to both API
  routes return 401; `/auth/confirm` rejects bad links and ignores `//evil.com`
  in `next`; pages render; no secret appears in client bundles or git history.

## Hosted project state (2026-11-18)

Applied with the CLI (`link`, `db push`, `config push` after `config diff`):

- Both migrations applied; `database.types.ts` regenerated from the live schema
  (identical tables/functions to the hand-written version).
- Auth config pushed: anonymous sign-ins on, manual linking on, redirect URLs
  `http://localhost:3000/**` and `http://127.0.0.1:3000/**`, minimum password
  length 8 with letters + digits. `config.toml` was aligned with the remote for
  everything else (email confirmations stay on, OTP length 8, 60s email
  frequency, TOTP MFA on, pooler sizes, vector storage off), so `config diff`
  now reports zero differences.
- Checked against it in the browser: guest sign-in, `/api/start` and
  `/api/respond`, turn saving, resume after reload, `/history`, and the
  wrong-password error on `/login`.

## Follow-ups

- Custom SMTP, then uncomment the templates in `config.toml` and `config push`
  (the built-in sender is rate-limited and only for testing).
- Production URL in `site_url` / `additional_redirect_urls` when deployed.
- `npm run test:db` locally with Docker.
- Account deletion (needs the Auth admin API, i.e. a server-side secret key or
  an Edge Function; deliberately not added).
- `api_usage` retention (e.g. a `pg_cron` job deleting rows older than a day).
- Cleanup of stale anonymous users (dashboard / scheduled job).
- Merging a guest's history into an *existing* account (linking only works for
  identities not yet registered).
