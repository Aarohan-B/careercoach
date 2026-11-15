"use client";

/** Shown if loading a saved session throws; the data itself is untouched. */
export default function HistoryError({ retry }: { retry: () => void }) {
  return (
    <div className="rise my-auto flex max-w-xl flex-col gap-6">
      <h1 className="text-[34px] leading-[1.05] font-bold tracking-tight">
        Couldn&rsquo;t open <span className="mark">that</span>
      </h1>
      <p className="text-[15px] leading-relaxed text-[var(--muted)]">
        Something went wrong loading your history. Your interviews are still saved.
      </p>
      <button onClick={() => retry()} className="btn btn-dark self-start px-7 py-4 text-[15px]">
        Try again
      </button>
    </div>
  );
}
