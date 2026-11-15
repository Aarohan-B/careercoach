import type { TrendPoint } from "@/lib/db/interviews";
import { DIMENSIONS, MAX_DIMENSION_SCORE, scoreLabel } from "@/lib/rubric";

/**
 * Per-dimension score over completed interviews: five small multiples, one
 * series each, on a shared fixed 1-20 scale so rows compare honestly. Plain SVG
 * in the app's ink-and-lime language — no chart library. Abstained (null)
 * dimensions never reach here, so a gap in one row is a skipped interview, not
 * a zero.
 */

const W = 240;
const H = 56;
const PAD_X = 6;
const PAD_Y = 6;

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? String(n) : "±0");

function Sparkline({ points }: { points: TrendPoint[] }) {
  const x = (i: number) =>
    points.length === 1
      ? W / 2
      : PAD_X + (i / (points.length - 1)) * (W - PAD_X * 2);
  const y = (score: number) =>
    PAD_Y + (1 - score / MAX_DIMENSION_SCORE) * (H - PAD_Y * 2);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-14 w-full overflow-visible"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {/* Recessive guides at the top and middle of the scale. */}
      {[MAX_DIMENSION_SCORE, MAX_DIMENSION_SCORE / 2].map((v) => (
        <line
          key={v}
          x1={0}
          x2={W}
          y1={y(v)}
          y2={y(v)}
          stroke="currentColor"
          strokeOpacity={0.12}
          strokeDasharray="3 4"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {points.length > 1 && (
        <polyline
          points={points.map((p, i) => `${x(i)},${y(p.score)}`).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}

export function ScoreTrend({ points }: { points: TrendPoint[] }) {
  const byDimension = DIMENSIONS.map((d) => ({
    ...d,
    points: points.filter((p) => p.dimension === d.id),
  }));
  const sessions = Math.max(0, ...byDimension.map((d) => d.points.length));

  return (
    <div className="rounded-[28px] border border-ink bg-white p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <span className="mark inline-block text-[15px] font-bold">
          Rubric over time
        </span>
        <span className="rounded-full border border-ink bg-grey px-3 py-1 text-[11px] font-bold">
          {sessions} interview{sessions === 1 ? "" : "s"}
        </span>
      </div>

      {sessions < 2 ? (
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          Finish {sessions === 0 ? "two interviews" : "one more interview"} to
          see how each rubric area moves over time.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {byDimension.map((d) => {
            const first = d.points[0];
            const last = d.points[d.points.length - 1];
            const change = first && last ? last.score - first.score : null;
            return (
              <div
                key={d.id}
                className="grid grid-cols-[96px_1fr_auto] items-center gap-3 border-b border-ink/10 pb-3 last:border-0 last:pb-0 sm:grid-cols-[116px_1fr_auto]"
              >
                <p className="text-[13px] font-bold">{d.name}</p>
                <div className="relative min-w-0 text-ink">
                  {d.points.length > 0 ? (
                    <>
                      <Sparkline points={d.points} />
                      {/* Markers as HTML so they stay round on a stretched
                          SVG, each with a hover target bigger than the dot. */}
                      {d.points.map((p, i) => {
                        const left =
                          d.points.length === 1
                            ? 50
                            : ((PAD_X + (i / (d.points.length - 1)) * (W - PAD_X * 2)) / W) * 100;
                        const top =
                          ((PAD_Y + (1 - p.score / MAX_DIMENSION_SCORE) * (H - PAD_Y * 2)) / H) * 100;
                        const isLast = i === d.points.length - 1;
                        return (
                          <span
                            key={`${p.recordedAt}-${i}`}
                            className="group absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                            style={{ left: `${left}%`, top: `${top}%` }}
                            title={`${new Date(p.recordedAt).toLocaleDateString()} · ${p.score}/${MAX_DIMENSION_SCORE} ${scoreLabel(p.score)}`}
                          >
                            <span
                              className={`block rounded-full border-2 border-white transition-transform group-hover:scale-125 ${
                                isLast ? "h-3 w-3 bg-lime ring-1 ring-ink" : "h-2 w-2 bg-ink"
                              }`}
                            />
                          </span>
                        );
                      })}
                    </>
                  ) : (
                    <p className="text-xs text-[var(--muted)]">Not scored yet</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {last && (
                    <span className="text-[13px] font-bold tabular-nums">
                      {last.score}
                      <span className="font-normal text-[var(--muted)]">
                        /{MAX_DIMENSION_SCORE}
                      </span>
                    </span>
                  )}
                  <span
                    className={`w-12 rounded-md border border-ink px-2 py-0.5 text-center text-[11px] font-bold tabular-nums ${
                      change === null || change === 0
                        ? "bg-grey"
                        : change > 0
                          ? "bg-lime"
                          : "bg-ink text-white"
                    }`}
                  >
                    {change === null || d.points.length < 2 ? "—" : signed(change)}
                  </span>
                </div>
              </div>
            );
          })}
          <p className="label mt-1">
            Oldest &rarr; newest · change since your first scored interview
          </p>

          {/* The same data as a table, for screen readers. */}
          <table className="sr-only">
            <caption>Rubric scores by completed interview, oldest first</caption>
            <thead>
              <tr>
                <th scope="col">Area</th>
                <th scope="col">Scores out of {MAX_DIMENSION_SCORE}</th>
              </tr>
            </thead>
            <tbody>
              {byDimension.map((d) => (
                <tr key={d.id}>
                  <th scope="row">{d.name}</th>
                  <td>{d.points.map((p) => p.score).join(", ") || "none"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
