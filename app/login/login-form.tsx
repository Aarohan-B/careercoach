"use client";

import Link from "next/link";
import { useState } from "react";
import { getCaptchaToken } from "@/lib/supabase/captcha";
import { createClient } from "@/lib/supabase/client";
import { resetSessionCache } from "@/lib/supabase/guest";

type State = "signed-out" | "guest" | "member";

/**
 * Two jobs on one card:
 *  - a guest saves their history by linking an email or Google identity to the
 *    anonymous user they already are (same auth.uid(), so nothing moves);
 *  - anyone else signs in with a magic link or Google.
 */
export function LoginForm({
  state,
  email: currentEmail,
  next,
}: {
  state: State;
  email: string | null;
  next: string;
}) {
  // A guest can also choose to sign in to an existing account instead.
  const [upgrade, setUpgrade] = useState(state === "guest");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");

  const callback = (path: string) =>
    `${window.location.origin}/auth/confirm?next=${encodeURIComponent(path)}`;

  async function handleEmail(e: React.FormEvent) {
    e.preventDefault();
    const address = email.trim();
    if (!address) return;
    setBusy(true);
    setError("");
    const supabase = createClient();
    try {
      if (upgrade) {
        // Links the email to the current anonymous user once they confirm it.
        const { error } = await supabase.auth.updateUser(
          { email: address },
          { emailRedirectTo: callback("/history") }
        );
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signInWithOtp({
          email: address,
          options: {
            emailRedirectTo: callback(next),
            captchaToken: await getCaptchaToken(),
          },
        });
        if (error) throw error;
      }
      setSentTo(address);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong.";
      setError(
        upgrade && /already|registered|exists/i.test(message)
          ? "That email already has an account. Sign in to it instead (your guest history stays on this guest account)."
          : message
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setBusy(true);
    setError("");
    const supabase = createClient();
    const { error } = upgrade
      ? await supabase.auth.linkIdentity({
          provider: "google",
          options: { redirectTo: callback("/history") },
        })
      : await supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: callback(next) },
        });
    // On success the browser is already on its way to Google.
    if (error) {
      setError(error.message);
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    await createClient().auth.signOut();
    resetSessionCache();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload deliberately drops all of the signed-out user's client state
    window.location.href = "/";
  }

  if (state === "member") {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-[30px] leading-tight font-bold tracking-tight">
          You&rsquo;re <span className="mark">signed in</span>
        </h1>
        <p className="text-[15px] leading-relaxed text-[var(--muted)]">
          {currentEmail ? `As ${currentEmail}. ` : ""}Your interviews are saved
          to your account.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/history" className="btn btn-lime px-6 py-3 text-[15px]">
            View history
          </Link>
          <button
            onClick={signOut}
            disabled={busy}
            className="btn btn-white px-6 py-3 text-[15px] disabled:cursor-not-allowed"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-[30px] leading-tight font-bold tracking-tight">
          Check your <span className="mark">inbox</span>
        </h1>
        <p className="text-[15px] leading-relaxed text-[var(--muted)]">
          {upgrade
            ? `We sent a confirmation link to ${sentTo}. Open it and your guest history becomes part of that account.`
            : `We sent a sign-in link to ${sentTo}. Open it on this device to continue.`}
        </p>
        <button
          onClick={() => setSentTo("")}
          className="label self-start hover:text-ink"
        >
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[30px] leading-tight font-bold tracking-tight sm:text-[36px]">
          {upgrade ? (
            <>
              Save your <span className="mark">history</span>
            </>
          ) : (
            <>
              Sign <span className="mark">in</span>
            </>
          )}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--muted)]">
          {upgrade
            ? "You're practising as a guest. Add an email or Google account to keep your interviews on any device. Nothing you've done so far is lost."
            : "Use a magic link or Google. No password needed."}
        </p>
      </div>

      {error && (
        <p className="rounded-2xl border border-ink bg-grey px-5 py-4 text-sm">
          {error}
        </p>
      )}

      <button
        onClick={handleGoogle}
        disabled={busy}
        className="btn btn-white flex items-center justify-center gap-3 px-6 py-4 text-[15px] disabled:cursor-not-allowed"
      >
        <GoogleMark />
        {upgrade ? "Link Google account" : "Continue with Google"}
      </button>

      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-ink/15" />
        <span className="label">or email</span>
        <span className="h-px flex-1 bg-ink/15" />
      </div>

      <form onSubmit={handleEmail} className="flex flex-col gap-4 sm:flex-row">
        <input
          type="email"
          required
          autoComplete="email"
          className="w-full rounded-[14px] border border-ink bg-white px-5 py-4 text-[15px] placeholder-[var(--faint)] outline-none focus:bg-lime/20"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <button
          type="submit"
          disabled={busy || !email.trim()}
          className="btn btn-dark shrink-0 px-6 py-4 text-[15px] disabled:cursor-not-allowed"
        >
          {busy ? "Sending…" : upgrade ? "Save" : "Send link"}
        </button>
      </form>

      {state === "guest" && (
        <button
          onClick={() => {
            setUpgrade(!upgrade);
            setError("");
          }}
          className="label self-start text-left leading-relaxed hover:text-ink"
        >
          {upgrade
            ? "Already have an account? Sign in instead — this guest's history stays here"
            : "← Save this guest's history instead"}
        </button>
      )}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path
        fill="currentColor"
        d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.96S8.78 6.26 12 6.26c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.7 14.56 2.75 12 2.75 6.9 2.75 2.75 6.9 2.75 12s4.15 9.25 9.25 9.25c5.34 0 8.88-3.75 8.88-9.04 0-.6-.07-1.07-.15-1.11Z"
      />
    </svg>
  );
}
