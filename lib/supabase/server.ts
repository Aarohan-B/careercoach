import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "./database.types";
import { supabaseEnv } from "./env";

/**
 * Cookie-bound server client for Server Components, Server Functions and Route
 * Handlers. It acts as the signed-in user, so every query runs under RLS.
 * Create one per request; never share it across requests.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const { url, key } = supabaseEnv();

  return createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component, which cannot write cookies. Safe
          // to ignore: proxy.ts refreshes the session on every request. The
          // no-store cache headers @supabase/ssr passes as a second argument
          // are applied there too; Route Handler and Server Function responses
          // here are dynamic and never cached.
        }
      },
    },
  });
}

export type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

export type AuthedUser = {
  supabase: ServerSupabase;
  userId: string;
};

/**
 * The verified caller, or null. `getClaims()` checks the JWT signature (locally
 * against the project's JWKS with asymmetric keys, otherwise via the Auth
 * server), so unlike `getSession()` it cannot be fooled by a forged cookie.
 *
 * Only real accounts count: the app requires sign-in, so a leftover anonymous
 * (guest) session from before is treated as signed out.
 */
export async function getAuthedUser(): Promise<AuthedUser | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (error || !sub || data.claims.is_anonymous === true) return null;
  return { supabase, userId: sub };
}
