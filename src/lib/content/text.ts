import { normalizeText } from "../crawler/parse";

const STOP = new Set([
  // vi
  "và", "của", "cho", "các", "những", "là", "có", "được", "với", "trong", "khi", "này", "một", "để", "thì", "từ", "theo", "về", "hay", "hoặc", "như", "tại", "ở", "đã", "sẽ", "không", "gì", "nào", "bao", "nhiêu",
  // en
  "the", "a", "an", "and", "or", "of", "to", "in", "for", "on", "with", "is", "are", "how", "what", "why", "your", "you", "at", "by", "from", "be",
]);

export function tokens(s: string | null | undefined): string[] {
  if (!s) return [];
  return normalizeText(s)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
}

export function tokenSet(s: string | null | undefined): Set<string> {
  return new Set(tokens(s));
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Số lần cụm từ khóa xuất hiện (đã chuẩn hóa NFC, chữ thường). */
export function countPhrase(text: string, phrase: string): number {
  const t = " " + normalizeText(text).replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ") + " ";
  const p = normalizeText(phrase).replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  if (!p) return 0;
  let n = 0;
  let i = t.indexOf(" " + p + " ");
  while (i >= 0) {
    n++;
    i = t.indexOf(" " + p + " ", i + p.length + 1);
  }
  return n;
}

export function containsPhrase(text: string | null | undefined, phrase: string): boolean {
  if (!text) return false;
  return countPhrase(text, phrase) > 0;
}

const Q_WORDS = /^(là gì|tại sao|vì sao|như thế nào|thế nào|bao nhiêu|bao lâu|có nên|có phải|khi nào|ở đâu|ai|cách|làm sao|làm thế nào|what|why|how|when|where|who|which|can|do|does|is|are|should)\b/i;

export function isQuestion(h: string): boolean {
  const s = h.trim();
  return s.endsWith("?") || Q_WORDS.test(normalizeText(s)) || /\b(là gì|bao nhiêu|như thế nào|ra sao|thế nào)\b/i.test(normalizeText(s));
}
