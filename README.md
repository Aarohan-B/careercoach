# Career Coach: AI Interview Simulator

Career Coach lets you practise job interviews out loud with an AI hiring manager.

You type the role you're interviewing for, pick a practice mode, and answer each question by speaking into your microphone. The app transcribes your answer and measures your speaking pace and filler words. It then grades what you said on a five-part rubric and asks the next question, adapting to how you answered. At the end you get a letter grade, a score out of 100, notes on each part of the rubric, and concrete things to improve. Every interview is saved to your account so you can review it later and track your progress.

Live site: <https://www.trycareercoach.com>

## Features

- **Five practice modes**
  | Mode | What it's for |
  |---|---|
  | **Basic** | Untimed. Re-record as often as you like, with feedback at the end. |
  | **Detailed** | Every answer is scored as soon as you submit it, so you can fix weak areas on the next question. |
  | **Fast-paced** | You get 5 seconds to read each question, then recording starts and submits on its own. |
  | **Pressure** | The interviewer asks follow-ups that dig into the weakest part of your last answer. |
  | **Pinpoint Practice** | Drill one question (generated or your own) 1–10 times, with coaching between takes. |
- **Rubric scoring.** Each answer is scored on Relevance, Substance, Insight, Impact and Delivery, 20 points each. Each score comes with a note quoting evidence from your answer.
- **Delivery metrics.** Words per minute (the ideal range is 110–170) and filler-word counts.
- **Accounts and history.** Sign in with email and password. Interviews save as you go, so a refresh lets you resume where you left off. The History page lists past sessions, shows full reports, and charts your score trend for each rubric area.

## Tech stack

- **[Next.js 16](https://nextjs.org)** (App Router), React 19, TypeScript, Tailwind CSS v4
- **[OpenAI](https://platform.openai.com)**: `gpt-5.1` writes questions and grades answers, and `whisper-1` does speech-to-text
- **[Supabase](https://supabase.com)**: Postgres database with Row Level Security, plus Auth (email and password)
- **[Resend](https://resend.com)**: sends the sign-up and password-reset emails (configured in Supabase)
- Deployed on **Vercel**

## Running it locally

### Prerequisites

- **Node.js 20.9 or newer** and npm
- An **OpenAI API key** with credit: <https://platform.openai.com/api-keys>
- A **Supabase project**, either the existing one or a new one (see [Database setup](#database-setup))
- A browser with microphone access (Chrome, Edge, Firefox or Safari)

### 1. Install dependencies

```bash
git clone <this-repo-url>
cd careercoach
npm install
```

### 2. Set environment variables

Copy the example file, then fill in the values:

```bash
cp .env.example .env.local
```

| Variable | Required | Where to find it |
|---|---|---|
| `OPENAI_API_KEY` | Yes | OpenAI dashboard → API keys |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase dashboard → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Same page, the `sb_publishable_…` key |
| `API_RATE_LIMIT_PER_HOUR` | No | AI calls allowed per user per hour (default 60) |
| `OPENAI_CHAT_MODEL`, `OPENAI_ASR_MODEL`, `OPENAI_REASONING_EFFORT` | No | Override the default models |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | No | Only if CAPTCHA is turned on in Supabase Auth |

Never put a Supabase secret or service-role key in this app. It doesn't need one: data is protected by Row Level Security.

### 3. Start the dev server

```bash
npm run dev
```

Open <http://localhost:3000>. You'll be sent to `/login`; create an account, confirm it from the email, and you're in.

> **Tip:** add `?dev=1` to the URL (for example `http://localhost:3000/?dev=1`) to type answers instead of speaking them. This is handy for testing without a microphone.

## Database setup

The schema lives in [`supabase/migrations/`](supabase/migrations/) and the auth settings in [`supabase/config.toml`](supabase/config.toml). The Supabase CLI runs through `npx`, so there's nothing to install globally.

**Using the existing project:** nothing to do. The migrations are already applied.

**Using a new Supabase project:**

```bash
npx supabase@2 login
npx supabase@2 link --project-ref <your-project-ref>
npx supabase@2 db push          # creates the tables, RLS policies and functions
npm run gen:types               # regenerates lib/supabase/database.types.ts
```

To push the auth settings too (email templates, SMTP and redirect URLs), create `supabase/.env` with `RESEND_API_KEY=...`. That file is git-ignored. Then run `npx supabase@2 config push`. Update `site_url` and `additional_redirect_urls` in `config.toml` to your own domain first.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server on port 3000 |
| `npm run build` / `npm start` | Production build, then serve it |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check without emitting files |
| `npm run gen:types` | Regenerate Supabase types from the linked project |
| `npm run test:db` | Run the RLS tests in `supabase/tests/` (needs Docker) |

## Project structure

```
app/
  page.tsx                 the interview UI (setup → interview → report)
  login/                   sign in, sign up, password reset
  auth/confirm, confirmed/ email-link handling
  history/                 past sessions, score trend, single report
  actions/interview.ts     Server Functions that save sessions and turns
  api/start/               POST: first question
  api/respond/             POST: transcribe, score, next question or final report
components/                report, score trend chart, splash, logo, account menu
lib/
  llm.ts                   OpenAI calls (chat and transcription)
  rubric.ts, modes.ts      the scoring rubric and the five modes
  feedback.ts              filler-word counting and per-answer feedback
  db/interviews.ts         typed database access
  supabase/                Supabase clients (browser, server, proxy)
proxy.ts                   refreshes the session and sends signed-out users to /login
supabase/                  migrations, auth config, email templates, RLS tests
docs/supabase-integration.md   design notes for auth and the database
```

## How it works

1. **Start.** `/api/start` asks the model for a first question suited to the role and mode.
2. **Answer.** The browser records audio and posts it to `/api/respond`. The server transcribes it with Whisper, works out WPM and filler rate, and, in scoring modes, grades the answer against the rubric.
3. **Next question or report.** The model writes the next question (a targeted follow-up in Pressure mode). After the last question it writes the final report instead. The letter grade is calculated from the rubric scores, not chosen by the model.
4. **Save.** After each step, a Server Function saves the turn to Supabase, so you can resume an interrupted interview. Audio is never stored; only the transcript is.

Both API routes require a signed-in user and are rate-limited per user, because every call costs OpenAI credit.

## Deployment

The app is deployed on Vercel. Set the same environment variables from step 2 in the Vercel project settings. Make sure your production URL is in Supabase Auth's redirect URLs (`additional_redirect_urls` in `supabase/config.toml`).

## License

[MIT](LICENSE) © 2026 Aarohan Bhattacharyya
