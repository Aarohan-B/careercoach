/**
 * Lets the tab that opened an email link talk to the tab that is waiting for
 * it, in the same browser. The waiting tab ("check your inbox") answers a
 * `confirmed` with an `ack` and carries on signed in, so the link's tab knows
 * it can close itself instead of opening a second copy of the app.
 */
export const AUTH_CHANNEL = "careercoach-auth";

export type AuthMessage = { type: "confirmed" } | { type: "ack" };

/** Null where BroadcastChannel is missing (very old browsers): callers fall back. */
export function openAuthChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(AUTH_CHANNEL);
}
