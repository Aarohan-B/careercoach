"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { resetSessionCache } from "@/lib/supabase/guest";

const pillBase =
  "rounded-full border border-ink px-3 py-1 text-[11px] font-bold tracking-wider uppercase transition-colors";
const pill = `${pillBase} bg-white hover:bg-lime`;
const pillLime = `${pillBase} bg-lime hover:bg-white`;

/**
 * The small sign-in / account row. Display only: it reads the session from the
 * browser client, and nothing is authorized on it — the server verifies the
 * token on every request.
 */
export function AccountBar({ showHistory = true }: { showHistory?: boolean }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    const supabase = createClient();
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function signOut() {
    await createClient().auth.signOut();
    resetSessionCache();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload deliberately drops all of the signed-out user's client state
    window.location.href = "/";
  }

  // Nothing until the session is known, so the row never flickers.
  if (user === undefined) return <div className="h-[26px]" aria-hidden />;

  const isGuest = !user || user.is_anonymous;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {showHistory && user && (
        <Link href="/history" className={pill}>
          History
        </Link>
      )}
      {isGuest ? (
        <>
          {user && (
            <span className="label" title="Your history is kept on this browser until you save it to an account.">
              Guest
            </span>
          )}
          <Link href="/login" className={pillLime}>
            {user ? "Save history" : "Sign in"}
          </Link>
        </>
      ) : (
        <>
          <span
            className="label max-w-[160px] truncate normal-case tracking-normal"
            title={user.email ?? undefined}
          >
            {user.email ?? "Signed in"}
          </span>
          <button onClick={signOut} className={pill}>
            Sign out
          </button>
        </>
      )}
    </div>
  );
}
