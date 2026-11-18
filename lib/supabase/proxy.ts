import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./database.types";
import { hasSupabaseEnv, supabaseEnv } from "./env";

/**
 * Refreshes the Supabase session on every matched request, following the
 * official @supabase/ssr pattern: the refreshed token is written to the request
 * (so Server Components see it) and to the response (so the browser keeps it).
 *
 * It also sends anyone without a signed-in (non-anonymous) account to /login.
 * That redirect is a convenience, not the security boundary: every page, route
 * and Server Function still checks `getClaims()` itself, and RLS backs that up.
 */

/** Reachable without an account: the sign-in page and the email-link handler. */
function isPublic(pathname: string) {
  return pathname === "/login" || pathname.startsWith("/auth/");
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  if (!hasSupabaseEnv) {
    // Fail closed: without Supabase nobody can sign in, so nothing is served.
    return new NextResponse(
      "Sign-in is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
      { status: 503 }
    );
  }

  const { url, key } = supabaseEnv();
  const supabase = createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
        // Responses that set auth cookies must never be cached by a CDN.
        Object.entries(headers).forEach(([name, value]) =>
          supabaseResponse.headers.set(name, value)
        );
      },
    },
  });

  // Nothing may run between creating the client and getClaims(): this call is
  // what refreshes an expiring token.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub) && data?.claims?.is_anonymous !== true;

  const { pathname, search } = request.nextUrl;
  // API routes answer 401 themselves (a redirect would break fetch callers).
  if (signedIn || isPublic(pathname) || pathname.startsWith("/api/")) {
    return supabaseResponse;
  }

  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  if (pathname !== "/") login.searchParams.set("next", `${pathname}${search}`);
  const redirect = NextResponse.redirect(login);
  // Keep any refreshed or cleared auth cookies, and the no-store headers.
  supabaseResponse.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  supabaseResponse.headers.forEach((value, name) => {
    if (/^(cache-control|expires|pragma)$/i.test(name)) redirect.headers.set(name, value);
  });
  return redirect;
}
