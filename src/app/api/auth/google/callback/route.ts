import { NextResponse, type NextRequest } from "next/server";
import { authConfig, OAUTH_COOKIE, safeNext, SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";
import { accessFor, recordLogin } from "@/lib/users";

const fail = (code: string) => {
  const res = NextResponse.redirect(new URL(`/login?err=${code}`, authConfig.appUrl));
  res.cookies.delete(OAUTH_COOKIE);
  return res;
};

/** Google trả về: đổi code lấy id_token, kiểm tra email được phép, tạo phiên. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const [savedState, savedNext] = (req.cookies.get(OAUTH_COOKIE)?.value ?? "").split("|");
  if (!code || !state || state !== savedState) return fail("state");

  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: authConfig.googleClientId,
      client_secret: authConfig.googleClientSecret,
      redirect_uri: `${authConfig.appUrl}/api/auth/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.id_token) return fail("token");
  // id_token nhận trực tiếp từ Google qua HTTPS nên chỉ cần kiểm các trường
  const claims = JSON.parse(Buffer.from(String(j.id_token).split(".")[1], "base64url").toString("utf8"));
  const okIssuer = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
  if (!okIssuer || claims.aud !== authConfig.googleClientId || !claims.email_verified || !claims.email) return fail("token");
  const access = await accessFor(claims.email);
  if (!access.allowed) return fail(`denied&email=${encodeURIComponent(claims.email)}`);
  await recordLogin(claims.email, claims.name ?? claims.email);

  const res = NextResponse.redirect(new URL(safeNext(savedNext), authConfig.appUrl));
  res.cookies.set(SESSION_COOKIE, await signSession(String(claims.email).toLowerCase(), claims.name ?? claims.email), sessionCookieOptions());
  res.cookies.delete(OAUTH_COOKIE);
  return res;
}
