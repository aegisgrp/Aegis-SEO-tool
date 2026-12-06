// Ai đang yêu cầu việc AI này: người bấm trong app, hay lịch tự động.
// Gói đăng ký là của một người, nên chỉ việc do chính người đó bấm (hoặc lịch tự động họ đã bật) mới được chạy bằng gói đó.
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
