// Đăng nhập gói ChatGPT trên máy chủ bằng lệnh chính thức `codex login --device-auth`.
// Việc đăng nhập diễn ra trên trang của OpenAI; app chỉ hiện đường link và mã một lần mà Codex in ra.
import { clearCliCache } from "./config";
import { runCli } from "./cli";
import { codexBaseConfig } from "./sub";

export type CodexLogin = { status: "idle" | "waiting" | "done" | "failed"; url?: string; code?: string; error?: string; startedAt?: number };

// Trang và server action có thể nạp module này hai lần, nên giữ trạng thái ở globalThis.
const g = globalThis as unknown as { __swCodexLogin?: { state: CodexLogin; abort: AbortController | null } };
const box = (g.__swCodexLogin ??= { state: { status: "idle" }, abort: null });

const clean = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

export function codexLoginState(): CodexLogin {
  // Mã hết hạn sau 15 phút
  if (box.state.status === "waiting" && Date.now() - (box.state.startedAt ?? 0) > 16 * 60_000) box.state = { status: "failed", error: "Mã đăng nhập đã hết hạn. Bấm đăng nhập lại." };
  return box.state;
}

export async function startCodexLogin(): Promise<CodexLogin> {
  if (box.state.status === "waiting") return box.state;
  box.abort?.abort();
  const abort = new AbortController();
  box.abort = abort;
  box.state = { status: "waiting", startedAt: Date.now() };
  let out = "";
  const done = runCli("codex", ["login", ...codexBaseConfig(), "--device-auth"], {
    signal: abort.signal,
    timeoutMs: 16 * 60_000,
    onStdout: (c) => {
      out += clean(c);
      const url = /https:\/\/auth\.openai\.com\/\S+/.exec(out)?.[0];
      const code = /\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b/.exec(out)?.[0];
      if (url && code && box.abort === abort) box.state = { ...box.state, url, code };
    },
  });
  done
    .then((r) => {
      if (box.abort !== abort) return;
      clearCliCache();
      box.state = r.code === 0 ? { status: "done" } : { status: "failed", error: clean(r.stderr || out).trim().split(/\r?\n/).filter(Boolean).slice(-2).join(" ").slice(0, 300) || "Đăng nhập không thành công." };
    })
    .catch((e) => {
      if (box.abort === abort) box.state = { status: "failed", error: String(e?.message ?? e).slice(0, 300) };
    });
  // Chờ Codex in ra link và mã (thường dưới 5 giây)
  for (let i = 0; i < 40 && box.state.status === "waiting" && !box.state.code; i++) await new Promise((r) => setTimeout(r, 500));
  return box.state;
}

export function cancelCodexLogin() {
  box.abort?.abort();
  box.abort = null;
  box.state = { status: "idle" };
}

export async function codexLogout(): Promise<void> {
  cancelCodexLogin();
  await runCli("codex", ["logout", ...codexBaseConfig()], { timeoutMs: 30_000 }).catch(() => {});
  clearCliCache();
}
