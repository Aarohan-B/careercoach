import { createClient } from "./client";

/**
 * Confirms the browser still has a signed-in account before the app calls an
 * API that needs one. The app requires sign-in (proxy.ts sends visitors to
 * /login), so this only catches a session that expired or was signed out in
 * another tab — and sends the user back to sign in rather than failing later.
 *
 * The promise is shared, so concurrent callers check once.
 */
let pending: Promise<EnsureResult> | null = null;

export type EnsureResult = { ok: true } | { ok: false; error: string };

export function ensureSession(): Promise<EnsureResult> {
  pending ??= (async (): Promise<EnsureResult> => {
    // getSession() reads local storage only; fine here because nothing is
    // authorized on it — the server verifies the token on every call.
    const { data } = await createClient().auth.getSession();
    if (data.session && !data.session.user.is_anonymous) return { ok: true };

    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load so the proxy and server see the signed-out state
    window.location.href = "/login";
    return { ok: false, error: "You're signed out. Sign in again to continue." };
  })();

  const current = pending;
  // A failure should not stick: let the next caller check again.
  current.then((result) => {
    if (!result.ok && pending === current) pending = null;
  });
  return current;
}

/** Forget the cached result, e.g. after signing out. */
export function resetSessionCache() {
  pending = null;
}
