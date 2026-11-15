"use server";

import { revalidatePath } from "next/cache";
import {
  abandonSession,
  createSession,
  DbError,
  deleteSession,
  getResumableSession,
  parseNewSession,
  parseNextStep,
  parseReport,
  parseTurn,
  recordAnswer,
} from "@/lib/db/interviews";
import type { ResumableSession } from "@/lib/interview";
import { getAuthedUser } from "@/lib/supabase/server";

/**
 * Persistence for the interview page. Server Functions are reachable by direct
 * POST, so each one verifies the caller with getClaims() and coerces its input;
 * the writes then run as that user under RLS.
 *
 * None of these throw. They resolve to `{ ok: false, error }` so a failed save
 * never interrupts an interview: the page shows a non-blocking warning, and the
 * failure is logged here without any PII (operation and Postgres code only).
 */

export type SaveResult<T = null> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(op: string, error: unknown): { ok: false; error: string } {
  if (error instanceof DbError) {
    console.error(`[history] ${op} failed`, { dbOp: error.op, code: error.code, message: error.message });
  } else {
    console.error(`[history] ${op} failed`, {
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return { ok: false, error: "Your progress couldn't be saved." };
}

const notSignedIn = { ok: false as const, error: "You're not signed in, so this interview isn't being saved." };

export async function startSessionAction(input: unknown): Promise<SaveResult<{ sessionId: string }>> {
  const user = await getAuthedUser();
  if (!user) return notSignedIn;
  const parsed = parseNewSession(input);
  if (!parsed) return fail("start_session", new Error("invalid input"));
  try {
    const sessionId = await createSession(user.supabase, user.userId, parsed);
    return { ok: true, data: { sessionId } };
  } catch (error) {
    return fail("start_session", error);
  }
}

export async function recordAnswerAction(input: {
  sessionId: unknown;
  turnIndex: unknown;
  turn: unknown;
  next?: unknown;
  report?: unknown;
}): Promise<SaveResult> {
  const user = await getAuthedUser();
  if (!user) return notSignedIn;

  const sessionId = String(input?.sessionId ?? "");
  const turnIndex = Number(input?.turnIndex);
  const turn = parseTurn(input?.turn);
  const report = input?.report === undefined ? null : parseReport(input.report);
  const next = input?.next === undefined ? null : parseNextStep(input.next);
  if (
    !UUID.test(sessionId) ||
    !Number.isInteger(turnIndex) ||
    turnIndex < 0 ||
    turnIndex > 99 ||
    !turn ||
    (input?.report !== undefined && !report) ||
    (!report && !next)
  ) {
    return fail("record_answer", new Error("invalid input"));
  }

  try {
    await recordAnswer(user.supabase, user.userId, { sessionId, turnIndex, turn, next, report });
    if (report) revalidatePath("/history");
    return { ok: true, data: null };
  } catch (error) {
    return fail("record_answer", error);
  }
}

export async function getResumableSessionAction(): Promise<SaveResult<ResumableSession | null>> {
  const user = await getAuthedUser();
  if (!user) return { ok: true, data: null };
  try {
    return { ok: true, data: await getResumableSession(user.supabase, user.userId) };
  } catch (error) {
    return fail("load_resumable", error);
  }
}

export async function abandonSessionAction(sessionId: unknown): Promise<SaveResult> {
  const user = await getAuthedUser();
  if (!user) return notSignedIn;
  const id = String(sessionId ?? "");
  if (!UUID.test(id)) return fail("abandon_session", new Error("invalid input"));
  try {
    await abandonSession(user.supabase, user.userId, id);
    revalidatePath("/history");
    return { ok: true, data: null };
  } catch (error) {
    return fail("abandon_session", error);
  }
}

export async function deleteSessionAction(sessionId: unknown): Promise<SaveResult> {
  const user = await getAuthedUser();
  if (!user) return notSignedIn;
  const id = String(sessionId ?? "");
  if (!UUID.test(id)) return fail("delete_session", new Error("invalid input"));
  try {
    await deleteSession(user.supabase, user.userId, id);
    revalidatePath("/history");
    return { ok: true, data: null };
  } catch (error) {
    return fail("delete_session", error);
  }
}
