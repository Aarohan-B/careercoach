export type DimensionId =
  | "relevance"
  | "structure"
  | "specificity"
  | "depth"
  | "impact"
  | "ownership"
  | "roleFit"
  | "reflection"
  | "communication"
  | "delivery";

export type RubricScore = { id: DimensionId; score: number; note: string };

export const DIMENSIONS: {
  id: DimensionId;
  name: string;
  blurb: string;
  low: string;
  high: string;
  /** What earns at least the Strong band — an observable, checkable trigger. */
  credit: string;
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
    blurb: "Answers the question that was actually asked",
    low: "drifts off-topic or answers a different question",
    high: "addresses every part of the question head-on",
    credit: "it engages the question that was actually asked",
    probe: "answer the part of the previous question they skipped, naming that part explicitly",
  },
  {
    id: "structure",
    name: "Structure",
    blurb: "Easy to follow from start to finish",
    low: "rambling, with no clear thread",
    high: "a clear opening, an ordered middle, and a definite close",
    credit: "it has a beginning, a middle and an end you can follow on one listen",
    probe: "retell the same story in a tight arc — the situation, what they did, and how it ended",
  },
  {
    id: "specificity",
    name: "Specificity",
    blurb: "Concrete detail instead of generalities",
    low: "only vague claims and platitudes",
    high: "named tools, real situations, numbers, and outcomes",
    credit: "it names a real situation, tool, number or outcome",
    probe: "name the particulars they left out: which tool, which team, which numbers",
  },
  {
    id: "depth",
    name: "Depth",
    blurb: "Command of the subject and its trade-offs",
    low: "surface-level, with no reasoning shown",
    high: "weighs trade-offs and explains the why behind choices",
    credit: "it explains why a choice was made, or what the candidate took from it",
    probe: "justify that approach against the alternative they passed over, and say what the trade-off cost",
  },
  {
    id: "impact",
    name: "Impact",
    blurb: "Shows what the work actually changed",
    low: "describes activity with no result attached",
    high: "lands on a clear outcome, ideally measured",
    credit: "it says how things ended up, not just what was attempted",
    probe: "say what measurably changed — the number, or the before and after",
  },
  {
    id: "ownership",
    name: "Ownership",
    blurb: "Makes the candidate's own contribution clear",
    low: "hides behind \"we\" so their part is unclear",
    high: "states exactly what they decided, built or drove",
    credit: "you can tell which part of the work was theirs",
    probe: "separate their own work from the team's: what did they personally decide or build",
  },
  {
    id: "roleFit",
    name: "Role fit",
    blurb: "Connects the experience to this role",
    low: "leaves the relevance to this job unstated",
    high: "ties the example directly to what this role needs",
    credit: "it draws a line from the example to the job being discussed",
    probe: "connect that experience to what this role actually requires",
  },
  {
    id: "reflection",
    name: "Reflection",
    blurb: "Self-awareness about what worked and what did not",
    low: "no sense of what they would change",
    high: "names a lesson, a mistake, or a different approach next time",
    credit: "it acknowledges a limit, a lesson or something they would do differently",
    probe: "say what they would do differently, or what the experience taught them",
  },
  {
    id: "communication",
    name: "Communication",
    blurb: "Plain, concise wording a listener can absorb",
    low: "jargon-heavy or padded with wasted words",
    high: "clear language, right level of detail, no filler sentences",
    credit: "the wording is clear on first hearing and gets to the point",
  },
  {
    id: "delivery",
    name: "Delivery",
    blurb: "Speaking pace and filler words",
    low: "hard to follow — filler-heavy or badly paced",
    high: "steady pace inside the ideal range, minimal filler",
    credit: "the pace is inside the ideal range and filler words are only occasional",
  },
];

/** Points per dimension. Ten dimensions of 10 makes the total a clean 100. */
export const MAX_DIMENSION_SCORE = 10;

export const MAX_SCORE = DIMENSIONS.length * MAX_DIMENSION_SCORE;

// One label per equal band of the 10-point scale: 1-2, 3-4, 5-6, 7-8, 9-10.
export const SCORE_LABELS = [
  "Missing",
  "Weak",
  "Adequate",
  "Strong",
  "Exceptional",
];

const BAND_SIZE = MAX_DIMENSION_SCORE / SCORE_LABELS.length;

export function scoreLabel(score: number) {
  const band = Math.ceil(score / BAND_SIZE) - 1;
  return SCORE_LABELS[Math.min(SCORE_LABELS.length - 1, Math.max(0, band))];
}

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

export function totalScore(scores: RubricScore[]) {
  return scores.reduce((sum, s) => sum + s.score, 0);
}

/** The dimension list rendered for a prompt, with its low and high anchors. */
export function rubricPromptBlock() {
  return DIMENSIONS.map(
    (d) =>
      `- "${d.id}" (${d.name}) — ${d.blurb}. A 1 means ${d.low}; a ${MAX_DIMENSION_SCORE} means ${d.high}. Score at least ${
        STRONG_BAND_FLOOR
      } when ${d.credit}.`
  ).join("\n");
}

/** Lowest score inside the Strong band — the floor the credit triggers earn. */
const STRONG_BAND_FLOOR = BAND_SIZE * 3 + 1;

/** The "scores" object of the response shape, one line per dimension. */
export function scoresJsonShape(noteHint: string) {
  return `  "scores": {
${DIMENSIONS.map(
  (d, i) =>
    `    "${d.id}": { "score": ${NEUTRAL_SCORE}, "note": "${
      i === 0 ? noteHint : "..."
    }" }`
).join(",\n")}
  }`;
}

const bandRange = (i: number) => `${i * BAND_SIZE + 1}-${(i + 1) * BAND_SIZE}`;

export const SCORE_CALIBRATION = `Use the whole ${MAX_DIMENSION_SCORE}-point scale, not just the ends and the middle: ${SCORE_LABELS.map(
  (label, i) => `${bandRange(i)} = ${label}`
).join(", ")}.

Calibrate generously — you are coaching this candidate, not screening them out. An answer that does what the question asked, with a real example behind it, belongs in the ${SCORE_LABELS[3]} band (${bandRange(
  3
)}) at minimum; ${SCORE_LABELS[4]} (${bandRange(
  4
)}) is for an answer that does it well, not one that is flawless. Reserve ${bandRange(
  1
)} and below for a specific, nameable deficiency you can point to in your note, and the bottom band for an answer that is missing or off-topic. Credit what the answer actually does rather than deducting for an ideal it did not happen to match, and when torn between two scores, give the higher one.`;

/** Mid-Adequate — what an unreadable or truncated score falls back to. */
export const NEUTRAL_SCORE = Math.round(MAX_DIMENSION_SCORE * 0.6);

export type Probe = { id: DimensionId; name: string; probe: string };

/**
 * The weakest dimension a follow-up question could actually repair — the seat
 * of Pressure mode. Ties go to the earlier dimension, which is the more
 * fundamental one: a relevance gap matters more than a reflection gap.
 */
export function weakestProbe(scores: RubricScore[]): Probe | null {
  const byId = new Map(scores.map((s) => [s.id, s.score]));
  let weakest: Probe | null = null;
  let lowest = Infinity;

  for (const d of DIMENSIONS) {
    if (!d.probe) continue;
    const score = byId.get(d.id) ?? NEUTRAL_SCORE;
    if (score < lowest) {
      lowest = score;
      weakest = { id: d.id, name: d.name, probe: d.probe };
    }
  }
  return weakest;
}

/** Coerce whatever the model returned into one score per dimension. */
export function parseScores(raw: unknown): RubricScore[] {
  const obj = (raw ?? {}) as Record<string, unknown>;
  return DIMENSIONS.map((d) => {
    const entry = (obj[d.id] ?? {}) as { score?: unknown; note?: unknown };
    const parsed = Math.round(Number(entry.score));
    return {
      id: d.id,
      score: Number.isFinite(parsed)
        ? Math.min(MAX_DIMENSION_SCORE, Math.max(1, parsed))
        : NEUTRAL_SCORE,
      note: typeof entry.note === "string" ? entry.note : "",
    };
  });
}
