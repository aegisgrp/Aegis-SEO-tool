import { sql, num } from "@/lib/db";
import { features } from "@/lib/env";
import { trendsRising } from "@/lib/connectors/dataforseo";
import { scoreRelevance, isHot, type TrendCandidate } from "@/lib/keywords/trends";
import { normKeyword } from "@/lib/keywords/text";
import type { Handler } from "../types";

/** Quét trend hằng tuần: truy vấn mới trong Search Console và truy vấn đang tăng trên Google Trends. */
export const trendsScan: Handler = async (job, ctx) => {
  const pid = job.project_id!;
  const [p] = await sql`select * from projects where id = ${pid}`;
  const known = new Set((await sql`select keyword from keywords where project_id = ${pid}`).map((r) => r.keyword as string));
  const cands = new Map<string, TrendCandidate>();
  const notes: string[] = [];

  // 1. Search Console: truy vấn có hiển thị trong 28 ngày gần nhất mà chưa có trong bộ từ khóa
  const periods = await sql`select distinct period_end from gsc_queries where project_id = ${pid} order by period_end desc limit 2`;
  if (periods.length) {
    await ctx.progress("Tìm truy vấn mới trong Search Console");
    const cur = await sql`select query, impressions from gsc_queries where project_id = ${pid} and period_end = ${periods[0].period_end} and impressions >= 10`;
    const prev = new Map<string, number>();
    if (periods[1]) {
      for (const r of await sql`select query, impressions from gsc_queries where project_id = ${pid} and period_end = ${periods[1].period_end}`) prev.set(r.query, num(r.impressions));
    }
    for (const r of cur) {
      const q = normKeyword(r.query);
      if (known.has(q)) continue;
      const before = prev.get(r.query);
      const growth = before === undefined ? (periods[1] ? 1000 : null) : before > 0 ? Math.round(((num(r.impressions) - before) / before) * 100) : null;
      if (growth !== null && growth < 20) continue; // không tăng thì không phải trend
      cands.set(q, { query: q, source: "gsc_new", growth, impressions: num(r.impressions) });
    }
  } else notes.push("chưa có dữ liệu Search Console");

  // 2. Google Trends qua DataForSEO
  if (features.dataforseo) {
    const seeds = (await sql`
      select c.name from clusters c join keywords k on k.cluster_id = c.id
      where c.project_id = ${pid} and k.status <> 'rejected' group by c.id order by count(*) desc limit 5`).map((r) => r.name as string);
    if (!seeds.length) seeds.push(...(await sql`select keyword from keywords where project_id = ${pid} and status <> 'rejected' order by priority_score desc nulls last limit 5`).map((r) => r.keyword as string));
    if (seeds.length) {
      await ctx.progress(`Truy vấn đang tăng cho ${seeds.length} chủ đề`);
      try {
        const rising = await trendsRising(seeds, { location_code: p.location_code, language_code: p.language_code }, pid);
        for (const r of rising) {
          const q = normKeyword(r.query);
          if (known.has(q)) continue;
          const prevC = cands.get(q);
          cands.set(q, { query: q, source: prevC ? prevC.source : "trends", growth: Math.max(prevC?.growth ?? 0, r.value), impressions: prevC?.impressions ?? null });
        }
      } catch (e: any) {
        notes.push(`Google Trends lỗi: ${e.message}`);
      }
    }
  } else notes.push("chưa cấu hình DataForSEO cho Google Trends");

  if (!cands.size) {
    await ctx.progress(`Không có truy vấn mới (${notes.join("; ") || "không có nguồn"})`);
    return;
  }
  await ctx.progress(`Chấm mức liên quan cho ${cands.size} truy vấn`);
  const list = [...cands.values()].sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0) || (b.growth ?? 0) - (a.growth ?? 0)).slice(0, 300);
  const scored = await scoreRelevance(pid, list);
  for (const s of scored) {
    await sql`
      insert into trend_items (project_id, query, source, growth, impressions, relevance, reason, hot)
      values (${pid}, ${s.query}, ${s.source}, ${s.growth}, ${s.impressions}, ${s.relevance}, ${s.reason}, ${isHot(s)})
      on conflict (project_id, query) do update set
        growth = excluded.growth, impressions = excluded.impressions, relevance = excluded.relevance,
        reason = excluded.reason, hot = excluded.hot, detected_at = case when trend_items.status = 'new' then now() else trend_items.detected_at end`;
  }
  await ctx.progress(`Xong: ${scored.length} truy vấn, ${scored.filter(isHot).length} truy vấn nóng${notes.length ? ` (${notes.join("; ")})` : ""}`);
};
