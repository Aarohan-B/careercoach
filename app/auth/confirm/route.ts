import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

const OTP_TYPES: EmailOtpType[] = [
  "email",
  "magiclink",
  "signup",
  "invite",
  "recovery",
  "email_change",
];

/**
 * Where every auth link and redirect lands:
 *  - `?token_hash=`  The token-hash templates in supabase/templates; any browser.
 *  - `?code=`        PKCE code exchange (Supabase's default templates); same
 *                    browser only.
 *  - `?error=`       Auth errors, e.g. an expired or already-used link.
 *
 * A confirmed email goes to /auth/confirmed, which hands off to the tab that
 * is waiting on "check your inbox" and closes itself. A password reset goes
 * straight to `next` (the choose-a-password form), since it needs typing here.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get("next"));

  const providerError = params.get("error_description") ?? params.get("error");
  if (providerError) {
    redirect(`/login?error=${encodeURIComponent(providerError)}`);
  }

  const supabase = await createClient();
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;

  const landing =
    type === "recovery" || next.startsWith("/login?set=password")
      ? next
      : `/auth/confirmed?next=${encodeURIComponent(next)}`;

  let failure = "That link is missing its code. Try the newest email we sent.";
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect(landing);
    failure = error.message;
  } else if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) redirect(landing);
    failure = error.message;
  }

  if (/expired|invalid/i.test(failure)) {
    failure = "That link has expired or was already used. Sign in, or request a new one.";
  }
  redirect(`/login?error=${encodeURIComponent(failure)}`);
}
