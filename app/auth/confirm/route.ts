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
 *  - `?code=`        PKCE code exchange: what the default email templates
 *                    produce (sign-up confirmation, a guest confirming their
 *                    email, password reset). Same browser only.
 *  - `?token_hash=`  The same emails with the token-hash templates in
 *                    supabase/templates (need custom SMTP); any browser.
 *  - `?error=`       Auth errors, e.g. an expired or already-used link.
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
