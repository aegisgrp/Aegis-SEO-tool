import { NextResponse, type NextRequest } from "next/server";
import { authConfig, OAUTH_COOKIE, safeNext, sessionCookieOptions } from "@/lib/auth";

/** Bắt đầu đăng nhập Google. */
export async function GET(req: NextRequest) {
  if (!authConfig.google) return NextResponse.redirect(new URL("/login?err=google_off", authConfig.appUrl));
  const state = crypto.randomUUID();
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: authConfig.googleClientId,
    redirect_uri: `${authConfig.appUrl}/api/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_COOKIE, `${state}|${next}`, sessionCookieOptions(600));
  return res;
}
