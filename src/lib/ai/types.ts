import type { z } from "zod";

export type Effort = "low" | "medium" | "high";

export type AskReq = { system: string; prompt: string; schema: z.ZodType; model: string; effort: Effort; maxTokens: number };
/** tokens: tổng token vào và ra. costUsd: 0 khi chạy bằng gói đăng ký. */
export type AskRes = { data: unknown; tokens: number; costUsd: number };

export type ChatReq = {
  system: { text: string; cache?: boolean }[];
  messages: { role: "user" | "assistant"; content: string }[];
  model: string;
  effort: Effort;
  maxTokens: number;
  signal?: AbortSignal;
  onText: (text: string) => void;
};
export type ChatRes = { stopReason: string | null; tokens: number; costUsd: number };
