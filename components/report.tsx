import { MODES, scoresEachAnswer, type Mode } from "@/lib/modes";
import type { Report, Turn } from "@/lib/interview";
import {
  DIMENSIONS,
  IDEAL_WPM_MAX,
  IDEAL_WPM_MIN,
  MAX_DIMENSION_SCORE,
  MAX_SCORE,
  scoreLabel,
  SCORE_LABELS,
  totalScore,
  type RubricScore,
} from "@/lib/rubric";

/**
 * The finished-interview report: grade dial, summary, pace, Pinpoint's take
 * comparison, rubric, strengths and improvements, and the per-answer
 * breakdown. Rendered by the live interview's complete stage and by the saved
 * session page in /history, from the same props.
 */

const WPM_SCALE_MAX = 220;

export const pad = (n: number) => String(n).padStart(2, "0");

const dimensionName = (id: RubricScore["id"]) =>
  DIMENSIONS.find((d) => d.id === id)?.name ?? id;

// The meter keeps one segment per label band, so the last filled one can sit
// part-way through its band.
const SEGMENT_POINTS = MAX_DIMENSION_SCORE / SCORE_LABELS.length;

/** One rubric line: name, 5 segments filled to the score, and the note. */
export function ScoreRow({
  score,
  onLime = false,
}: {
  score: RubricScore;
  onLime?: boolean;
}) {
  // A dimension the question gave no opening for is dropped from the scale
  // rather than scored low, so it shows an empty meter and no number — there
  // is nothing here the candidate lost.
  const notScored = score.score === null;
  const points = score.score ?? 0;

  return (
    <div className={notScored ? "opacity-60" : undefined}>
      <div className="flex items-center gap-3">
        <p className="w-[116px] shrink-0 text-[13px] font-bold">
          {dimensionName(score.id)}
        </p>
        <div className="flex flex-1 gap-1">
          {SCORE_LABELS.map((_, i) => {
            const fill = Math.min(
              1,
              Math.max(0, (points - i * SEGMENT_POINTS) / SEGMENT_POINTS)
            );
            return (
              <span
                key={i}
                className={`relative h-2.5 flex-1 overflow-hidden rounded-full border border-ink ${
                  onLime ? "bg-white/40" : "bg-grey"
                }`}
              >
                <span
                  className={`absolute inset-y-0 left-0 ${
                    onLime ? "bg-ink" : "bg-lime"
                  }`}
                  style={{ width: `${fill * 100}%` }}
                />
              </span>
            );
          })}
        </div>
        <p className="w-[140px] shrink-0 text-right text-[11px] font-bold tracking-wide whitespace-nowrap uppercase">
          {notScored
            ? scoreLabel(null)
            : `${score.score}/${MAX_DIMENSION_SCORE} · ${scoreLabel(score.score)}`}
        </p>
      </div>
      {score.note && (
        <p className="mt-1.5 pl-[128px] text-[13px] leading-relaxed text-[var(--muted)]">
          {score.note}
        </p>
      )}
    </div>
  );
}

const signedDelta = (n: number) => (n > 0 ? `+${n}` : n < 0 ? String(n) : "\u00b10");

/** Pinpoint's payoff: every dimension's first take beside its last. */
function TakeComparison({
  first,
  last,
  takes,
}: {
  first: RubricScore[];
  last: RubricScore[];
  takes: number;
}) {
  const before = totalScore(first);
  const after = totalScore(last);
  const delta = after - before;

  return (
    <div className="rounded-[28px] border border-ink bg-white p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <span className="mark inline-block text-[15px] font-bold">
          Take 1 &rarr; Take {takes}
        </span>
        <span
          className={`rounded-full border border-ink px-3 py-1 text-[11px] font-bold tabular-nums ${
            delta > 0 ? "bg-lime" : "bg-grey"
          }`}
        >
          {before} &rarr; {after} · {signedDelta(delta)}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {last.map((score) => {
          const was = first.find((f) => f.id === score.id)?.score ?? null;
          // Nothing moved on a dimension either take abstained from.
          const moved =
            was !== null && score.score !== null ? score.score - was : null;
          return (
            <div
              key={score.id}
              className="flex items-center gap-3 border-b border-ink/10 pb-2 last:border-0 last:pb-0"
            >
              <p className="w-[116px] shrink-0 text-[13px] font-bold">
                {dimensionName(score.id)}
              </p>
              <p className="flex-1 text-[13px] tabular-nums text-[var(--muted)]">
                {was ?? "\u2014"} &rarr;{" "}
                <span className="font-bold text-ink">
                  {score.score ?? "\u2014"}
                </span>
                /{MAX_DIMENSION_SCORE}
              </p>
              <span
                className={`w-12 shrink-0 rounded-md border border-ink px-2 py-0.5 text-center text-[11px] font-bold tabular-nums ${
                  moved === null || moved === 0
                    ? "bg-grey"
                    : moved > 0
                      ? "bg-lime"
                      : "bg-ink text-white"
                }`}
              >
                {moved === null ? "\u2014" : signedDelta(moved)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function InterviewReport({
  report,
  history,
  mode,
  occupation,
  totalQuestions,
  totalTakes,
}: {
  report: Report;
  history: Turn[];
  mode: Mode;
  occupation: string;
  /** The setup stepper value; Pinpoint reports takes instead. */
  totalQuestions: number;
  totalTakes: number;
}) {
  const isPinpoint = mode === "pinpoint";
  const activeMode = MODES.find((m) => m.id === mode)!;

  const avgWpm =
    history.length > 0
      ? Math.round(history.reduce((sum, t) => sum + t.wpm, 0) / history.length)
      : 0;

  const gradePct = (report.total / MAX_SCORE) * 100;

  // Both takes have to have been scored for a comparison to mean anything; a
  // truncated feedback call on either one leaves the card out rather than
  // charting a fallback score as if it were a measurement.
  const scoredTakes = history.filter((t) => t.feedback);
  const takeComparison =
    isPinpoint && scoredTakes.length >= totalTakes
      ? {
          first: scoredTakes[0].feedback!.scores,
          last: scoredTakes[scoredTakes.length - 1].feedback!.scores,
        }
      : null;

  return (
    <>
      <div className="flex flex-col items-center gap-6 sm:flex-row">
        <div
          className="dial flex h-28 w-28 shrink-0 items-center justify-center rounded-full border border-ink"
          style={{ "--pct": `${gradePct}%` } as React.CSSProperties}
        >
          <div className="flex h-[92px] w-[92px] items-center justify-center rounded-full border border-ink bg-white">
            <span className="text-3xl font-bold">{report.grade}</span>
          </div>
        </div>
        <div className="text-center sm:text-left">
          <p className="label mb-2">
            Final grade · {report.total}/{MAX_SCORE} points
          </p>
          <h2 className="text-[30px] leading-tight font-bold tracking-tight">
            <span className="mark">{occupation}</span>
          </h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {isPinpoint
              ? `${totalTakes} takes · one question`
              : `${totalQuestions} question${totalQuestions === 1 ? "" : "s"}`}{" "}
            · {activeMode.name} mode · {avgWpm} WPM average
          </p>
        </div>
      </div>

      {report.summary && (
        <p className="max-w-3xl text-[15px] leading-relaxed">
          {report.summary}
        </p>
      )}

      <div className="rounded-[28px] border border-ink bg-grey p-6">
        <div className="mb-4 flex items-center justify-between">
          <p className="label">Speaking pace</p>
          <span className="rounded-full border border-ink bg-white px-3 py-1 text-[11px] font-bold">
            {avgWpm} WPM
          </span>
        </div>
        <div className="relative h-3 rounded-full border border-ink bg-white">
          <div
            className="absolute inset-y-0 bg-lime"
            style={{
              left: `${(IDEAL_WPM_MIN / WPM_SCALE_MAX) * 100}%`,
              width: `${((IDEAL_WPM_MAX - IDEAL_WPM_MIN) / WPM_SCALE_MAX) * 100}%`,
            }}
          />
          <div
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink"
            style={{
              left: `${(Math.min(avgWpm, WPM_SCALE_MAX) / WPM_SCALE_MAX) * 100}%`,
            }}
          />
        </div>
        <div className="label mt-2.5 flex justify-between">
          <span>0</span>
          <span className="text-ink">
            Ideal {IDEAL_WPM_MIN}–{IDEAL_WPM_MAX}
          </span>
          <span>{WPM_SCALE_MAX}</span>
        </div>
      </div>

      {isPinpoint && takeComparison && (
        <TakeComparison
          first={takeComparison.first}
          last={takeComparison.last}
          takes={totalTakes}
        />
      )}

      <div className="rounded-[28px] border border-ink bg-white p-6">
        <div className="mb-5 flex items-center justify-between">
          <span className="mark inline-block text-[15px] font-bold">
            {isPinpoint ? `Final take · take ${totalTakes}` : "Rubric"}
          </span>
          <span className="rounded-full border border-ink bg-grey px-3 py-1 text-[11px] font-bold">
            {report.total}/{MAX_SCORE}
          </span>
        </div>
        <div className="flex flex-col gap-5">
          {report.scores.map((score) => (
            <ScoreRow key={score.id} score={score} />
          ))}
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="rounded-[28px] border border-ink bg-lime p-6">
          <p className="mb-4 text-[15px] font-bold">Strengths</p>
          <ul className="flex flex-col gap-3 text-sm">
            {report.strengths.length > 0 ? (
              report.strengths.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ink" />
                  <span className="leading-relaxed">{s}</span>
                </li>
              ))
            ) : (
              <li className="leading-relaxed text-[var(--muted)]">
                Nothing stood out this round — try again with fuller answers.
              </li>
            )}
          </ul>
        </div>
        <div className="rounded-[28px] border border-ink bg-ink p-6 text-white">
          <p className="mb-4 text-[15px] font-bold text-lime">
            Areas to improve
          </p>
          <ul className="flex flex-col gap-3 text-sm">
            {report.improvements.length > 0 ? (
              report.improvements.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-lime" />
                  <span className="leading-relaxed">{s}</span>
                </li>
              ))
            ) : (
              <li className="leading-relaxed text-white/70">
                No major gaps flagged this round.
              </li>
            )}
          </ul>
        </div>
      </div>

      {scoresEachAnswer(mode) && (
        <div className="flex flex-col gap-3">
          <p className="label mb-1">
            {isPinpoint ? "Take by take" : "Answer by answer"}
          </p>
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
                  {isPinpoint
                    ? `Take ${i + 1} of ${totalTakes}`
                    : turn.question}
                </span>
                {turn.probe && (
                  <span className="hidden shrink-0 rounded-md border border-ink bg-white px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase sm:inline">
                    pressed {turn.probe.name}
                  </span>
                )}
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ink bg-white text-sm transition-transform group-open:rotate-90">
                  ›
                </span>
              </summary>
              <div className="mt-4 flex flex-col gap-3 border-t border-ink/20 pt-4">
                <p className="text-sm leading-relaxed text-[var(--muted)] italic">
                  &ldquo;{turn.answer}&rdquo;
                </p>
                <p className="label">
                  {turn.wpm} WPM
                  {turn.feedback && turn.feedback.fillers.length > 0
                    ? ` · fillers: ${turn.feedback.fillers
                        .map((f) => `${f.word} ×${f.count}`)
                        .join(", ")}`
                    : " · no fillers"}
                </p>
                {turn.feedback && (
                  <div className="mt-1 flex flex-col gap-4">
                    {turn.feedback.scores.map((score) => (
                      <ScoreRow key={score.id} score={score} />
                    ))}
                  </div>
                )}
              </div>
            </details>
          ))}
        </div>
      )}
    </>
  );
}
