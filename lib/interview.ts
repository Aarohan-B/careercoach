import type { AnswerFeedback } from "./feedback";
import type { Mode } from "./modes";
import type { DimensionId, RubricScore } from "./rubric";

/**
 * The client-side shapes of an interview, shared by the live page, the saved
 * history and the report component. They mirror what /api/respond returns.
 */

/** The weak area a Pressure follow-up went after. */
export type ProbeRef = { id: DimensionId; name: string };

export type Turn = {
  question: string;
  answer: string;
  wpm: number;
  take?: number;
  probe?: ProbeRef | null;
  feedback?: AnswerFeedback;
};

export type Report = {
  grade: string;
  total: number;
  scores: RubricScore[];
  summary: string;
  strengths: string[];
  improvements: string[];
};

export type QuestionSource = "generate" | "own";

/** Everything the interview screen needs to put a candidate back mid-session. */
export type ResumableSession = {
  id: string;
  mode: Mode;
  occupation: string;
  /** The setup stepper value (1 for Pinpoint, which counts takes instead). */
  totalQuestions: number;
  totalTakes: number;
  questionSource: QuestionSource;
  ownQuestion: string;
  currentQuestion: string;
  qCount: number;
  take: number;
  probe: ProbeRef | null;
  probeDepth: number;
  history: Turn[];
  startedAt: string;
  updatedAt: string;
};

/** Where the interview goes after an answer that did not finish it. */
export type NextStep = {
  currentQuestion: string;
  qCount: number;
  take: number;
  probe: ProbeRef | null;
  probeDepth: number;
};
