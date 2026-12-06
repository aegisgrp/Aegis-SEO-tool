// Gọi AI bằng gói đăng ký của chủ tài khoản, qua công cụ chính thức của hãng (Claude Code, Codex) ở chế độ không tương tác.
// Mọi công cụ của chúng (chạy lệnh, đọc file, tìm web) đều tắt: chỉ nhận chữ vào và trả dữ liệu ra.
import { readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { env } from "../env";
import { cliEnv, cliError, cliHome, runCli, withDirLock, withEmptyDir } from "./cli";
import { jsonSchemaOf, parseJsonText, parseLoose, strictify } from "./schema";
import type { AskReq, AskRes } from "./types";

const TIMEOUT = 15 * 60_000;

function lastJson(stdout: string, pick: (o: any) => boolean): any | null {
  const lines = stdout.split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const o = JSON.parse(lines[i]);
      if (pick(o)) return o;
    } catch {
      /* dòng không phải JSON */
    }
  }
  return null;
}

/** token: mã từ `claude setup-token`. Null = dùng đăng nhập sẵn có của Claude Code trên máy này. */
export async function askClaudeCli(req: AskReq, token: string | null): Promise<AskRes> {
  return withEmptyDir(async (dir) => {
    const sysFile = path.join(dir, "system.txt");
    await writeFile(sysFile, req.system, "utf8");
    const args = [
      "-p", "--output-format", "json",
      "--tools", "",
      "--model", req.model,
      "--effort", req.effort,
      "--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config", "--setting-sources", "",
      "--system-prompt-file", sysFile,
      "--json-schema", JSON.stringify(jsonSchemaOf(req.schema)),
    ];
    const r = await runCli("claude", args, { input: req.prompt, cwd: dir, env: cliEnv("claude", token ? { CLAUDE_CODE_OAUTH_TOKEN: token } : {}), timeoutMs: TIMEOUT });
    const out = lastJson(r.stdout, (o) => o.type === "result");
    if (!out) throw new Error(`Claude Code không trả kết quả: ${cliError(r, `mã thoát ${r.code}`)}`);
    const u = out.usage ?? {};
    const tokens = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0);
    const fail = (msg: string) => Object.assign(new Error(msg), { tokens, costUsd: 0 });
    if (out.is_error) throw fail(`Claude (gói đăng ký) báo lỗi: ${String(out.result ?? out.subtype ?? "không rõ").slice(0, 300)}`);
    const data = out.structured_output ?? (typeof out.result === "string" && out.result ? parseJsonText(out.result) : null);
    if (data == null) throw fail("Claude trả về dữ liệu không đúng định dạng.");
    try {
      return { data: parseLoose(req.schema, data), tokens, costUsd: 0 };
    } catch (e) {
      throw fail((e as Error).message);
    }
  });
}

/** Tham số chung cho mọi lệnh Codex của app. */
export function codexBaseConfig(): string[] {
  // Trên máy chủ, đăng nhập luôn nằm trong file ở AI_HOME để web và worker dùng chung
  return env.aiHome ? ["-c", 'cli_auth_credentials_store="file"'] : [];
}

export async function askCodexCli(req: AskReq): Promise<AskRes> {
  const run = () =>
    withEmptyDir(async (dir) => {
      const schemaFile = path.join(dir, "schema.json");
      const outFile = path.join(dir, "out.json");
      await writeFile(schemaFile, JSON.stringify(strictify(jsonSchemaOf(req.schema))), "utf8");
      const args = [
        "exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules",
        "--sandbox", "read-only", "-C", dir,
        ...(req.model ? ["-m", req.model] : []),
        ...codexBaseConfig(),
        "-c", `model_reasoning_effort="${req.effort}"`,
        "-c", "features.shell_tool=false",
        "-c", 'web_search="disabled"',
        "-c", "features.multi_agent=false",
        "-c", "features.apps=false",
        "-c", 'shell_environment_policy.inherit="none"',
        // Chuỗi JSON cũng là chuỗi TOML hợp lệ
        "-c", `developer_instructions=${JSON.stringify(req.system)}`,
        "--output-schema", schemaFile, "-o", outFile,
        "--json", "--color", "never", "-",
      ];
      const r = await runCli("codex", args, { input: req.prompt, cwd: dir, timeoutMs: TIMEOUT });
      const done = lastJson(r.stdout, (o) => o.type === "turn.completed");
      const u = done?.usage ?? {};
      const tokens = (u.input_tokens ?? 0) + (u.output_tokens ?? 0);
      const fail = (msg: string) => Object.assign(new Error(msg), { tokens, costUsd: 0 });
      const failed = lastJson(r.stdout, (o) => o.type === "turn.failed" || o.type === "error");
      if (!done) throw fail(`ChatGPT (gói đăng ký) báo lỗi: ${String(failed?.error?.message ?? failed?.message ?? cliError(r, `mã thoát ${r.code}`)).slice(0, 300)}`);
      const text = await readFile(outFile, "utf8").catch(() => "");
      if (!text.trim()) throw fail("ChatGPT không trả lời yêu cầu này.");
      try {
        return { data: parseLoose(req.schema, parseJsonText(text)), tokens, costUsd: 0 };
      } catch (e) {
        throw fail((e as Error).message);
      }
    });
  // OpenAI yêu cầu một bản đăng nhập chỉ phục vụ một luồng việc chạy lần lượt
  return withDirLock(cliHome("codex") ?? os.tmpdir(), run);
}

/** Claude Code trên máy này đã đăng nhập bằng gói đăng ký chưa (không tính API key). */
export async function claudeCliLoggedIn(token: string | null): Promise<boolean> {
  try {
    const r = await runCli("claude", ["auth", "status"], { env: cliEnv("claude", token ? { CLAUDE_CODE_OAUTH_TOKEN: token } : {}), timeoutMs: 20_000 });
    const o = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
    return Boolean(o.loggedIn) && o.authMethod !== "api_key";
  } catch {
    return false;
  }
}

export async function codexCliLoggedIn(): Promise<boolean> {
  try {
    const r = await runCli("codex", ["login", ...codexBaseConfig(), "status"], { timeoutMs: 20_000 });
    return /Logged in using ChatGPT/i.test(r.stdout + r.stderr);
  } catch {
    return false;
  }
}
