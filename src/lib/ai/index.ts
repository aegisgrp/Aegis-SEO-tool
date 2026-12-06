// Cửa gọi AI duy nhất của app. Mỗi tác vụ chạy bằng kết nối và model đã chọn ở trang Mô hình AI.
import { z } from "zod";
import { sql } from "../db";
import { assertBudget, BudgetExceededError, recordUsage } from "../usage";
import { currentActor } from "./actor";
import { askAnthropic, askOpenAI, chatAnthropic, chatOpenAI } from "./api";
import { CONNECTIONS, DEFAULT_MODEL, routeLabel, type ConnId, type Route } from "./catalog";
import { loadConfig, planRoutes, secretOf, statuses, type AiConfig } from "./config";
import { askClaudeCli, askCodexCli } from "./sub";
import type { AskReq, AskRes, Effort } from "./types";

export { refreshAiFlag } from "./config";

type AskOpts<T extends z.ZodType> = {
  projectId?: number | null;
  /** Mã tác vụ trong AI_TASKS (src/lib/ai/catalog.ts). Quyết định model nào chạy việc này. */
  operation: string;
  system: string;
  prompt: string;
  schema: T;
  effort?: Effort;
  maxTokens?: number;
  cacheKey?: string; // có key thì lưu kết quả vào ai_cache
};

function need(cfg: AiConfig, name: "claude-api" | "gpt-api"): string {
  const s = secretOf(cfg, name);
  if (!s) throw new Error(`${CONNECTIONS[name].label} chưa kết nối.`);
  return s.value;
}

/** Chạy một yêu cầu trên đúng một kết nối, không chuyển hướng, không ghi chi phí. */
export async function runRoute(route: Route, req: Omit<AskReq, "model">, cfg: AiConfig): Promise<AskRes> {
  const full = { ...req, model: route.model };
  switch (route.conn) {
    case "claude-api":
      return askAnthropic(full, need(cfg, "claude-api"));
    case "gpt-api":
      return askOpenAI(full, need(cfg, "gpt-api"));
    case "claude-sub":
      return askClaudeCli(full, secretOf(cfg, "claude-sub")?.value ?? null);
    case "gpt-sub":
      return askCodexCli(full);
  }
}

/** Gọi AI, trả về JSON đã kiểm theo schema. Null nếu chưa có kết nối AI nào. */
export async function askAI<T extends z.ZodType>(opts: AskOpts<T>): Promise<z.infer<T> | null> {
  const cfg = await loadConfig();
  const st = await statuses(cfg);
  const plan = planRoutes(cfg, st, opts.operation, await currentActor());
  if (!plan.attempts.length) {
    // Có kết nối nhưng người này không được dùng: báo rõ thay vì lặng lẽ bỏ qua phần AI
    if (plan.blocked && plan.chosen && st[plan.chosen.conn].connected) throw new Error(plan.blocked);
    return null;
  }
  if (opts.cacheKey) {
    const [hit] = await sql`select content from ai_cache where key = ${opts.cacheKey}`;
    if (hit) return JSON.parse(hit.content);
  }
  const req = { system: opts.system, prompt: opts.prompt, schema: opts.schema, effort: opts.effort ?? "medium", maxTokens: opts.maxTokens ?? 16000 };
  let lastError: unknown = null;
  for (const route of plan.attempts) {
    const conn = CONNECTIONS[route.conn];
    // Gói đăng ký không tính tiền theo lượt gọi nên không xét hạn mức tháng của project
    if (conn.via === "api") await assertBudget(opts.projectId);
    try {
      const res = await runRoute(route, req, cfg);
      await recordUsage(opts.projectId, conn.usage, opts.operation, res.costUsd, res.tokens);
      if (opts.cacheKey) {
        await sql`insert into ai_cache (key, content) values (${opts.cacheKey}, ${JSON.stringify(res.data)})
          on conflict (key) do update set content = excluded.content, created_at = now()`;
      }
      return res.data as z.infer<T>;
    } catch (e: any) {
      if (e instanceof BudgetExceededError) throw e;
      if (typeof e?.tokens === "number" && e.tokens > 0) await recordUsage(opts.projectId, conn.usage, opts.operation, e.costUsd ?? 0, e.tokens);
      lastError = e;
      console.warn(`[ai] ${opts.operation} qua ${routeLabel(route)} lỗi: ${String(e?.message ?? e).slice(0, 300)}`);
    }
  }
  throw lastError;
}

type ChatOpts = {
  operation: string;
  /** Các khối system theo thứ tự; khối có cache nên là phần cố định, đặt trước phần thay đổi. */
  system: { text: string; cache?: boolean }[];
  messages: { role: "user" | "assistant"; content: string }[];
  effort?: Effort;
  maxTokens?: number;
  signal?: AbortSignal;
  onText: (text: string) => void;
};

async function chatPlan(operation: string) {
  const cfg = await loadConfig();
  const st = await statuses(cfg);
  const plan = planRoutes(cfg, st, operation, await currentActor());
  // Trò chuyện có stream chỉ chạy bằng API key
  return { cfg, routes: plan.attempts.filter((r) => CONNECTIONS[r.conn].via === "api") };
}

/** Tác vụ trò chuyện này có chạy được không (có API key phù hợp). */
export async function chatReady(operation: string): Promise<boolean> {
  try {
    return (await chatPlan(operation)).routes.length > 0;
  } catch {
    return false;
  }
}

/** Trò chuyện có stream: gọi onText cho từng đoạn chữ, trả về lý do dừng và chi phí. */
export async function streamAI(opts: ChatOpts): Promise<{ stopReason: string | null; costUsd: number }> {
  const { cfg, routes } = await chatPlan(opts.operation);
  if (!routes.length) throw new Error("Chưa có API key cho việc này. Thêm ở trang Mô hình AI.");
  let sent = false;
  let lastError: unknown = null;
  for (const route of routes) {
    const req = { ...opts, model: route.model, effort: opts.effort ?? "low", maxTokens: opts.maxTokens ?? 4000, onText: (t: string) => ((sent = true), opts.onText(t)) };
    try {
      const res = route.conn === "claude-api" ? await chatAnthropic(req, need(cfg, "claude-api")) : await chatOpenAI(req, need(cfg, "gpt-api"));
      await recordUsage(null, CONNECTIONS[route.conn].usage, opts.operation, res.costUsd, res.tokens);
      return { stopReason: res.stopReason, costUsd: res.costUsd };
    } catch (e) {
      lastError = e;
      // Đã hiện một phần câu trả lời thì không gọi lại bằng model khác
      if (sent || opts.signal?.aborted) break;
    }
  }
  throw lastError;
}

/** Gọi thử một kết nối bằng câu hỏi rất ngắn. Dùng cho nút Kiểm tra ở trang Mô hình AI. */
export async function testConnection(conn: ConnId, model?: string): Promise<{ ok: boolean; msg: string }> {
  const cfg = await loadConfig(true);
  const route: Route = { conn, model: model ?? DEFAULT_MODEL[conn] };
  const started = Date.now();
  try {
    const res = await runRoute(route, { system: "Bạn chỉ trả lời đúng theo cấu trúc được yêu cầu.", prompt: 'Điền chữ "OK" vào trường reply.', schema: z.object({ reply: z.string() }), effort: "low", maxTokens: 1000 }, cfg);
    await recordUsage(null, CONNECTIONS[conn].usage, "ai.test", res.costUsd, res.tokens);
    return { ok: true, msg: `Chạy được, trả lời sau ${((Date.now() - started) / 1000).toFixed(1)} giây.` };
  } catch (e: any) {
    return { ok: false, msg: String(e?.message ?? e).slice(0, 300) };
  }
}
