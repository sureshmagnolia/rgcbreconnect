/** Only same-site paths: blocks open redirects like //evil.com, /\evil.com, https://evil.com. */
export function safeNext(next: string | null | undefined, fallback = "/join"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  try {
    const u = new URL(next, "https://placeholder.invalid");
    return u.origin === "https://placeholder.invalid" ? u.pathname + u.search : fallback;
  } catch {
    return fallback;
  }
}

/** Content-Security-Policy with a per-request nonce (Next.js applies it to its own scripts). */
export function buildCsp(nonce: string): string {
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const wss = supabase.replace(/^https:/, "wss:");
  const dev = process.env.NODE_ENV === "development";
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `font-src 'self'`,
    `connect-src 'self' ${supabase} ${wss}`.trim(),
    `frame-src 'none'`,
    `frame-ancestors 'none'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `manifest-src 'self'`,
    `worker-src 'self'`,
    dev ? "" : `upgrade-insecure-requests`,
  ].filter(Boolean).join("; ");
}
