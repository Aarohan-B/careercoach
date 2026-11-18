"use client";

import Link from "next/link";
import { useState } from "react";
import { getCaptchaToken } from "@/lib/supabase/captcha";
import { createClient } from "@/lib/supabase/client";
import { resetSessionCache } from "@/lib/supabase/guest";

type State = "signed-out" | "guest" | "member";

/**
 * - `save`     a guest keeps their history by adding an email to the anonymous
 *              user they already are (same auth.uid(), so nothing moves). The
 *              password comes after the email is confirmed: Supabase only lets
 *              a guest set one once the email is verified.
 * - `sign-in`  email + password.
 * - `sign-up`  a new account (signed-out visitors only; a guest saves instead).
 * - `forgot`   emails a reset link that lands on `set-password`.
 * - `set-password` after a guest confirms their email, after a reset link, or
 *              when a member changes their password.
 */
type Mode = "save" | "sign-in" | "sign-up" | "forgot" | "set-password";

const PASSWORD_HINT = "At least 8 characters, with letters and numbers.";

export function LoginForm({
  state,
  email: currentEmail,
  next,
  setPassword,
}: {
  state: State;
  email: string | null;
  next: string;
  setPassword: boolean;
}) {
  const [mode, setMode] = useState<Mode>(
    state === "member" && setPassword ? "set-password" : state === "guest" ? "save" : "sign-in"
  );
  const [email, setEmail] = useState("");
  const [password, setPasswordValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [passwordSaved, setPasswordSaved] = useState(false);

  const callback = (path: string) =>
    `${window.location.origin}/auth/confirm?next=${encodeURIComponent(path)}`;

  function go(to: Mode) {
    setMode(to);
    setError("");
    setPasswordValue("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const address = email.trim();
    setBusy(true);
    setError("");
    const supabase = createClient();
    try {
      if (mode === "save") {
        // Links the email to the current anonymous user once they confirm it.
        const { error } = await supabase.auth.updateUser(
          { email: address },
          { emailRedirectTo: callback("/login?set=password") }
        );
        if (error) throw error;
        setSentTo(address);
      } else if (mode === "sign-in") {
        const { error } = await supabase.auth.signInWithPassword({
          email: address,
          password,
          options: { captchaToken: await getCaptchaToken() },
        });
        if (error) throw error;
        resetSessionCache();
        window.location.href = next;
        return;
      } else if (mode === "sign-up") {
        const { data, error } = await supabase.auth.signUp({
          email: address,
          password,
          options: {
            emailRedirectTo: callback(next),
            captchaToken: await getCaptchaToken(),
          },
        });
        if (error) throw error;
        if (data.session) {
          // Email confirmation is off: already signed in.
          resetSessionCache();
          window.location.href = next;
          return;
        }
        setSentTo(address);
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(address, {
          redirectTo: callback("/login?set=password"),
          captchaToken: await getCaptchaToken(),
        });
        if (error) throw error;
        setSentTo(address);
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPasswordSaved(true);
      }
      setPasswordValue("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong.";
      setError(
        mode === "save" && /already|registered|exists/i.test(message)
          ? "That email already has an account. Sign in to it instead (your guest history stays on this guest account)."
          : /invalid login credentials/i.test(message)
            ? "That email and password don't match."
            : /email not confirmed/i.test(message)
              ? "Confirm your email first — open the link we sent when you signed up."
              : message
      );
    } finally {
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

  if (state === "member" && (mode !== "set-password" || passwordSaved)) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-[30px] leading-tight font-bold tracking-tight">
          {passwordSaved ? (
            <>
              Password <span className="mark">saved</span>
            </>
          ) : (
            <>
              You&rsquo;re <span className="mark">signed in</span>
            </>
          )}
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
        {!passwordSaved && (
          <button onClick={() => go("set-password")} className="label self-start hover:text-ink">
            Change password
          </button>
        )}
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
          {mode === "save"
            ? `We sent a confirmation link to ${sentTo}. Open it in this browser, then choose a password — your guest history becomes part of that account.`
            : mode === "forgot"
              ? `If ${sentTo} has an account, we sent it a link to choose a new password. Open it in this browser.`
              : `We sent a confirmation link to ${sentTo}. Open it in this browser to finish creating your account.`}
        </p>
        <button onClick={() => setSentTo("")} className="label self-start hover:text-ink">
          Use a different email
        </button>
      </div>
    );
  }

  const copy: Record<Mode, { title: React.ReactNode; body: string; submit: string }> = {
    save: {
      title: (
        <>
          Save your <span className="mark">history</span>
        </>
      ),
      body: "You're practising as a guest. Add your email to keep your interviews on any device — you'll choose a password once it's confirmed. Nothing you've done so far is lost.",
      submit: "Save",
    },
    "sign-in": {
      title: (
        <>
          Sign <span className="mark">in</span>
        </>
      ),
      body:
        state === "guest"
          ? "Signing in to another account leaves this guest's history on this guest account."
          : "Welcome back. Your interviews are waiting.",
      submit: "Sign in",
    },
    "sign-up": {
      title: (
        <>
          Create an <span className="mark">account</span>
        </>
      ),
      body: "Keep every interview, grade and rubric score across devices.",
      submit: "Create account",
    },
    forgot: {
      title: (
        <>
          Reset your <span className="mark">password</span>
        </>
      ),
      body: "We'll email you a link to choose a new one.",
      submit: "Send link",
    },
    "set-password": {
      title: (
        <>
          Choose a <span className="mark">password</span>
        </>
      ),
      body: `${currentEmail ? `For ${currentEmail}. ` : ""}${PASSWORD_HINT}`,
      submit: "Save password",
    },
  };
  const { title, body, submit } = copy[mode];
  const needsEmail = mode !== "set-password";
  const needsPassword = mode === "sign-in" || mode === "sign-up" || mode === "set-password";
  const newPassword = mode === "sign-up" || mode === "set-password";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[30px] leading-tight font-bold tracking-tight sm:text-[36px]">
          {title}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--muted)]">{body}</p>
      </div>

      {error && (
        <p role="alert" className="rounded-2xl border border-ink bg-grey px-5 py-4 text-sm">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {needsEmail && (
          <input
            type="email"
            required
            autoComplete="email"
            aria-label="Email"
            className="w-full rounded-[14px] border border-ink bg-white px-5 py-4 text-[15px] placeholder-[var(--faint)] outline-none focus:bg-lime/20"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
        {needsPassword && (
          <input
            type="password"
            required
            minLength={newPassword ? 8 : undefined}
            autoComplete={newPassword ? "new-password" : "current-password"}
            aria-label={newPassword ? "New password" : "Password"}
            className="w-full rounded-[14px] border border-ink bg-white px-5 py-4 text-[15px] placeholder-[var(--faint)] outline-none focus:bg-lime/20"
            placeholder={newPassword ? "New password" : "Password"}
            value={password}
            onChange={(e) => setPasswordValue(e.target.value)}
          />
        )}
        {mode === "sign-up" && <p className="label -mt-1">{PASSWORD_HINT}</p>}
        <button
          type="submit"
          disabled={busy || (needsEmail && !email.trim()) || (needsPassword && !password)}
          className="btn btn-dark px-6 py-4 text-[15px] disabled:cursor-not-allowed"
        >
          {busy ? "One moment…" : submit}
        </button>
      </form>

      <div className="flex flex-col items-start gap-2">
        {mode === "sign-in" && (
          <>
            <button onClick={() => go("forgot")} className="label text-left hover:text-ink">
              Forgot your password?
            </button>
            {state === "signed-out" && (
              <button onClick={() => go("sign-up")} className="label text-left hover:text-ink">
                New here? Create an account
              </button>
            )}
          </>
        )}
        {(mode === "sign-up" || mode === "forgot") && (
          <button onClick={() => go("sign-in")} className="label text-left hover:text-ink">
            &larr; Back to sign in
          </button>
        )}
        {state === "guest" && mode === "save" && (
          <button
            onClick={() => go("sign-in")}
            className="label text-left leading-relaxed hover:text-ink"
          >
            Already have an account? Sign in instead — this guest&rsquo;s history stays here
          </button>
        )}
        {state === "guest" && mode === "sign-in" && (
          <button onClick={() => go("save")} className="label text-left hover:text-ink">
            &larr; Save this guest&rsquo;s history instead
          </button>
        )}
        {state === "member" && mode === "set-password" && (
          <button onClick={() => go("sign-in")} className="label text-left hover:text-ink">
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
