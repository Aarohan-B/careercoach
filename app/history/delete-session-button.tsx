"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteSessionAction } from "@/app/actions/interview";

/**
 * Two-step delete (no browser confirm dialog): the first click arms it, the
 * second deletes. Turns and scores go with the session via ON DELETE CASCADE.
 */
export function DeleteSessionButton({
  sessionId,
  redirectTo,
}: {
  sessionId: string;
  /** Where to go afterwards; omit to stay and refresh the list. */
  redirectTo?: string;
}) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function handleClick() {
    if (!armed) {
      setArmed(true);
      return;
    }
    setError("");
    startTransition(async () => {
      const result = await deleteSessionAction(sessionId);
      if (!result.ok) {
        setError("Couldn't delete it. Try again.");
        setArmed(false);
        return;
      }
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    });
  }

  return (
    <span className="flex items-center gap-2">
      {error && <span className="text-xs text-[var(--muted)]">{error}</span>}
      {armed && !pending && (
        <button
          onClick={() => setArmed(false)}
          className="label hover:text-ink"
        >
          Cancel
        </button>
      )}
      <button
        onClick={handleClick}
        disabled={pending}
        onBlur={() => !pending && setArmed(false)}
        className={`rounded-full border border-ink px-3 py-1 text-[11px] font-bold tracking-wider uppercase transition-colors disabled:opacity-40 ${
          armed ? "bg-ink text-white" : "bg-white hover:bg-grey"
        }`}
      >
        {pending ? "Deleting…" : armed ? "Confirm delete" : "Delete"}
      </button>
    </span>
  );
}
