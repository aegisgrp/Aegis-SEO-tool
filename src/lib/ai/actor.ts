// Ai đang yêu cầu việc AI này: người bấm trong app, hay lịch tự động.
// Dùng khi trang Mô hình AI bật "chỉ chủ tài khoản": lúc đó chỉ việc do chủ tài khoản bấm (hoặc lịch tự động) mới chạy bằng gói đăng ký.
import { AsyncLocalStorage } from "node:async_hooks";

export type Actor = { email: string | null };

/** Worker đặt người yêu cầu của job đang chạy vào đây. */
export const actorStore = new AsyncLocalStorage<Actor>();

/** Người đang yêu cầu. email null = lịch tự động của hệ thống. */
export async function currentActor(): Promise<Actor> {
  const fromJob = actorStore.getStore();
  if (fromJob) return fromJob;
  try {
    const { me } = await import("../users");
    const u = await me();
    if (u) return { email: u.email.toLowerCase() };
  } catch {
    /* ngoài phạm vi một request (worker, script) */
  }
  return { email: null };
}
