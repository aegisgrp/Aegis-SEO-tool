import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, authConfig, readSession } from "@/lib/auth";
import { accessCached } from "@/lib/users";

// Đường dẫn mở không cần đăng nhập: trang đăng nhập, luồng OAuth, link báo cáo gửi khách,
// trang khách duyệt đề xuất (/duyet, ghi qua /api/public/duyet), cổng công khai cho website (tự kiểm khóa riêng, xem src/lib/public-check/handler.ts)
const PUBLIC = [/^\/login$/, /^\/api\/auth\//, /^\/r\//, /^\/duyet\//, /^\/api\/public\//];

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (!authConfig.enabled) {
    // Chạy trên máy (dev) thì cho qua; bản production thiếu AUTH_SECRET thì khóa để không lộ dữ liệu
    if (process.env.NODE_ENV === "production") {
      return new NextResponse("App đang khóa: thiếu AUTH_SECRET (ít nhất 16 ký tự).", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    return NextResponse.next();
  }

  if (PUBLIC.some((r) => r.test(pathname))) {
    // Không cho gọi server action từ trang công khai
    if (req.headers.has("next-action")) return new NextResponse("Forbidden", { status: 403 });
    return NextResponse.next();
  }

  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) {
    // Người đã bị chặn hoặc xóa khỏi danh sách thì mất phiên ngay
    if ((await accessCached(session.email)).allowed) return NextResponse.next();
    const out = NextResponse.redirect(new URL("/login?err=denied", authConfig.appUrl));
    out.cookies.delete(SESSION_COOKIE);
    return out;
  }

  if (req.method !== "GET" || pathname.startsWith("/api/")) return new NextResponse("Cần đăng nhập", { status: 401 });
  const url = new URL("/login", authConfig.appUrl);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
