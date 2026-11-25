"use client";

import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/logo";
import { openAuthChannel, type AuthMessage } from "@/lib/auth-channel";

const SECONDS = 4;

/**
 * Tells a waiting "check your inbox" tab that the email is confirmed, then
 * counts down. If that tab answered, this one closes (the user carries on
 * where they started); otherwise, or if the browser won't let it close, it
 * continues into the app itself.
 */
export function ConfirmedView({ next }: { next: string }) {
  const [left, setLeft] = useState(SECONDS);
  const [handedOff, setHandedOff] = useState(false);
  const handedOffRef = useRef(false);
  const finished = useRef(false);

  function finish() {
    if (finished.current) return;
    finished.current = true;
    if (handedOffRef.current) {
      window.close();
      // Browsers only let a tab close itself in some cases; carry on if not.
      setTimeout(() => window.location.replace(next), 400);
    } else {
      window.location.replace(next);
    }
  }

  useEffect(() => {
    const channel = openAuthChannel();
    if (channel) {
      channel.onmessage = (e: MessageEvent<AuthMessage>) => {
        if (e.data?.type === "ack") {
          handedOffRef.current = true;
          setHandedOff(true);
        }
      };
      channel.postMessage({ type: "confirmed" } satisfies AuthMessage);
    }
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => {
      clearInterval(tick);
      channel?.close();
    };
  }, []);

  useEffect(() => {
    if (left === 0) finish();
    // finish reads refs only; it is stable for this purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  return (
    <main className="rise card flex w-full max-w-md flex-col items-center gap-6 p-8 text-center sm:p-10">
      <Logo />
      <div
        aria-hidden="true"
        className="flex h-20 w-20 items-center justify-center rounded-full border border-ink bg-lime shadow-[0_4px_0_0_var(--foreground)]"
      >
        <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </div>

      <div>
        <h1 className="text-[30px] leading-tight font-bold tracking-tight">
          Email <span className="mark">confirmed</span>
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--muted)]" aria-live="polite">
          {handedOff
            ? `You're signed in on your other tab. This tab will close in ${left}s.`
            : `Your account is ready. Taking you to Career Coach in ${left}s.`}
        </p>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full border border-ink bg-grey">
        <div
          className="h-full bg-ink transition-[width] duration-1000 ease-linear"
          style={{ width: `${(left / SECONDS) * 100}%` }}
        />
      </div>

      <button onClick={finish} className="btn btn-dark w-full px-6 py-3.5 text-[15px]">
        {handedOff ? "Close this tab" : "Continue now"}
      </button>
    </main>
  );
}
