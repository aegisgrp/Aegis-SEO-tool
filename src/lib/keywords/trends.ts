import { z } from "zod";
import { sql } from "../db";
import { askClaude, claudeEnabled } from "../connectors/claude";
import { containment, tokens } from "./text";

export type TrendCandidate = { query: string; source: string; growth: number | null; impressions: number | null };
export type Scored = TrendCandidate & { relevance: number; reason: string };

/** Mức liên quan theo từ ngữ: tỷ lệ token của truy vấn có trong một từ khóa của project. */
export function lexicalRelevance(query: string, keywordTokens: { kw: string; t: string[] }[]): { relevance: number; reason: string } {
  const qt = tokens(query);
  let best = 0;
  let match = "";
  for (const k of keywordTokens) {
    const c = containment(qt, k.t);
    const c2 = containment(k.t, qt);
    const s = Math.max(c * 0.9, c2 * 0.8);
    if (s > best) {
      best = s;
      match = k.kw;
    }
  }
  return { relevance: Math.round(best * 100) / 100, reason: best > 0 ? `Trùng từ với "${match}"` : "Không trùng từ khóa nào của project" };
}

export async function scoreRelevance(projectId: number, items: TrendCandidate[]): Promise<Scored[]> {
  if (!items.length) return [];
  const kws = await sql`select keyword from keywords where project_id = ${projectId} and status <> 'rejected' order by priority_score desc nulls last limit 400`;
  const clusters = await sql`select name from clusters where project_id = ${projectId} order by id limit 40`;
  const kt = kws.map((k) => ({ kw: k.keyword as string, t: tokens(k.keyword) }));

  if (claudeEnabled()) {
    const [p] = await sql`select name, domain, language_code from projects where id = ${projectId}`;
    const out: Scored[] = [];
    for (let i = 0; i < items.length; i += 150) {
      const chunk = items.slice(i, i + 150);
      const res = await askClaude({
        projectId,
        operation: "trends.relevance",
        system: "Bạn là chuyên gia SEO. Chấm mức liên quan của truy vấn tìm kiếm với chủ đề kinh doanh của một website. Trả lời bằng tiếng Việt, lý do tối đa 15 từ.",
        prompt: `Website: ${p.name} (${p.domain}), ngôn ngữ ${p.language_code}.\nCụm chủ đề: ${clusters.map((c) => c.name).join("; ") || "(chưa có)"}\nTừ khóa tiêu biểu: ${kws.slice(0, 60).map((k) => k.keyword).join("; ")}\n\nChấm relevance từ 0 đến 1 cho từng truy vấn (1 = đúng dịch vụ, khách tiềm năng; 0 = không liên quan):\n${chunk.map((c, j) => `${j + 1}. ${c.query}`).join("\n")}`,
        schema: z.object({ items: z.array(z.object({ index: z.number(), relevance: z.number(), reason: z.string() })) }),
        effort: "low",
        maxTokens: 8000,
      });
      const by = new Map((res?.items ?? []).map((x) => [x.index, x]));
      chunk.forEach((c, j) => {
        const r = by.get(j + 1);
        const lex = lexicalRelevance(c.query, kt);
        out.push({ ...c, relevance: r ? Math.max(0, Math.min(1, r.relevance)) : lex.relevance, reason: r?.reason ?? lex.reason });
      });
    }
    return out;
  }
  return items.map((c) => ({ ...c, ...lexicalRelevance(c.query, kt) }));
}

export function isHot(s: Scored): boolean {
  return s.relevance >= 0.8 || ((s.growth ?? 0) >= 300 && s.relevance >= 0.4);
}
