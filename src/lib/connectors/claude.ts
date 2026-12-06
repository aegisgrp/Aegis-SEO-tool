import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { env, features } from "../env";
import { assertBudget, recordUsage } from "../usage";
import { sql } from "../db";

// Giá USD cho 1 triệu token (vào, ra). Cập nhật khi Anthropic đổi giá.
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

let client: Anthropic | null = null;
function getClient() {
  if (!client) client = new Anthropic({ apiKey: env.anthropicKey });
  return client;
}

export function claudeEnabled() {
  return features.claude;
}

type AskOpts<T extends z.ZodType> = {
  projectId?: number | null;
  operation: string;
  system: string;
  prompt: string;
  schema: T;
  model?: string;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  cacheKey?: string; // có key thì lưu kết quả vào ai_cache
};

/** Gọi Claude, trả về JSON đã kiểm theo schema. Null nếu chưa cấu hình key. */
export async function askClaude<T extends z.ZodType>(opts: AskOpts<T>): Promise<z.infer<T> | null> {
  if (!features.claude) return null;
  if (opts.cacheKey) {
    const [hit] = await sql`select content from ai_cache where key = ${opts.cacheKey}`;
    if (hit) return JSON.parse(hit.content);
  }
  await assertBudget(opts.projectId);
  const model = opts.model ?? env.claudeModel;
  const res = await getClient().beta.messages.parse({
    model,
    max_tokens: opts.maxTokens ?? 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
    output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(opts.schema) },
  } as any);
  const [pin, pout] = PRICES[model] ?? PRICES["claude-opus-5-5"];
  const cost = (res.usage.input_tokens * pin + res.usage.output_tokens * pout) / 1_000_000;
  await recordUsage(opts.projectId, "claude", opts.operation, cost, res.usage.input_tokens + res.usage.output_tokens);
  if (res.stop_reason === "refusal") throw new Error("Claude từ chối yêu cầu này.");
  const out = (res as any).parsed_output as z.infer<T> | null;
  if (!out) throw new Error("Claude trả về dữ liệu không đúng định dạng.");
  if (opts.cacheKey) {
    await sql`insert into ai_cache (key, content) values (${opts.cacheKey}, ${JSON.stringify(out)})
      on conflict (key) do update set content = excluded.content, created_at = now()`;
  }
  return out;
}

type ChatOpts = {
  operation: string;
  /** Các khối system theo thứ tự; khối có cache nên là phần cố định, đặt trước phần thay đổi. */
  system: { text: string; cache?: boolean }[];
  messages: { role: "user" | "assistant"; content: string }[];
  model?: string;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  signal?: AbortSignal;
  onText: (text: string) => void;
};

/** Trò chuyện có stream: gọi onText cho từng đoạn chữ, trả về lý do dừng và chi phí. */
export async function streamChat(opts: ChatOpts): Promise<{ stopReason: string | null; costUsd: number }> {
  if (!features.claude) throw new Error("Chưa cấu hình Claude API.");
  const model = opts.model ?? env.claudeModel;
  const stream = getClient().messages.stream(
    {
      model,
      max_tokens: opts.maxTokens ?? 4000,
      system: opts.system.map((s) => ({ type: "text" as const, text: s.text, ...(s.cache ? { cache_control: { type: "ephemeral" as const } } : {}) })),
      messages: opts.messages,
      output_config: { effort: opts.effort ?? "low" },
    } as any,
    { signal: opts.signal },
  );
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") opts.onText(event.delta.text);
  }
  const msg = await stream.finalMessage();
  const u = msg.usage;
  const [pin, pout] = PRICES[model] ?? PRICES["claude-opus-5-5"];
  // Phần đọc từ cache tính 0,1 lần giá, phần ghi cache tính 1,25 lần
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const costUsd = ((u.input_tokens + read * 0.1 + write * 1.25) * pin + u.output_tokens * pout) / 1_000_000;
  await recordUsage(null, "claude", opts.operation, costUsd, u.input_tokens + read + write + u.output_tokens);
  return { stopReason: msg.stop_reason, costUsd };
}
