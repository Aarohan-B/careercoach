"use client";

import { LogoMark } from "@/components/logo";

/**
 * The screen the app opens on: the mark, the name, and one way forward.
 *
 * Everything is stacked in a single centred column so the eye lands on the
 * logo first and the button last. The children stagger in on their own delays
 * rather than one shared `.rise`, which keeps that top-to-bottom reading order
 * even though the whole column paints at once.
 */
export function Splash({ onContinue }: { onContinue: () => void }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white p-6">
      <div className="flex w-full max-w-lg flex-col items-center text-center">
        <div
          className="rise flex h-24 w-24 items-center justify-center rounded-[26px] border border-ink bg-ink text-lime shadow-[0_5px_0_0_var(--foreground)] sm:h-28 sm:w-28"
          style={{ animationDelay: "60ms" }}
        >
          <LogoMark className="h-full w-full" />
        </div>

        <h1
          className="rise mt-9 text-[44px] leading-[1.02] font-bold tracking-tight sm:text-[64px]"
          style={{ animationDelay: "160ms" }}
        >
          Career Coach
        </h1>

        <p
          className="rise mt-4 text-[19px] font-medium tracking-tight sm:text-[22px]"
          style={{ animationDelay: "240ms" }}
        >
          <span className="mark">Interview Simulator</span>
        </p>

        <p
          className="rise mt-6 max-w-sm text-[15px] leading-relaxed text-[var(--muted)]"
          style={{ animationDelay: "320ms" }}
        >
          Practice with an AI hiring manager, then get scored on what you say
          and how you say it.
        </p>

        <button
          onClick={onContinue}
          autoFocus
          className="btn btn-dark rise mt-10 px-10 py-4 text-[15px]"
          style={{ animationDelay: "400ms" }}
        >
          Continue
        </button>
      </div>
    </div>
  );
}
