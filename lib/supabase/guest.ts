import { getCaptchaToken } from "./captcha";
import { createClient } from "./client";

/**
 * Makes sure the browser has a Supabase session before the app calls an API
 * that needs one. A visitor with no session is signed in anonymously: a real
 * auth.uid() with no PII, so RLS and persistence work exactly as they do for a
 * full account, and the guest can add an email and password later.
 *
 * Done in the browser rather than in proxy.ts on purpose: crawlers and link
 * previewers never run it, so they never mint throwaway users.
 *
 * The promise is shared, so concurrent callers sign in once.
 */
let pending: Promise<EnsureResult> | null = null;

export type EnsureResult = { ok: true } | { ok: false; error: string };

export function ensureSession(): Promise<EnsureResult> {
  pending ??= (async (): Promise<EnsureResult> => {
    try {
      const supabase = createClient();
      // getSession() reads local storage only; fine here because nothing is
      // authorized on it — the server verifies the token on every call.
      const { data } = await supabase.auth.getSession();
      if (data.session) return { ok: true };

      const captchaToken = await getCaptchaToken();
      const { error } = await supabase.auth.signInAnonymously({
        options: { captchaToken },
      });
      if (error) throw error;
      return { ok: true };
    } catch (error) {
      console.error("[auth] guest sign-in failed", {
        message: error instanceof Error ? error.message : String(error),
      });
      return {
        ok: false,
        error:
          "Couldn't start a guest session. Sign in from the top of the page to continue.",
      };
    }
  })();

  const current = pending;
  // A failure should not stick: let the next caller try again.
  current.then((result) => {
    if (!result.ok && pending === current) pending = null;
  });
  return current;
}

/** Forget the cached result, e.g. after signing out. */
export function resetSessionCache() {
  pending = null;
}
