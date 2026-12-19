import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/security";

const PROTECTED = ["/directory", "/members", "/opportunities", "/profile", "/admin", "/applications", "/join", "/pending", "/home", "/posts", "/notifications", "/community", "/labs", "/units"];

export async function updateSession(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);

  // Rebuilt whenever Supabase refreshes cookies, so the forwarded request carries both
  // the fresh session and the CSP nonce (which Next.js reads to tag its own scripts).
  const next = () => {
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", csp);
    return NextResponse.next({ request: { headers } });
  };

  let response = next();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = next();
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims() refreshes an expiring session and verifies the token (locally with asymmetric
  // signing keys, otherwise via Supabase Auth). getSession() alone would trust the cookie.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ?? null;
  const path = request.nextUrl.pathname;
  if (!user && PROTECTED.some((p) => path === p || path.startsWith(p + "/"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", path);
    // Keep the Android app's marker so the login page knows it's inside the app.
    if (request.nextUrl.searchParams.get("app") === "android") url.searchParams.set("app", "android");
    response = NextResponse.redirect(url);
  }
  response.headers.set("content-security-policy", csp);
  return response;
}
