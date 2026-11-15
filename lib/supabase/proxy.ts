import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./database.types";
import { hasSupabaseEnv, supabaseEnv } from "./env";

/**
 * Refreshes the Supabase session on every matched request, following the
 * official @supabase/ssr pattern: the refreshed token is written to the request
 * (so Server Components see it) and to the response (so the browser keeps it).
 *
 * This only keeps sessions alive. It makes no authorization decisions — every
 * page, route and Server Function checks `getClaims()` itself, and RLS backs
 * that up. Nothing redirects here: guests get an anonymous session client-side.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  if (!hasSupabaseEnv) return supabaseResponse;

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
  await supabase.auth.getClaims();

  return supabaseResponse;
}
