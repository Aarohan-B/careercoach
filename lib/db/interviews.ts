import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnswerFeedback, FillerHit } from "@/lib/feedback";
import type {
  NextStep,
  ProbeRef,
  QuestionSource,
  Report,
  ResumableSession,
  Turn,
} from "@/lib/interview";
import { parseMode, type Mode } from "@/lib/modes";
import { DIMENSIONS, type DimensionId, type RubricScore } from "@/lib/rubric";
import type { Database, Json, Tables } from "@/lib/supabase/database.types";

/**
 * Typed data access for interview history. Every function takes the caller's
 * cookie-bound client, so it runs under RLS as that user; the explicit
 * `user_id` filters are defence in depth and keep queries on their indexes.
 *
 * Inputs arriving from the browser (through Server Functions) are untrusted,
 * so the `parse*` helpers below coerce them before anything is written.
 */

type Db = SupabaseClient<Database>;
type SessionRow = Tables<"interview_sessions">;
type TurnRow = Tables<"interview_turns">;

/** An in-progress session untouched for this long is abandoned, not offered. */
export const STALE_AFTER_DAYS = 14;

export class DbError extends Error {
  constructor(
    readonly op: string,
    readonly code: string | undefined,
    message: string
  ) {
    super(message);
    this.name = "DbError";
  }
}

/** Throws a DbError carrying only the operation, code and Postgres message —
 * never row values, transcripts or emails — so it is safe to log. */
function check<T>(
  op: string,
  result: { data: T; error: { code?: string; message: string } | null }
): T {
  if (result.error) {
    throw new DbError(op, result.error.code, result.error.message);
  }
  return result.data;
}

// ---------------------------------------------------------------------------
// Input coercion
// ---------------------------------------------------------------------------

const DIMENSION_IDS = DIMENSIONS.map((d) => d.id);
const isDimension = (v: unknown): v is DimensionId =>
  DIMENSION_IDS.includes(v as DimensionId);

const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.slice(0, max) : "";
const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const strings = (v: unknown, maxItems = 20, maxLen = 2000) =>
  Array.isArray(v)
    ? v
        .filter((s): s is string => typeof s === "string")
        .slice(0, maxItems)
        .map((s) => s.slice(0, maxLen))
    : [];

function parseScores(raw: unknown): RubricScore[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s) => s && typeof s === "object" && isDimension(s.id))
    .map((s) => ({
      id: s.id as DimensionId,
      score: s.score === null ? null : int(s.score, 1, 20, 1),
      note: str(s.note, 2000),
    }));
}

function parseProbe(raw: unknown): ProbeRef | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  return isDimension(p.id) ? { id: p.id, name: str(p.name, 50) } : null;
}

function parseFeedback(raw: unknown): AnswerFeedback | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const f = raw as Record<string, unknown>;
  const fillers: FillerHit[] = Array.isArray(f.fillers)
    ? f.fillers
        .filter((h) => h && typeof h.word === "string")
        .slice(0, 20)
        .map((h) => ({ word: str(h.word, 40), count: int(h.count, 0, 10000, 0) }))
    : [];
  const fillerRate = Number(f.fillerRate);
  return {
    fillers,
    fillerRate: Number.isFinite(fillerRate) ? Math.max(0, fillerRate) : 0,
    scores: parseScores(f.scores),
    tip: str(f.tip, 2000),
  };
}

export function parseTurn(raw: unknown): Turn | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.question !== "string" || typeof t.answer !== "string") return null;
  const turn: Turn = {
    question: str(t.question, 4000),
    answer: str(t.answer, 20000),
    wpm: int(t.wpm, 0, 1000, 0),
  };
  if (t.take !== undefined && t.take !== null) turn.take = int(t.take, 1, 10, 1);
  if (t.probe !== undefined) turn.probe = parseProbe(t.probe);
  const feedback = parseFeedback(t.feedback);
  if (feedback) turn.feedback = feedback;
  return turn;
}

export function parseReport(raw: unknown): Report | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.grade !== "string") return null;
  return {
    grade: str(r.grade, 2),
    total: int(r.total, 0, 100, 0),
    scores: parseScores(r.scores),
    summary: str(r.summary, 4000),
    strengths: strings(r.strengths),
    improvements: strings(r.improvements),
  };
}

export function parseNextStep(raw: unknown): NextStep | null {
  if (!raw || typeof raw !== "object") return null;
  const n = raw as Record<string, unknown>;
  if (typeof n.currentQuestion !== "string" || !n.currentQuestion.trim()) {
    return null;
  }
  return {
    currentQuestion: str(n.currentQuestion, 4000),
    qCount: int(n.qCount, 1, 10, 1),
    take: int(n.take, 1, 10, 1),
    probe: parseProbe(n.probe),
    probeDepth: int(n.probeDepth, 0, 10, 0),
  };
}

export type NewSessionInput = {
  mode: Mode;
  occupation: string;
  totalQuestions: number;
  totalTakes: number;
  questionSource: QuestionSource;
  ownQuestion: string;
  currentQuestion: string;
};

export function parseNewSession(raw: unknown): NewSessionInput | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const occupation = str(s.occupation, 200).trim();
  const currentQuestion = str(s.currentQuestion, 4000).trim();
  if (!occupation || !currentQuestion) return null;
  const mode = parseMode(s.mode);
  return {
    mode,
    occupation,
    totalQuestions: int(s.totalQuestions, 1, 10, 5),
    totalTakes: mode === "pinpoint" ? int(s.totalTakes, 1, 10, 2) : 1,
    questionSource: s.questionSource === "own" ? "own" : "generate",
    ownQuestion: str(s.ownQuestion, 4000).trim(),
    currentQuestion,
  };
}

// ---------------------------------------------------------------------------
// Row <-> client shapes
// ---------------------------------------------------------------------------

const asJson = (value: unknown) => value as Json;

function turnFromRow(row: TurnRow, mode: Mode): Turn {
  const turn: Turn = {
    question: row.question,
    answer: row.transcript,
    wpm: row.wpm,
  };
  if (row.take !== null) turn.take = row.take;
  // /api/respond always sets `probe` on Pressure turns (null when it moved on).
  if (mode === "pressure") {
    turn.probe = isDimension(row.probe_id)
      ? { id: row.probe_id, name: row.probe_name ?? "" }
      : null;
  }
  const feedback = parseFeedback(row.feedback);
  if (feedback) turn.feedback = feedback;
  return turn;
}

export function reportFromRow(row: SessionRow): Report | null {
  return parseReport(row.report);
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** Opens a session, abandoning any interview the user left in progress. */
export async function createSession(
  db: Db,
  userId: string,
  input: NewSessionInput
): Promise<string> {
  check(
    "abandon_previous",
    await db
      .from("interview_sessions")
      .update({ status: "abandoned" })
      .eq("user_id", userId)
      .eq("status", "in_progress")
  );

  const row = check(
    "create_session",
    await db
      .from("interview_sessions")
      .insert({
        user_id: userId,
        mode: input.mode,
        occupation: input.occupation,
        total_questions: input.totalQuestions,
        total_takes: input.totalTakes,
        question_source: input.questionSource,
        own_question:
          input.questionSource === "own" ? input.ownQuestion || null : null,
        current_question: input.currentQuestion,
        q_count: 1,
        take: 1,
      })
      .select("id")
      .single()
  );
  if (!row) throw new DbError("create_session", undefined, "no row returned");
  return row.id;
}

/**
 * Saves one answered turn and moves the session on: to the next question, or
 * to completed with its report. Every step is idempotent — the turn upserts on
 * (session_id, turn_index) and the dimension scores on (session_id, dimension)
 * — so a retried or double-submitted save converges on the same rows.
 */
export async function recordAnswer(
  db: Db,
  userId: string,
  input: {
    sessionId: string;
    turnIndex: number;
    turn: Turn;
    next: NextStep | null;
    report: Report | null;
  }
) {
  const { sessionId, turnIndex, turn, next, report } = input;

  check(
    "save_turn",
    await db.from("interview_turns").upsert(
      {
        session_id: sessionId,
        user_id: userId,
        turn_index: turnIndex,
        question: turn.question,
        transcript: turn.answer,
        wpm: turn.wpm,
        take: turn.take ?? null,
        probe_id: turn.probe?.id ?? null,
        probe_name: turn.probe?.name ?? null,
        filler_rate: turn.feedback?.fillerRate ?? null,
        feedback: turn.feedback ? asJson(turn.feedback) : null,
      },
      { onConflict: "session_id,turn_index" }
    )
  );

  if (report) {
    const completedAt = new Date().toISOString();
    // The session first: its `report` snapshot is what history renders, so it
    // must land even if the trend rows below fail.
    check(
      "complete_session",
      await db
        .from("interview_sessions")
        .update({
          status: "completed",
          completed_at: completedAt,
          grade: report.grade,
          total_score: report.total,
          summary: report.summary,
          strengths: report.strengths,
          improvements: report.improvements,
          report: asJson(report),
        })
        .eq("id", sessionId)
        .eq("user_id", userId)
    );
    if (report.scores.length > 0) {
      check(
        "save_dimension_scores",
        await db.from("session_dimension_scores").upsert(
          report.scores.map((s) => ({
            session_id: sessionId,
            user_id: userId,
            dimension: s.id,
            score: s.score,
            note: s.note,
            recorded_at: completedAt,
          })),
          { onConflict: "session_id,dimension" }
        )
      );
    }
    return;
  }

  if (next) {
    check(
      "advance_session",
      await db
        .from("interview_sessions")
        .update({
          current_question: next.currentQuestion,
          q_count: next.qCount,
          take: next.take,
          probe_id: next.probe?.id ?? null,
          probe_name: next.probe?.name ?? null,
          probe_depth: next.probeDepth,
        })
        .eq("id", sessionId)
        .eq("user_id", userId)
    );
  }
}

export async function abandonSession(db: Db, userId: string, sessionId: string) {
  check(
    "abandon_session",
    await db
      .from("interview_sessions")
      .update({ status: "abandoned" })
      .eq("id", sessionId)
      .eq("user_id", userId)
      .eq("status", "in_progress")
  );
}

/** Deletes a session; its turns and scores go with it (ON DELETE CASCADE). */
export async function deleteSession(db: Db, userId: string, sessionId: string) {
  check(
    "delete_session",
    await db
      .from("interview_sessions")
      .delete()
      .eq("id", sessionId)
      .eq("user_id", userId)
  );
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

async function loadTurns(db: Db, userId: string, sessionId: string, mode: Mode) {
  const rows = check(
    "load_turns",
    await db
      .from("interview_turns")
      .select("*")
      .eq("session_id", sessionId)
      .eq("user_id", userId)
      .order("turn_index", { ascending: true })
  );
  return (rows ?? []).map((row) => turnFromRow(row, mode));
}

/** The interview to offer on the setup screen, if there is a live one. */
export async function getResumableSession(
  db: Db,
  userId: string
): Promise<ResumableSession | null> {
  const row = check(
    "load_resumable",
    await db
      .from("interview_sessions")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "in_progress")
      .maybeSingle()
  );
  if (!row) return null;

  const ageMs = Date.now() - new Date(row.updated_at).getTime();
  if (ageMs > STALE_AFTER_DAYS * 24 * 60 * 60 * 1000) {
    await abandonSession(db, userId, row.id);
    return null;
  }

  const mode = parseMode(row.mode);
  return {
    id: row.id,
    mode,
    occupation: row.occupation,
    totalQuestions: row.total_questions,
    totalTakes: row.total_takes,
    questionSource: row.question_source === "own" ? "own" : "generate",
    ownQuestion: row.own_question ?? "",
    currentQuestion: row.current_question,
    qCount: row.q_count,
    take: row.take,
    probe: isDimension(row.probe_id)
      ? { id: row.probe_id, name: row.probe_name ?? "" }
      : null,
    probeDepth: row.probe_depth,
    history: await loadTurns(db, userId, row.id, mode),
    startedAt: row.started_at,
    updatedAt: row.updated_at,
  };
}

export type SessionSummary = Pick<
  SessionRow,
  | "id"
  | "occupation"
  | "status"
  | "grade"
  | "total_score"
  | "started_at"
  | "completed_at"
  | "total_questions"
  | "total_takes"
  | "q_count"
  | "take"
> & { mode: Mode };

export async function listSessions(
  db: Db,
  userId: string,
  limit = 100
): Promise<SessionSummary[]> {
  const rows = check(
    "list_sessions",
    await db
      .from("interview_sessions")
      .select(
        "id, mode, occupation, status, grade, total_score, started_at, completed_at, total_questions, total_takes, q_count, take"
      )
      .eq("user_id", userId)
      .order("started_at", { ascending: false })
      .limit(limit)
  );
  return (rows ?? []).map((r) => ({ ...r, mode: parseMode(r.mode) }));
}

export type SessionDetail = {
  session: SessionRow & { mode: Mode };
  report: Report | null;
  history: Turn[];
};

export async function getSessionDetail(
  db: Db,
  userId: string,
  sessionId: string
): Promise<SessionDetail | null> {
  const row = check(
    "load_session",
    await db
      .from("interview_sessions")
      .select("*")
      .eq("id", sessionId)
      .eq("user_id", userId)
      .maybeSingle()
  );
  if (!row) return null;
  const mode = parseMode(row.mode);
  return {
    session: { ...row, mode },
    report: reportFromRow(row),
    history: await loadTurns(db, userId, row.id, mode),
  };
}

export type TrendPoint = {
  dimension: DimensionId;
  score: number;
  recordedAt: string;
};

/** Scored (non-abstained) dimensions of completed sessions, oldest first. */
export async function getDimensionTrend(
  db: Db,
  userId: string,
  limit = 500
): Promise<TrendPoint[]> {
  const rows = check(
    "load_trend",
    await db
      .from("session_dimension_scores")
      .select("dimension, score, recorded_at")
      .eq("user_id", userId)
      .not("score", "is", null)
      // Newest first so the limit keeps the most recent points, then flip.
      .order("recorded_at", { ascending: false })
      .limit(limit)
  );
  return (rows ?? []).reverse().flatMap((r) =>
    isDimension(r.dimension) && r.score !== null
      ? [{ dimension: r.dimension, score: r.score, recordedAt: r.recorded_at }]
      : []
  );
}
