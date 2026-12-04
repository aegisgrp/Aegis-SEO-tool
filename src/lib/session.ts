import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE, type Session } from "./auth";

/** Người đang đăng nhập (null khi chạy dev không bật đăng nhập). */
export async function currentUser(): Promise<Session | null> {
  return readSession((await cookies()).get(SESSION_COOKIE)?.value);
}
