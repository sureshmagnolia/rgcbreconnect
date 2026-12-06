import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/security";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNext(request.cookies.get("rc_next")?.value ? decodeURIComponent(request.cookies.get("rc_next")!.value) : null);

  const fail = (reason: string) => {
    const res = NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(reason.slice(0, 200))}`, url.origin));
    res.cookies.delete("rc_next");
    return res;
  };

  // Google or Supabase sent us back an error (e.g. access_denied, redirect mismatch).
  const providerError = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (providerError) {
    console.error("[auth callback] provider error:", providerError);
    return fail(providerError);
  }
  if (!code) return fail("No sign-in code received. Please try again.");

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("[auth callback] exchange failed:", error.message);
    return fail(/code verifier|both auth code and code verifier/i.test(error.message)
      ? "Sign-in started in a different browser or tab. Please try again from this page."
      : error.message);
  }
  const res = NextResponse.redirect(new URL(next, url.origin));
  res.cookies.delete("rc_next");
  return res;
}
