/**
 * A post-sign-in destination that can only point inside this app: a single
 * leading slash, no scheme, no protocol-relative `//host`, no backslash tricks.
 */
export function safeNextPath(raw: string | null | undefined, fallback = "/") {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return fallback;
  }
  return raw;
}
