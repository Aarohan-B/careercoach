"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { openAuthChannel, type AuthMessage } from "@/lib/auth-channel";
import { getCaptchaToken } from "@/lib/supabase/captcha";
import { createClient } from "@/lib/supabase/client";
import { resetSessionCache } from "@/lib/supabase/session";

type State = "signed-out" | "member";

/**
 * The app requires an account, so this is the front door:
 * - `sign-in`  email + password.
 * - `sign-up`  a new account; the email must be confirmed before signing in.
 * - `forgot`   emails a reset link that lands on `set-password`.
 * - `set-password` after a reset link, or when a member changes their password.
 */
type Mode = "sign-in" | "sign-up" | "forgot" | "set-password";

/**
 * Prompts shown above the form after a failed attempt:
 * - `no-account`  sign-in failed. Supabase deliberately gives the same answer
 *                 for "no such account" and "wrong password", so we offer both
 *                 ways forward: create an account, or reset the password.
 * - `unconfirmed` the account exists but its email isn't confirmed yet.
 * - `exists`      sign-up for an email that already has an account.
 */
type Notice = "no-account" | "unconfirmed" | "exists" | null;

/** After an email is sent: which one, and to whom. */
type Sent = { kind: "signup" | "recovery"; email: string } | null;

const RESEND_COOLDOWN = 60; // matches auth.email.max_frequency

const PASSWORD_RULES = [
  { label: "8+ characters", test: (p: string) => p.length >= 8 },
  { label: "A letter", test: (p: string) => /[a-z]/i.test(p) },
  { label: "A number", test: (p: string) => /\d/.test(p) },
];

/** A shortcut to the user's inbox for the big providers; null otherwise. */
function inboxFor(email: string): { name: string; url: string } | null {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (["gmail.com", "googlemail.com"].includes(domain))
    return { name: "Gmail", url: "https://mail.google.com/mail/u/0/#search/from%3Atrycareercoach.com" };
  if (["outlook.com", "hotmail.com", "live.com", "msn.com"].includes(domain))
    return { name: "Outlook", url: "https://outlook.live.com/mail/0/" };
  if (["yahoo.com", "ymail.com"].includes(domain)) return { name: "Yahoo Mail", url: "https://mail.yahoo.com/" };
  if (["icloud.com", "me.com", "mac.com"].includes(domain)) return { name: "iCloud Mail", url: "https://www.icloud.com/mail/" };
  if (["proton.me", "protonmail.com", "pm.me"].includes(domain)) return { name: "Proton Mail", url: "https://mail.proton.me/" };
  return null;
}

const inputClass =
  "w-full rounded-[14px] border border-ink bg-white px-4 py-3.5 text-[15px] placeholder-[var(--faint)] outline-none transition-shadow focus:shadow-[0_0_0_4px_var(--lime)]";

export function LoginForm({
  state,
  email: currentEmail,
  next,
  setPassword,
  startWithSignUp = false,
}: {
  state: State;
  email: string | null;
  next: string;
  setPassword: boolean;
  startWithSignUp?: boolean;
}) {
  const [mode, setMode] = useState<Mode>(
    state === "member" && setPassword ? "set-password" : startWithSignUp ? "sign-up" : "sign-in"
  );
  const [email, setEmail] = useState("");
  const [password, setPasswordValue] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [sent, setSent] = useState<Sent>(null);
  const [cooldown, setCooldown] = useState(0);
  const [resent, setResent] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);

  const callback = (path: string) =>
    `${window.location.origin}/auth/confirm?next=${encodeURIComponent(path)}`;

  function go(to: Mode, keepEmail = true) {
    setMode(to);
    setError("");
    setNotice(null);
    setPasswordValue("");
    setShowPassword(false);
    if (!keepEmail) setEmail("");
  }

  function emailSent(kind: "signup" | "recovery", to: string) {
    setSent({ kind, email: to });
    setNotice(null);
    setResent(false);
    setCooldown(RESEND_COOLDOWN);
    setPasswordValue("");
  }

  // Resend countdown.
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Waiting for a new account's confirmation: carry on here as soon as the
  // email link is opened in this browser (the link's tab announces it, then
  // closes), or when the user comes back to this tab already signed in.
  useEffect(() => {
    if (sent?.kind !== "signup") return;
    let done = false;
    const proceed = () => {
      if (done) return;
      done = true;
      setConfirmed(true);
      resetSessionCache();
      setTimeout(() => {
        window.location.href = next;
      }, 1200);
    };
    const channel = openAuthChannel();
    if (channel) {
      channel.onmessage = (e: MessageEvent<AuthMessage>) => {
        if (e.data?.type === "confirmed") {
          channel.postMessage({ type: "ack" } satisfies AuthMessage);
          proceed();
        }
      };
    }
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const { data } = await createClient().auth.getSession();
      if (data.session && !data.session.user.is_anonymous) proceed();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      channel?.close();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [sent, next]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const address = email.trim();
    setBusy(true);
    setError("");
    setNotice(null);
    const supabase = createClient();
    try {
      if (mode === "sign-in") {
        const { error } = await supabase.auth.signInWithPassword({
          email: address,
          password,
          options: { captchaToken: await getCaptchaToken() },
        });
        if (error) {
          if (/invalid login credentials/i.test(error.message)) return setNotice("no-account");
          if (/email not confirmed/i.test(error.message)) return setNotice("unconfirmed");
          throw error;
        }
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
        if (error) {
          if (/already registered|already exists/i.test(error.message)) return setNotice("exists");
          throw error;
        }
        if (data.session) {
          // Email confirmation is off: already signed in.
          resetSessionCache();
          window.location.href = next;
          return;
        }
        // With confirmations on, Supabase answers an existing email with a
        // user that has no identities instead of an error.
        if (data.user && data.user.identities?.length === 0) return setNotice("exists");
        emailSent("signup", address);
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(address, {
          redirectTo: callback("/login?set=password"),
          captchaToken: await getCaptchaToken(),
        });
        if (error) throw error;
        emailSent("recovery", address);
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPasswordSaved(true);
        setPasswordValue("");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong.";
      setError(
        /rate limit|too many/i.test(message)
          ? "Too many attempts. Wait a minute and try again."
          : message
      );
    } finally {
      setBusy(false);
    }
  }

  /** Sends the confirmation email again, from the inbox screen or a notice. */
  async function resend(kind: "signup" | "recovery", to: string) {
    setBusy(true);
    setError("");
    const supabase = createClient();
    try {
      const captchaToken = await getCaptchaToken();
      const { error } =
        kind === "signup"
          ? await supabase.auth.resend({
              type: "signup",
              email: to,
              options: { emailRedirectTo: callback(next), captchaToken },
            })
          : await supabase.auth.resetPasswordForEmail(to, {
              redirectTo: callback("/login?set=password"),
              captchaToken,
            });
      if (error) throw error;
      emailSent(kind, to);
      setResent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the email.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    await createClient().auth.signOut();
    resetSessionCache();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload deliberately drops all of the signed-out user's client state
    window.location.href = "/login";
  }

  // ── Signed in ────────────────────────────────────────────────────────────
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
          <Link href={passwordSaved ? next : "/"} className="btn btn-lime px-6 py-3 text-[15px]">
            Start practising
          </Link>
          <Link href="/history" className="btn btn-white px-6 py-3 text-[15px]">
            View history
          </Link>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {!passwordSaved && (
            <button onClick={() => go("set-password")} className="label hover:text-ink">
              Change password
            </button>
          )}
          <button onClick={signOut} disabled={busy} className="label hover:text-ink">
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // ── Check your inbox ─────────────────────────────────────────────────────
  if (sent) {
    const inbox = inboxFor(sent.email);
    const isSignup = sent.kind === "signup";
    return (
      <div className="flex flex-col gap-6">
        <div
          aria-hidden="true"
          className={`flex h-14 w-14 items-center justify-center rounded-2xl border border-ink shadow-[0_4px_0_0_var(--foreground)] ${confirmed ? "bg-lime" : "bg-grey"}`}
        >
          {confirmed ? (
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round">
              <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
              <path d="M3.5 7l8.5 6 8.5-6" strokeLinecap="round" />
            </svg>
          )}
        </div>

        <div aria-live="polite">
          <h1 className="text-[30px] leading-tight font-bold tracking-tight sm:text-[34px]">
            {confirmed ? (
              <>
                You&rsquo;re <span className="mark">in</span>
              </>
            ) : (
              <>
                Check your <span className="mark">inbox</span>
              </>
            )}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[var(--muted)]">
            {confirmed ? (
              "Email confirmed. Taking you to Career Coach…"
            ) : isSignup ? (
              <>
                We sent a confirmation link to{" "}
                <strong className="font-semibold text-ink">{sent.email}</strong>. Open
                it, then come back here: this page carries on by itself.
              </>
            ) : (
              <>
                If <strong className="font-semibold text-ink">{sent.email}</strong>{" "}
                has an account, we sent it a link to choose a new password. It
                works once and expires in an hour.
              </>
            )}
          </p>
        </div>

        {!confirmed && (
          <>
            {isSignup && (
              <div className="flex items-center gap-3 rounded-2xl border border-ink/15 bg-grey px-4 py-3 text-sm">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="pulse-ring absolute inset-0 rounded-full bg-ink" />
                  <span className="relative h-2.5 w-2.5 rounded-full bg-ink" />
                </span>
                Waiting for you to confirm…
              </div>
            )}

            {resent && (
              <p className="text-sm text-[var(--muted)]">Sent again. Check your spam folder too.</p>
            )}
            {error && (
              <p role="alert" className="rounded-2xl border border-ink bg-grey px-5 py-4 text-sm">
                {error}
              </p>
            )}

            <div className="flex flex-col gap-3 sm:flex-row">
              {inbox && (
                <a
                  href={inbox.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-dark flex-1 px-6 py-3.5 text-center text-[15px]"
                >
                  Open {inbox.name} &#8599;
                </a>
              )}
              <button
                onClick={() => resend(sent.kind, sent.email)}
                disabled={busy || cooldown > 0}
                className="btn btn-white flex-1 px-6 py-3.5 text-[15px] disabled:cursor-not-allowed"
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : busy ? "Sending…" : "Resend email"}
              </button>
            </div>

            <div className="flex flex-col items-start gap-2 border-t border-ink/10 pt-5">
              {isSignup && (
                <button
                  onClick={() => {
                    setSent(null);
                    go("sign-in");
                  }}
                  className="label text-left hover:text-ink"
                >
                  Confirmed on another device? Sign in
                </button>
              )}
              <button
                onClick={() => {
                  setSent(null);
                  go(isSignup ? "sign-up" : "forgot", false);
                }}
                className="label text-left hover:text-ink"
              >
                Use a different email
              </button>
              {!isSignup && (
                <button
                  onClick={() => {
                    setSent(null);
                    go("sign-in");
                  }}
                  className="label text-left hover:text-ink"
                >
                  &larr; Back to sign in
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  // ── Forms ────────────────────────────────────────────────────────────────
  const copy: Record<Mode, { title: React.ReactNode; body: string; submit: string }> = {
    "sign-in": {
      title: (
        <>
          Welcome <span className="mark">back</span>
        </>
      ),
      body: "Sign in to keep practising and pick up your reports.",
      submit: "Sign in",
    },
    "sign-up": {
      title: (
        <>
          Create your <span className="mark">account</span>
        </>
      ),
      body: "Practise interviews and keep every grade and rubric score.",
      submit: "Create account",
    },
    forgot: {
      title: (
        <>
          Reset your <span className="mark">password</span>
        </>
      ),
      body: "Enter your account's email and we'll send you a link to choose a new one.",
      submit: "Send reset link",
    },
    "set-password": {
      title: (
        <>
          Choose a <span className="mark">password</span>
        </>
      ),
      body: currentEmail ? `For ${currentEmail}.` : "Pick something you haven't used elsewhere.",
      submit: "Save password",
    },
  };
  const { title, body, submit } = copy[mode];
  const needsEmail = mode !== "set-password";
  const needsPassword = mode !== "forgot";
  const newPassword = mode === "sign-up" || mode === "set-password";
  const passwordOk = !newPassword || PASSWORD_RULES.every((r) => r.test(password));
  const address = email.trim();

  return (
    <div className="flex flex-col gap-6">
      {(mode === "sign-in" || mode === "sign-up") && (
        <div role="tablist" aria-label="Account" className="grid grid-cols-2 rounded-[14px] border border-ink bg-grey p-1">
          {(["sign-in", "sign-up"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => go(m)}
              className={`rounded-[10px] px-4 py-2.5 text-sm font-medium transition-colors ${
                mode === m ? "bg-ink text-white" : "text-[var(--muted)] hover:text-ink"
              }`}
            >
              {m === "sign-in" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      )}

      <div>
        <h1 className="text-[30px] leading-tight font-bold tracking-tight sm:text-[36px]">{title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--muted)]">{body}</p>
      </div>

      {notice === "no-account" && (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-ink bg-lime px-5 py-4">
          <p className="text-sm leading-relaxed">
            <strong className="font-semibold">We couldn&rsquo;t sign you in.</strong> New
            to Career Coach? Create an account with{" "}
            {address ? <strong className="font-semibold">{address}</strong> : "this email"}.
            Otherwise, check your password.
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => go("sign-up")} className="btn btn-dark px-4 py-2 text-sm">
              Create an account
            </button>
            <button onClick={() => go("forgot")} className="btn btn-white px-4 py-2 text-sm">
              Reset password
            </button>
          </div>
        </div>
      )}
      {notice === "unconfirmed" && (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-ink bg-lime px-5 py-4">
          <p className="text-sm leading-relaxed">
            <strong className="font-semibold">Confirm your email first.</strong> Open the
            link we sent to {address || "your inbox"} when you signed up.
          </p>
          <button
            onClick={() => resend("signup", address)}
            disabled={busy || !address}
            className="btn btn-dark self-start px-4 py-2 text-sm"
          >
            Send the link again
          </button>
        </div>
      )}
      {notice === "exists" && (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-ink bg-lime px-5 py-4">
          <p className="text-sm leading-relaxed">
            <strong className="font-semibold">You already have an account.</strong>{" "}
            {address || "This email"} is registered. Sign in instead.
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => go("sign-in")} className="btn btn-dark px-4 py-2 text-sm">
              Sign in
            </button>
            <button onClick={() => go("forgot")} className="btn btn-white px-4 py-2 text-sm">
              Reset password
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-2xl border border-ink bg-grey px-5 py-4 text-sm">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {needsEmail && (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              autoFocus
              className={inputClass}
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}

        {needsPassword && (
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between">
              <label htmlFor="password" className="text-sm font-medium">
                {newPassword ? (mode === "sign-up" ? "Password" : "New password") : "Password"}
              </label>
              {mode === "sign-in" && (
                <button type="button" onClick={() => go("forgot")} className="text-sm text-[var(--muted)] underline-offset-4 hover:text-ink hover:underline">
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete={newPassword ? "new-password" : "current-password"}
                autoFocus={mode === "set-password"}
                className={`${inputClass} pr-20`}
                placeholder={newPassword ? "Create a password" : "Your password"}
                value={password}
                onChange={(e) => setPasswordValue(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-pressed={showPassword}
                className="label absolute top-1/2 right-3 -translate-y-1/2 rounded-md px-2 py-1 hover:text-ink"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            {newPassword && (
              <ul className="flex flex-wrap gap-2 pt-1" aria-label="Password requirements">
                {PASSWORD_RULES.map((r) => {
                  const ok = r.test(password);
                  return (
                    <li
                      key={r.label}
                      className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
                        ok ? "border-ink bg-lime text-ink" : "border-ink/20 text-[var(--muted)]"
                      }`}
                    >
                      <span aria-hidden="true">{ok ? "✓" : "○"}</span>
                      {r.label}
                      <span className="sr-only">{ok ? " (done)" : " (needed)"}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || (needsEmail && !address) || (needsPassword && !password) || !passwordOk}
          className="btn btn-dark mt-2 flex items-center justify-center gap-2 px-6 py-4 text-[15px] disabled:cursor-not-allowed"
        >
          {busy ? "One moment…" : submit}
          {!busy && <span aria-hidden="true">&rarr;</span>}
        </button>
      </form>

      {mode === "sign-in" && (
        <p className="text-center text-sm text-[var(--muted)]">
          New to Career Coach?{" "}
          <button onClick={() => go("sign-up")} className="font-medium text-ink underline underline-offset-4">
            Create an account
          </button>
        </p>
      )}
      {mode === "sign-up" && (
        <p className="text-center text-sm text-[var(--muted)]">
          Already have an account?{" "}
          <button onClick={() => go("sign-in")} className="font-medium text-ink underline underline-offset-4">
            Sign in
          </button>
        </p>
      )}
      {mode === "forgot" && (
        <button onClick={() => go("sign-in")} className="label self-start hover:text-ink">
          &larr; Back to sign in
        </button>
      )}
      {state === "member" && mode === "set-password" && (
        <button onClick={() => go("sign-in")} className="label self-start hover:text-ink">
          Cancel
        </button>
      )}
    </div>
  );
}
