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
