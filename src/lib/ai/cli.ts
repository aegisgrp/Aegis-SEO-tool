// Chạy công cụ dòng lệnh chính thức của hãng (Claude Code, Codex) như một tiến trình con.
// Đăng nhập gói đăng ký do chính công cụ đó giữ; app không tự gọi API bằng tài khoản gói đăng ký.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { env } from "../env";

export type Cli = "claude" | "codex";

/** Lệnh và tham số đứng đầu để gọi công cụ. Trên Windows gọi thẳng file thật vì bản cài qua npm chỉ là file .cmd. */
function command(cli: Cli): { cmd: string; pre: string[] } {
  const override = cli === "claude" ? process.env.CLAUDE_CLI : process.env.CODEX_CLI;
  if (override) return { cmd: override, pre: [] };
  if (process.platform === "win32" && process.env.APPDATA) {
    const mods = path.join(process.env.APPDATA, "npm", "node_modules");
    if (cli === "claude") {
      const exe = path.join(mods, "@anthropic-ai", "claude-code", "bin", "claude.exe");
      if (existsSync(exe)) return { cmd: exe, pre: [] };
    } else {
      const js = path.join(mods, "@openai", "codex", "bin", "codex.js");
      if (existsSync(js)) return { cmd: process.execPath, pre: [js] };
    }
  }
  return { cmd: cli, pre: [] };
}

/** Thư mục giữ đăng nhập của công cụ trên máy chủ (AI_HOME). Trống = dùng đăng nhập sẵn có của máy. */
export function cliHome(cli: Cli): string | null {
  if (!env.aiHome) return null;
  const dir = path.join(env.aiHome, cli);
  mkdirSync(dir, { recursive: true });
  return dir;
}

// Tiến trình con chỉ nhận các biến môi trường cần để chạy, không nhận khóa nào của app.
const PASS = ["PATH", "Path", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "SystemRoot", "SYSTEMROOT", "windir", "COMSPEC", "PATHEXT", "HOMEDRIVE", "HOMEPATH", "USERNAME", "USER", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "TZ", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"];

export function cliEnv(cli: Cli, extra: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of PASS) if (process.env[k]) out[k] = process.env[k] as string;
  const home = cliHome(cli);
  if (home) out[cli === "claude" ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME"] = home;
  return { ...out, ...extra };
}

export type CliResult = { code: number | null; stdout: string; stderr: string };

export function runCli(
  cli: Cli,
  args: string[],
  opts: { input?: string; env?: Record<string, string>; cwd?: string; timeoutMs?: number; signal?: AbortSignal; onStdout?: (chunk: string) => void } = {},
): Promise<CliResult> {
  const { cmd, pre } = command(cli);
  return new Promise((resolve, reject) => {
    const child = spawn(/*turbopackIgnore: true*/ cmd, [...pre, ...args], { env: (opts.env ?? cliEnv(cli)) as NodeJS.ProcessEnv, cwd: opts.cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => {
      child.kill();
      finish(() => reject(new Error("Đã dừng.")));
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(() => reject(new Error(`${cli === "claude" ? "Claude Code" : "Codex"} không trả lời sau ${Math.round((opts.timeoutMs ?? 0) / 60000)} phút.`)));
    }, opts.timeoutMs ?? 600_000);
    opts.signal?.addEventListener("abort", onAbort);
    child.stdout.setEncoding("utf8").on("data", (c: string) => {
      stdout += c;
      opts.onStdout?.(c);
    });
    child.stderr.setEncoding("utf8").on("data", (c: string) => {
      if (stderr.length < 20_000) stderr += c;
    });
    child.on("error", (e: NodeJS.ErrnoException) =>
      finish(() => reject(new Error(e.code === "ENOENT" ? `Máy chủ chưa cài ${cli === "claude" ? "Claude Code" : "Codex"}.` : e.message))),
    );
    child.on("close", (code) => finish(() => resolve({ code, stdout, stderr })));
    child.stdin.on("error", () => {});
    child.stdin.end(opts.input ?? "");
  });
}

/** Thư mục trống tạm để công cụ chạy trong đó: không có file dự án, không có cấu hình nào để nó đọc. */
export async function withEmptyDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sw-ai-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Khóa bằng thư mục, dùng chung giữa web và worker (cùng một ổ đĩa).
 * OpenAI yêu cầu một bản đăng nhập Codex chỉ phục vụ một luồng việc chạy lần lượt, nên mọi lệnh Codex đều xếp hàng qua khóa này.
 */
export async function withDirLock<T>(dir: string, fn: () => Promise<T>, staleMs = 20 * 60_000): Promise<T> {
  const lock = path.join(dir, ".sw-lock");
  const deadline = Date.now() + staleMs + 60_000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
      try {
        if (Date.now() - statSync(lock).mtimeMs > staleMs) rmSync(lock, { recursive: true, force: true });
      } catch {
        /* khóa vừa được gỡ */
      }
      if (Date.now() > deadline) throw new Error("Codex đang bận quá lâu. Thử lại sau.");
      await sleep(400);
    }
  }
  try {
    return await fn();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/** Dòng lỗi ngắn gọn từ kết quả chạy công cụ, bỏ mã màu. */
export function cliError(r: CliResult, fallback: string): string {
  const text = (r.stderr || r.stdout || "").replace(/\x1b\[[0-9;]*m/g, "").trim();
  const line = text.split(/\r?\n/).filter((l) => l.trim() && !/^WARNING: proceeding/.test(l)).slice(-3).join(" ").slice(0, 400);
  return line || fallback;
}
