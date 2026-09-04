export type DimensionId =
  | "relevance"
  | "structure"
  | "specificity"
  | "depth"
  | "delivery";

export type RubricScore = { id: DimensionId; score: number; note: string };

export const DIMENSIONS: {
  id: DimensionId;
  name: string;
  blurb: string;
  low: string;
  high: string;
}[] = [
  {
    id: "relevance",
    name: "Relevance",
    blurb: "Answers the question that was actually asked",
    low: "drifts off-topic or answers a different question",
    high: "addresses every part of the question head-on",
  },
  {
    id: "structure",
    name: "Structure",
    blurb: "Easy to follow from start to finish",
    low: "rambling, with no clear thread",
    high: "a clear opening, an ordered middle, and a definite close",
  },
  {
    id: "specificity",
    name: "Specificity",
    blurb: "Concrete detail instead of generalities",
    low: "only vague claims and platitudes",
    high: "named tools, real situations, numbers, and outcomes",
  },
  {
    id: "depth",
    name: "Depth",
    blurb: "Command of the subject and its trade-offs",
    low: "surface-level, with no reasoning shown",
    high: "weighs trade-offs and explains the why behind choices",
  },
  {
    id: "delivery",
    name: "Delivery",
    blurb: "Pace, filler words, and concision",
    low: "hard to follow — filler-heavy or badly paced",
    high: "steady pace, minimal filler, no wasted words",
  },
];

export const SCORE_LABELS = [
  "",
  "Missing",
  "Weak",
  "Adequate",
  "Strong",
  "Exceptional",
];

export const MAX_SCORE = DIMENSIONS.length * 5;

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

/** The dimension list rendered for a prompt, with its 1 and 5 anchors. */
export function rubricPromptBlock() {
  return DIMENSIONS.map(
    (d) => `- "${d.id}" (${d.name}) — ${d.blurb}. A 1 means ${d.low}; a 5 means ${d.high}.`
  ).join("\n");
}

export const SCORE_ANCHOR_LINE =
  "Use the whole scale: 1 = Missing, 2 = Weak, 3 = Adequate, 4 = Strong, 5 = Exceptional.";

/** Coerce whatever the model returned into one score per dimension. */
export function parseScores(raw: unknown): RubricScore[] {
  const obj = (raw ?? {}) as Record<string, unknown>;
  return DIMENSIONS.map((d) => {
    const entry = (obj[d.id] ?? {}) as { score?: unknown; note?: unknown };
    const parsed = Math.round(Number(entry.score));
    return {
      id: d.id,
      score: Number.isFinite(parsed) ? Math.min(5, Math.max(1, parsed)) : 3,
      note: typeof entry.note === "string" ? entry.note : "",
    };
  });
}
