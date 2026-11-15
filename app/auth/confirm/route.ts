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
 *  - `?code=`        PKCE code exchange: Google sign-in, Google linking for a
 *                    guest, and magic links sent with the default template.
 *  - `?token_hash=`  Magic link / email change with the token-hash template
 *                    (supabase/templates), which works in any browser.
 *  - `?error=`       Provider or Auth errors, e.g. a Google account that is
 *                    already linked to another user.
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

  let failure = "That sign-in link is missing its code.";
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect(next);
    failure = error.message;
  } else if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) redirect(next);
    failure = error.message;
  }

  redirect(`/login?error=${encodeURIComponent(failure)}`);
}
