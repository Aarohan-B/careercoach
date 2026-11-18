import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { LocalDate } from "@/components/local-date";
import { InterviewReport, pad } from "@/components/report";
import { getSessionDetail } from "@/lib/db/interviews";
import { MODES, scoresEachAnswer } from "@/lib/modes";
import { getAuthedUser } from "@/lib/supabase/server";
import { DeleteSessionButton } from "../delete-session-button";

export const metadata: Metadata = {
  title: "Interview report — Career Coach",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SessionPage({ params }: PageProps<"/history/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const user = await getAuthedUser();
  if (!user) redirect(`/login?next=/history/${id}`);
  // RLS makes another user's session indistinguishable from a missing one.
  const detail = await getSessionDetail(user.supabase, user.userId, id);
  if (!detail) notFound();

  const { session, report, history } = detail;
  const mode = session.mode;
  const modeName = MODES.find((m) => m.id === mode)?.name ?? mode;
  const isPinpoint = mode === "pinpoint";

  return (
    <div className="rise flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-ink/15 pb-5">
        <div className="flex items-center gap-4">
          <Link href="/history" className="label hover:text-ink">
            &larr; History
          </Link>
          <p className="label">
            <LocalDate iso={session.started_at} withTime />
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full border border-ink bg-lime px-3.5 py-1.5 text-[11px] font-bold tracking-wider uppercase">
            {modeName}
          </span>
          <DeleteSessionButton sessionId={session.id} redirectTo="/history" />
        </div>
      </div>

      {session.status === "completed" && report ? (
        <InterviewReport
          report={report}
          history={history}
          mode={mode}
          occupation={session.occupation}
          totalQuestions={session.total_questions}
          totalTakes={session.total_takes}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <h1 className="text-[30px] leading-tight font-bold tracking-tight">
            <span className="mark">{session.occupation}</span>
          </h1>
          <p className="max-w-xl text-[15px] leading-relaxed text-[var(--muted)]">
            {session.status === "in_progress"
              ? `This interview isn't finished — you've answered ${history.length} so far. Resume it from the start screen.`
              : `You left this interview after ${history.length} answer${history.length === 1 ? "" : "s"}, so it has no report.`}
          </p>
          {session.status === "in_progress" && (
            <Link href="/" className="btn btn-dark self-start px-7 py-4 text-[15px]">
              Go to resume
            </Link>
          )}
        </div>
      )}

      {/* The report's own breakdown covers scoring modes; for the rest (and for
          unfinished sessions) list what was said. */}
      {history.length > 0 &&
        !(session.status === "completed" && report && scoresEachAnswer(mode)) && (
          <div className="flex flex-col gap-3">
            <p className="label mb-1">{isPinpoint ? "Take by take" : "Answer by answer"}</p>
            {history.map((turn, i) => (
              <details
                key={i}
                className="group rounded-[24px] border border-ink bg-grey px-5 py-4"
              >
                <summary className="flex cursor-pointer items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-ink bg-lime text-[12px] font-bold">
                    {pad(i + 1)}
                  </span>
                  <span className="flex-1 text-sm font-medium">
                    {isPinpoint ? `Take ${i + 1} of ${session.total_takes}` : turn.question}
                  </span>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ink bg-white text-sm transition-transform group-open:rotate-90">
                    ›
                  </span>
                </summary>
                <div className="mt-4 flex flex-col gap-3 border-t border-ink/20 pt-4">
                  <p className="text-sm leading-relaxed text-[var(--muted)] italic">
                    &ldquo;{turn.answer}&rdquo;
                  </p>
                  <p className="label">{turn.wpm} WPM</p>
                </div>
              </details>
            ))}
          </div>
        )}
    </div>
  );
}
