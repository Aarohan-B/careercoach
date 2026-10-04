import { DIMENSIONS } from "./rubric";

export type Mode = "basic" | "detailed" | "fast" | "pressure" | "pinpoint";

/** Seconds Fast-paced mode gives you to read a question before the mic opens. */
export const READ_SECONDS = 5;

/** Attempts Pinpoint Practice gives you at its one question, and the range the
 * setup screen lets you pick from. */
export const DEFAULT_PINPOINT_TAKES = 2;
export const MIN_PINPOINT_TAKES = 1;
export const MAX_PINPOINT_TAKES = 10;

/**
 * Consecutive follow-ups Pressure mode will spend on one thread before it moves
 * to a new topic. Without a ceiling a five-question interview never leaves the
 * first story.
 */
export const MAX_PROBE_DEPTH = 2;

/** Modes that score every answer as it comes in, not just at the end. */
export function scoresEachAnswer(mode: Mode) {
  return mode === "detailed" || mode === "pressure" || mode === "pinpoint";
}

/** Modes whose questions must stay short enough to read in a few seconds. */
export function wantsShortQuestions(mode: Mode) {
  return mode === "fast";
}

const MODE_IDS: Mode[] = ["basic", "detailed", "fast", "pressure", "pinpoint"];

/** The rubric areas, named the way the mode card talks about them. */
const RUBRIC_AREAS = DIMENSIONS.map((d) => d.name.toLowerCase()).join(", ");

/** Coerce an untrusted form or body value into a mode. */
export function parseMode(raw: unknown): Mode {
  return MODE_IDS.includes(raw as Mode) ? (raw as Mode) : "basic";
}

export const MODES: {
  id: Mode;
  name: string;
  tagline: string;
  meta: string;
  description: string;
}[] = [
  {
    id: "basic",
    name: "Basic",
    tagline: "Take your time",
    meta: "Untimed · manual submit",
    description:
      "Record at your own pace. Stop whenever you like and re-record as many times as you want before submitting. Feedback arrives once at the end.",
  },
  {
    id: "detailed",
    name: "Detailed",
    tagline: "Coaching every turn",
    meta: "Scored after every answer",
    description: `Everything in Basic, plus all ${DIMENSIONS.length} rubric areas scored after each answer — ${RUBRIC_AREAS} — so you can fix the weak ones on the next question.`,
  },
  {
    id: "fast",
    name: "Fast-paced",
    tagline: "Think on your feet",
    meta: `${READ_SECONDS}s read · auto-submit`,
    description: `${READ_SECONDS} seconds to read the question, then recording starts on its own and your answer submits the moment you stop — no re-records, no overthinking.`,
  },
  {
    id: "pressure",
    name: "Pressure",
    tagline: "The interviewer digs in",
    meta: "Adaptive follow-ups",
    description: `Scored like Detailed, but the next question hunts your weakest area instead of changing the subject. Vague on results and you get asked for the number. Up to ${MAX_PROBE_DEPTH} follow-ups per thread before it moves on.`,
  },
  {
    id: "pinpoint",
    name: "Pinpoint Practice",
    tagline: "Drill one question",
    meta: `One question · ${MIN_PINPOINT_TAKES}–${MAX_PINPOINT_TAKES} takes`,
    description: `Bring your own question or have one generated, then answer it anywhere from ${MIN_PINPOINT_TAKES} to ${MAX_PINPOINT_TAKES} times — every take after the first comes once you have read the coaching on the last. The report scores your final take and shows what moved between them.`,
  },
];
