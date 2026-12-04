import { NextResponse, type NextRequest } from "next/server";
import { authConfig, safeEqual, safeNext, sha256, SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";

/** Đăng nhập bằng mật khẩu chung (dùng khi chưa cấu hình Google). */
export async function POST(req: NextRequest) {
  const fd = await req.formData();
  const name = String(fd.get("name") ?? "").trim().slice(0, 80);
  const password = String(fd.get("password") ?? "");
  const next = safeNext(String(fd.get("next") ?? "/"));
  if (!authConfig.password) return NextResponse.redirect(new URL("/login?err=password_off", authConfig.appUrl), 303);
  const ok = safeEqual(await sha256(password), await sha256(authConfig.password));
  if (!ok || !name) {
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.redirect(new URL(`/login?err=${name ? "password" : "name"}&next=${encodeURIComponent(next)}`, authConfig.appUrl), 303);
  }
  const res = NextResponse.redirect(new URL(next, authConfig.appUrl), 303);
  res.cookies.set(SESSION_COOKIE, await signSession(`${name.toLowerCase().replace(/\s+/g, ".")}@password`, name), sessionCookieOptions());
  return res;
}
