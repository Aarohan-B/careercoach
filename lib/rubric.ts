export type DimensionId =
  | "relevance"
  | "substance"
  | "insight"
  | "impact"
  | "delivery";

/** `null` marks a dimension the question gave no opening for — see abstention. */
export type RubricScore = { id: DimensionId; score: number | null; note: string };

/**
 * Five dimensions, not ten. The earlier list scored the same weakness three
 * times over — a vague answer lost points on specificity, ownership and impact
 * alike — so a single real flaw cost triple. These five are the independent
 * things a listener can actually judge, and each flaw now costs once.
 */
export const DIMENSIONS: {
  id: DimensionId;
  name: string;
  blurb: string;
  low: string;
  high: string;
  /** What earns at least the credit floor — an observable, checkable trigger. */
  credit: string;
  /** The closed set of deficiencies that may cost points on this dimension. */
  deduct: string;
  /**
   * When this dimension may be scored `null`, as the tail of "if …". Only set
   * where a question can genuinely leave no opening for it; the always-present
   * dimensions must carry a number.
   */
  abstainWhen?: string;
  /**
   * How an interviewer presses on this gap, as the tail of "Press them to …".
   * Omitted where a follow-up question cannot fix the problem: pace and wording
   * are things the candidate does, not things they can be asked about.
   */
  probe?: string;
}[] = [
  {
    id: "relevance",
    name: "Relevance",
    blurb: "Answers the question asked, in an order you can follow",
    low: "answers a different question, or rambles with no thread",
    high: "engages what was asked and holds a shape a listener can follow on one pass",
    credit: "it engages the question that was asked and you can follow it on one listen",
    deduct:
      "the answer leaves a part of the question unanswered, drifts onto another topic, or has no discernible beginning or end",
    probe:
      "answer the part of the previous question they skipped, naming that part explicitly",
  },
  {
    id: "substance",
    name: "Substance",
    blurb: "Real detail, with the candidate's own part clear",
    low: "platitudes only, or a \"we\" that hides what they did",
    high: "names real situations, tools, people or numbers, and is clear about what they personally did",
    credit:
      "it names at least one real situation, tool, number or outcome and you can tell what the candidate's own part was",
    deduct:
      "the answer stays generic with no nameable particulars, or the candidate's contribution cannot be separated from the team's",
    probe:
      "name the particulars they left out — which tool, which team, which numbers — and what they personally did",
  },
  {
    id: "insight",
    name: "Insight",
    blurb: "The reasoning behind the choices, and what they took from it",
    low: "recounts events with nothing learned and no reasoning shown",
    high: "explains why, weighs what the choice cost, and names what they would do differently",
    credit:
      "it explains why a choice was made, or what the candidate took from the experience",
    deduct: "the answer recounts events without the reasoning behind any decision",
    abstainWhen:
      "the question asks only for a fact, a preference or a definition and invites no decision to reason about",
    probe:
      "justify that approach against the alternative they passed over, and say what they would do differently now",
  },
  {
    id: "impact",
    name: "Impact",
    blurb: "What the work actually changed",
    low: "describes activity with no result attached",
    high: "lands on a clear outcome — a number where one exists, otherwise a plain before and after",
    credit: "it says how things ended up, not just what was attempted",
    deduct:
      "the answer stops at what was attempted and never says how it turned out",
    abstainWhen:
      "the question is about a preference, a motivation, a hypothetical or something the candidate has not yet done, so there is no outcome to report",
    probe: "say how it turned out — the number, or the before and after",
  },
  {
    id: "delivery",
    name: "Delivery",
    blurb: "Clear wording at a steady pace",
    low: "hard to follow — dense jargon, padding, or badly paced and filler-heavy",
    high: "plain wording, the right level of detail, a comfortable pace and little filler",
    credit:
      "the wording is clear on first hearing and the pace is inside the comfortable range",
    deduct:
      "the pace sits well outside the comfortable range, filler runs above the clean threshold, or the wording is something a listener has to decode",
  },
];

/** Points per dimension. Five dimensions of 20 makes the total a clean 100. */
export const MAX_DIMENSION_SCORE = 20;

export const MAX_SCORE = DIMENSIONS.length * MAX_DIMENSION_SCORE;

// One label per equal band of the 20-point scale: 1-4, 5-8, 9-12, 13-16, 17-20.
export const SCORE_LABELS = [
  "Missing",
  "Weak",
  "Adequate",
  "Strong",
  "Exceptional",
];

const BAND_SIZE = MAX_DIMENSION_SCORE / SCORE_LABELS.length;

export function scoreLabel(score: number | null) {
  if (score === null) return "Not scored";
  const band = Math.ceil(score / BAND_SIZE) - 1;
  return SCORE_LABELS[Math.min(SCORE_LABELS.length - 1, Math.max(0, band))];
}

/**
 * The pace band Delivery is scored against. Wide on purpose: a thoughtful
 * speaker lands near the bottom of it and a brisk one near the top, and
 * neither is a fault worth points.
 */
export const IDEAL_WPM_MIN = 110;
export const IDEAL_WPM_MAX = 170;

/**
 * Filler rate, as a percentage of words, under which Delivery loses nothing.
 * Ordinary speech carries some filler; only a rate a listener would notice
 * belongs in a score.
 */
export const CLEAN_FILLER_RATE = 3;

// Highest band whose percentage-of-maximum threshold the total clears.
const GRADE_BANDS: [number, string][] = [
  [97, "A+"],
  [93, "A"],
  [90, "A-"],
  [87, "B+"],
  [83, "B"],
  [80, "B-"],
  [77, "C+"],
  [73, "C"],
  [70, "C-"],
  [67, "D+"],
  [63, "D"],
  [60, "D-"],
  [0, "F"],
];

export function gradeFromTotal(total: number) {
  const pct = (total / MAX_SCORE) * 100;
  return GRADE_BANDS.find(([min]) => pct >= min)![1];
}

/** Points available from the dimensions that applied — abstentions drop out. */
export function availableScore(scores: RubricScore[]) {
  return scores.filter((s) => s.score !== null).length * MAX_DIMENSION_SCORE;
}

/**
 * The score out of MAX_SCORE. Abstained dimensions leave a scale shorter than
 * 100 points, so the earned fraction is rescaled onto the full scale: a
 * candidate is never charged for a dimension the question could not invite.
 */
export function totalScore(scores: RubricScore[]) {
  const available = availableScore(scores);
  if (available === 0) return 0;
  const earned = scores.reduce((sum, s) => sum + (s.score ?? 0), 0);
  return Math.round((earned / available) * MAX_SCORE);
}

/**
 * Lowest score the credit trigger guarantees — the top of the Strong band.
 * Meeting the basic bar for a dimension is worth 80% of it, and the points
 * above that are earned by having nothing wrong rather than by being flawless.
 */
export const CREDIT_FLOOR = MAX_DIMENSION_SCORE - BAND_SIZE;

/** The dimension list rendered for a prompt, with its anchors both ways. */
export function rubricPromptBlock() {
  return DIMENSIONS.map((d) => {
    const lines = [
      `- "${d.id}" (${d.name}) — ${d.blurb}.`,
      `  A full ${MAX_DIMENSION_SCORE} looks like: ${d.high}.`,
      `  Points come off ONLY when ${d.deduct}.`,
      `  Score at least ${CREDIT_FLOOR} whenever ${d.credit}.`,
    ];
    if (d.abstainWhen) lines.push(`  Score null if ${d.abstainWhen}.`);
    return lines.join("\n");
  }).join("\n");
}

const bandRange = (i: number) => `${i * BAND_SIZE + 1}-${(i + 1) * BAND_SIZE}`;

/**
 * Deduct-from-full, not build-up-from-the-middle. Asking a model to "score 1 to
 * N" anchors it on the middle of the scale and it never leaves; asking it to
 * start at full marks and name what it is taking off makes every lost point
 * traceable to something quotable — which is the only kind of loss worth
 * showing a candidate.
 */
export const SCORE_CALIBRATION = `Score each dimension by starting at ${MAX_DIMENSION_SCORE} and subtracting only for a deficiency you could quote from the answer. You are coaching this candidate, not screening them out. Subtract:

- nothing, when you cannot name a specific fault — a full ${MAX_DIMENSION_SCORE} is an ordinary score here, not a rare one. Award it whenever the dimension has no actual deficiency, and never withhold it merely because a stronger answer is imaginable.
- 1-2, for a slip you had to hunt for.
- 3-5, for one clear gap you could point at.
- 6-10, when the dimension is weak right through the answer.
- 11-15, when it is barely present at all.
- ${MAX_DIMENSION_SCORE - BAND_SIZE} or more, when it is absent, or the answer is off-topic.

Never take points off for something the question did not ask for, for a storytelling format the answer did not happen to use, for detail the candidate could not be expected to have, or for an ideal answer you have in mind. If you cannot finish the sentence "points came off because the answer …" with words from the transcript, the score is ${MAX_DIMENSION_SCORE}. When torn between two scores, give the higher one.

For reference, the candidate sees these labels: ${SCORE_LABELS.map(
  (label, i) => `${bandRange(i)} ${label}`
).join(", ")}.`;

const ABSTAINABLE = DIMENSIONS.filter((d) => d.abstainWhen);

/**
 * The fix for the largest unfair loss in the old rubric: it graded reflection
 * and measured outcomes on every answer, including questions that invited
 * neither, so a candidate lost points for not volunteering something nobody
 * asked for.
 */
export const ABSTENTION_RULE = `Not every question opens the door to every dimension. ${ABSTAINABLE.map(
  (d) => `Score "${d.id}" as null if ${d.abstainWhen}`
).join(". ")}. A null dimension is dropped from the scale and the grade is taken over the rest, so it costs the candidate nothing — put the reason in its note. Every other dimension must carry a number. Use null only when the question left no opening, never when the opening was there and the candidate did not take it.`;

/**
 * What an unreadable or truncated response falls back to. Set at the credit
 * floor rather than mid-scale: a response we could not parse is our failure,
 * and the candidate should not pay points for it.
 */
export const FALLBACK_SCORE = CREDIT_FLOOR;

/** The "scores" object of the response shape, one line per dimension. */
export function scoresJsonShape(noteHint: string) {
  return `  "scores": {
${DIMENSIONS.map(
  (d, i) =>
    `    "${d.id}": { "score": <1-${MAX_DIMENSION_SCORE}${
      d.abstainWhen ? " or null" : ""
    }>, "note": "${i === 0 ? noteHint : "..."}" }`
).join(",\n")}
  }`;
}

export type Probe = { id: DimensionId; name: string; probe: string };

/**
 * The weakest dimension a follow-up question could actually repair — the seat
 * of Pressure mode. Ties go to the earlier dimension, which is the more
 * fundamental one: a relevance gap matters more than an impact gap.
 */
export function weakestProbe(scores: RubricScore[]): Probe | null {
  const byId = new Map(scores.map((s) => [s.id, s.score]));
  let weakest: Probe | null = null;
  let lowest = Infinity;

  for (const d of DIMENSIONS) {
    if (!d.probe) continue;
    const score = byId.get(d.id);
    // Skip abstentions — the question never invited that dimension, so pressing
    // on it would be demanding something nobody asked for. Skip anything at or
    // above the credit floor too: there is no gap there to dig into, and a
    // follow-up hunting a non-problem reads as an interviewer who wasn't
    // listening.
    if (score == null || score >= CREDIT_FLOOR || score >= lowest) continue;
    lowest = score;
    weakest = { id: d.id, name: d.name, probe: d.probe };
  }
  return weakest;
}

/** Coerce whatever the model returned into one score per dimension. */
export function parseScores(raw: unknown): RubricScore[] {
  const obj = (raw ?? {}) as Record<string, unknown>;

  const scores = DIMENSIONS.map((d) => {
    const entry = (obj[d.id] ?? {}) as { score?: unknown; note?: unknown };
    const note = typeof entry.note === "string" ? entry.note : "";
    // `Number(null)` is 0, not NaN, so an explicit abstention has to be caught
    // before the numeric path — otherwise it clamps to 1 and scores the
    // candidate zero for a dimension nobody asked them about.
    const given = entry.score;
    const parsed =
      given === null || given === undefined || given === ""
        ? NaN
        : Math.round(Number(given));

    if (!Number.isFinite(parsed)) {
      // A deliberate null on a dimension that may abstain; anything else is a
      // key the model dropped, which falls back rather than abstaining — the
      // always-present dimensions have to carry a number or the scale inflates.
      return { id: d.id, score: d.abstainWhen ? null : FALLBACK_SCORE, note };
    }
    return {
      id: d.id,
      score: Math.min(MAX_DIMENSION_SCORE, Math.max(1, parsed)),
      note,
    };
  });

  // Every dimension abstaining is a parse failure, not five judgements — grade
  // it rather than hand back a report with no scale at all.
  return scores.some((s) => s.score !== null)
    ? scores
    : scores.map((s) => ({ ...s, score: FALLBACK_SCORE }));
}
