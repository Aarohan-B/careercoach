import type { Metadata } from "next";
import Link from "next/link";
import { LocalDate } from "@/components/local-date";
import { ScoreTrend } from "@/components/score-trend";
import {
  getDimensionTrend,
  listSessions,
  type SessionSummary,
} from "@/lib/db/interviews";
import { MODES } from "@/lib/modes";
import { MAX_SCORE } from "@/lib/rubric";
import { getAuthedUser } from "@/lib/supabase/server";
import { DeleteSessionButton } from "./delete-session-button";

export const metadata: Metadata = {
  title: "History — Career Coach",
};

const modeName = (id: string) => MODES.find((m) => m.id === id)?.name ?? id;

function progress(s: SessionSummary) {
  return s.mode === "pinpoint"
    ? `take ${s.take} of ${s.total_takes}`
    : `question ${s.q_count} of ${s.total_questions}`;
}

function StatusBadge({ s }: { s: SessionSummary }) {
  if (s.status === "completed" && s.grade) {
    return (
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-ink bg-lime text-lg font-bold">
        {s.grade}
      </span>
    );
  }
  return (
    <span
      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-ink text-[9px] font-bold tracking-wider uppercase ${
        s.status === "in_progress" ? "breathe bg-white" : "bg-grey text-[var(--muted)]"
      }`}
    >
      {s.status === "in_progress" ? "Live" : "Left"}
    </span>
  );
}

export default async function HistoryPage() {
  const user = await getAuthedUser();

  if (!user) {
    return (
      <EmptyState
        title={
          <>
            No <span className="mark">history</span> yet
          </>
        }
        body="Your interviews are saved as you go. Start one, or sign in to see the ones you've already done."
        showSignIn
      />
    );
  }

  let sessions: SessionSummary[];
  let trend;
  try {
    [sessions, trend] = await Promise.all([
      listSessions(user.supabase, user.userId),
      getDimensionTrend(user.supabase, user.userId),
    ]);
  } catch (error) {
    console.error("[history] load failed", {
      message: error instanceof Error ? error.message : String(error),
    });
    return (
      <EmptyState
        title={
          <>
            Couldn&rsquo;t load your <span className="mark">history</span>
          </>
        }
        body="Something went wrong on our side. Refresh to try again — your interviews are still saved."
      />
    );
  }

  if (sessions.length === 0) {
    return (
      <EmptyState
        title={
          <>
            No <span className="mark">interviews</span> yet
          </>
        }
        body="Every interview you do is saved here as you go, with its grade, rubric and answer-by-answer breakdown."
        showSignIn={user.isAnonymous}
      />
    );
  }

  const completed = sessions.filter((s) => s.status === "completed");
  const best = completed.reduce<number | null>(
    (max, s) => (s.total_score !== null && (max === null || s.total_score > max) ? s.total_score : max),
    null
  );

  return (
    <div className="rise flex flex-col gap-8">
      <div className="flex flex-col gap-6 border-b border-ink/15 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="label mb-2">Your history</p>
          <h1 className="text-[34px] leading-[1.05] font-bold tracking-tight sm:text-[44px]">
            Every <span className="mark">interview</span>, kept
          </h1>
          {user.isAnonymous && (
            <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--muted)]">
              You&rsquo;re a guest, so this history lives on this browser.{" "}
              <Link href="/login" className="font-bold text-ink underline underline-offset-2">
                Save it to an account
              </Link>{" "}
              to keep it anywhere.
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-4 sm:w-[300px]">
          {[
            [String(completed.length).padStart(2, "0"), "Completed"],
            [best === null ? "—" : String(best), `Best /${MAX_SCORE}`],
          ].map(([big, small]) => (
            <div key={small} className="rounded-2xl border border-ink bg-grey px-4 py-4">
              <p className="text-2xl font-bold">{big}</p>
              <p className="label mt-1">{small}</p>
            </div>
          ))}
        </div>
      </div>

      <ScoreTrend points={trend} />

      <div className="flex flex-col gap-3">
        <p className="label mb-1">Sessions</p>
        {sessions.map((s) => (
          <div
            key={s.id}
            className="flex flex-col gap-3 rounded-[24px] border border-ink bg-grey px-5 py-4 sm:flex-row sm:items-center"
          >
            <Link
              href={`/history/${s.id}`}
              className="group flex min-w-0 flex-1 items-center gap-4"
            >
              <StatusBadge s={s} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold group-hover:underline group-hover:underline-offset-2">
                  {s.occupation}
                </span>
                <span className="mt-0.5 block text-xs text-[var(--muted)]">
                  <LocalDate iso={s.started_at} /> · {modeName(s.mode)}
                  {s.status === "completed"
                    ? ` · ${s.total_score}/${MAX_SCORE}`
                    : s.status === "in_progress"
                      ? ` · in progress, ${progress(s)}`
                      : ` · abandoned at ${progress(s)}`}
                </span>
              </span>
              <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ink bg-white text-sm sm:flex">
                ›
              </span>
            </Link>
            <div className="flex justify-end">
              <DeleteSessionButton sessionId={s.id} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EmptyState({
  title,
  body,
  showSignIn = false,
}: {
  title: React.ReactNode;
  body: string;
  showSignIn?: boolean;
}) {
  return (
    <div className="rise my-auto flex max-w-xl flex-col gap-6">
      <h1 className="text-[34px] leading-[1.05] font-bold tracking-tight sm:text-[44px]">
        {title}
      </h1>
      <p className="text-[15px] leading-relaxed text-[var(--muted)]">{body}</p>
      <div className="flex flex-wrap gap-3">
        <Link href="/" className="btn btn-dark px-7 py-4 text-[15px]">
          Start an interview
        </Link>
        {showSignIn && (
          <Link href="/login" className="btn btn-white px-7 py-4 text-[15px]">
            Sign in
          </Link>
        )}
      </div>
    </div>
  );
}
