// Gọi AI bằng API key qua thư viện chính thức của từng hãng.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { priceOf } from "./catalog";
import { jsonSchemaOf, parseJsonText, parseLoose, strictify } from "./schema";
import type { AskReq, AskRes, ChatReq, ChatRes } from "./types";

const anthropicClients = new Map<string, Anthropic>();
function anthropic(key: string) {
  let c = anthropicClients.get(key);
  if (!c) anthropicClients.set(key, (c = new Anthropic({ apiKey: key })));
  return c;
}
const openaiClients = new Map<string, OpenAI>();
function openai(key: string) {
  let c = openaiClients.get(key);
  if (!c) openaiClients.set(key, (c = new OpenAI({ apiKey: key })));
  return c;
}

export async function askAnthropic(req: AskReq, key: string): Promise<AskRes> {
  const res = await anthropic(key).beta.messages.parse({
    model: req.model,
    max_tokens: req.maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: req.system,
    messages: [{ role: "user", content: req.prompt }],
    output_config: { effort: req.effort, format: betaZodOutputFormat(req.schema) },
  } as any);
  const [pin, pout] = priceOf("anthropic", req.model);
  const u = res.usage;
  const costUsd = (u.input_tokens * pin + u.output_tokens * pout) / 1_000_000;
  if (res.stop_reason === "refusal") throw Object.assign(new Error("Claude từ chối yêu cầu này."), { costUsd, tokens: u.input_tokens + u.output_tokens });
  const data = (res as any).parsed_output;
  if (!data) throw Object.assign(new Error("Claude trả về dữ liệu không đúng định dạng."), { costUsd, tokens: u.input_tokens + u.output_tokens });
  return { data, tokens: u.input_tokens + u.output_tokens, costUsd };
}

export async function chatAnthropic(req: ChatReq, key: string): Promise<ChatRes> {
  const stream = anthropic(key).messages.stream(
    {
      model: req.model,
      max_tokens: req.maxTokens,
      system: req.system.map((s) => ({ type: "text" as const, text: s.text, ...(s.cache ? { cache_control: { type: "ephemeral" as const } } : {}) })),
      messages: req.messages,
      output_config: { effort: req.effort },
    } as any,
    { signal: req.signal },
  );
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") req.onText(event.delta.text);
  }
  const msg = await stream.finalMessage();
  const u = msg.usage;
  const [pin, pout] = priceOf("anthropic", req.model);
  // Phần đọc từ cache tính 0,1 lần giá, phần ghi cache tính 1,25 lần
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const costUsd = ((u.input_tokens + read * 0.1 + write * 1.25) * pin + u.output_tokens * pout) / 1_000_000;
  return { stopReason: msg.stop_reason, tokens: u.input_tokens + read + write + u.output_tokens, costUsd };
}

// Phần đọc từ cache của OpenAI tính 0,05 lần giá token vào.
function openaiCost(model: string, usage: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } | null } | null | undefined) {
  const input = usage?.input_tokens ?? 0;
  const output = usage?.output_tokens ?? 0;
  const cached = Math.min(usage?.input_tokens_details?.cached_tokens ?? 0, input);
  const [pin, pout] = priceOf("openai", model);
  return { tokens: input + output, costUsd: ((input - cached + cached * 0.05) * pin + output * pout) / 1_000_000 };
}

export async function askOpenAI(req: AskReq, key: string): Promise<AskRes> {
  const res = await openai(key).responses.create({
    model: req.model,
    instructions: req.system,
    input: req.prompt,
    // Với OpenAI, giới hạn này tính cả phần suy luận nên để rộng hơn
    max_output_tokens: Math.max(req.maxTokens * 2, 8000),
    reasoning: { effort: req.effort },
    text: { format: { type: "json_schema", name: "result", strict: true, schema: strictify(jsonSchemaOf(req.schema)) } },
  });
  const { tokens, costUsd } = openaiCost(req.model, res.usage);
  const fail = (msg: string) => Object.assign(new Error(msg), { costUsd, tokens });
  if (res.status === "incomplete") throw fail("GPT dừng giữa chừng vì câu trả lời quá dài.");
  if (!res.output_text) throw fail("GPT từ chối hoặc không trả lời yêu cầu này.");
  try {
    return { data: parseLoose(req.schema, parseJsonText(res.output_text)), tokens, costUsd };
  } catch (e) {
    throw fail((e as Error).message);
  }
}

export async function chatOpenAI(req: ChatReq, key: string): Promise<ChatRes> {
  const stream = await openai(key).responses.create(
    {
      model: req.model,
      instructions: req.system.map((s) => s.text).join("\n\n"),
      input: req.messages.map((m) => ({ role: m.role, content: m.content })),
      max_output_tokens: Math.max(req.maxTokens * 2, 8000),
      reasoning: { effort: req.effort },
      stream: true,
    },
    { signal: req.signal },
  );
  let usage: Parameters<typeof openaiCost>[1] = null;
  let stopReason: string | null = "end_turn";
  for await (const ev of stream) {
    if (ev.type === "response.output_text.delta") req.onText(ev.delta);
    else if (ev.type === "response.completed") usage = ev.response.usage;
    else if (ev.type === "response.incomplete") {
      usage = ev.response.usage;
      stopReason = "max_tokens";
    } else if (ev.type === "response.failed") throw new Error(ev.response.error?.message ?? "GPT báo lỗi.");
  }
  return { stopReason, ...openaiCost(req.model, usage) };
}
