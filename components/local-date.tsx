"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * A timestamp in the viewer's own time zone. The server renders UTC (it cannot
 * know the zone), and the client swaps in local time right after hydrating —
 * the same no-mismatch pattern the page uses for its ?dev flag.
 */
export function LocalDate({
  iso,
  withTime = false,
}: {
  iso: string;
  withTime?: boolean;
}) {
  const options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  };
  const text = useSyncExternalStore(
    never,
    () => new Date(iso).toLocaleString(undefined, options),
    () => new Date(iso).toLocaleString("en-US", { ...options, timeZone: "UTC" })
  );
  return <time dateTime={iso}>{text}</time>;
}
