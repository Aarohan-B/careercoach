/**
 * The Career Coach mark: two nested arcs that read as the CC monogram and as
 * voice carrying outward. Drawn on a 48px grid so the 12px tile radius lines up
 * with the card system in globals.css.
 *
 * Colors come from the tile it sits on, so the same component works on ink,
 * lime, white and grey grounds.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={4.4}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M36.25 13.75 A14.5 14.5 0 1 0 36.25 34.25" />
      <path d="M30.9 17.7 A8 8 0 1 0 30.9 30.3" />
    </svg>
  );
}

/**
 * The mark in its default ink tile, sized to the sidebar header. The mark fills
 * the tile edge to edge — its padding is already built into the 48px grid, so
 * insetting it here would pad it twice.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <div
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-lime ${className ?? ""}`}
    >
      <LogoMark className="h-full w-full" />
    </div>
  );
}
