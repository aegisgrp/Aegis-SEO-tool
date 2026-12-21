import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { features } from "@/lib/env";
import {
  keywordSuggestions, relatedKeywords, rankedKeywords, searchVolume, keywordDifficulty, searchIntent, serpBatch,
  DataForSeoDisabledError, type KeywordInfo, type Market,
} from "@/lib/connectors/dataforseo";
import { gscQuery } from "@/lib/connectors/google";
import { upsertKeywords, refreshScores, type KeywordInput } from "@/lib/keywords/store";
import { clusterBySerp, clusterLexical, saveClusters, detectLandings, syncClusterTasks, latestSerpUrls, type KwForCluster } from "@/lib/keywords/cluster";
import { domainRoot, normKeyword } from "@/lib/keywords/text";
import { loadServices, qualifyKeywords, USAGE_LABEL } from "@/lib/keywords/qualify";
import type { Handler } from "../types";

async function loadProject(id: number) {
  const [p] = await sql`select * from projects where id = ${id}`;
  if (!p) throw new Error("Project không tồn tại");
  return p;
}
const marketOf = (p: any): Market => ({ location_code: p.location_code, language_code: p.language_code, device: p.device });

function toInput(k: KeywordInfo, source: string): KeywordInput {
  return { keyword: k.keyword, source, volume: k.volume, difficulty: k.difficulty, cpc: k.cpc, trend: k.trend?.length ? k.trend : null, intent: k.intent };
}

/** Mở rộng từ khóa từ 4 nguồn: từ gốc nhập tay, Search Console, đối thủ, site của mình. */
export const keywordsExpand: Handler = async (job, ctx) => {
  if (!features.dataforseo) throw new DataForSeoDisabledError();
  const pid = job.project_id!;
  const p = await loadProject(pid);
  const m = marketOf(p);
  const perSeed = Number(job.payload.perSeed ?? 100);
  let seeds: string[] = job.payload.seeds ?? [];
  if (!seeds.length) {
    seeds = (await sql`select keyword from keywords where project_id = ${pid} and source in ('manual','csv') and status <> 'rejected' order by priority_score desc nulls last limit 20`).map((r) => r.keyword);
  }
  // Chưa có từ gốc nhập tay: dùng từ khóa gốc của từng dịch vụ (lập ở bước Lọc theo dịch vụ)
  if (!seeds.length) {
    const services = await loadServices(pid);
    // Lấy lần lượt từ gốc thứ nhất của mọi dịch vụ, rồi từ thứ hai..., để dịch vụ nào cũng được mở rộng
    const items = services?.items ?? [];
    const depth = Math.max(0, ...items.map((s) => s.seeds.length));
    const ordered: string[] = [];
    for (let d = 0; d < depth; d++) for (const s of items) if (s.seeds[d]) ordered.push(s.seeds[d]);
    seeds = [...new Set(ordered)].slice(0, 20);
  }
  const rows: KeywordInput[] = [];
  for (const [i, s] of seeds.entries()) {
    await ctx.progress(`Gợi ý từ "${s}" (${i + 1}/${seeds.length})`);
    rows.push(...(await keywordSuggestions(s, m, pid, perSeed)).map((k) => toInput(k, "related")));
    rows.push(...(await relatedKeywords(s, m, pid, perSeed)).map((k) => toInput(k, "related")));
  }
  const comps = await sql`select domain from competitors where project_id = ${pid} limit 5`;
  const compRoots = comps.map((c) => domainRoot(c.domain));
  for (const c of comps) {
    await ctx.progress(`Từ khóa đối thủ ${c.domain}`);
    const list = await rankedKeywords(c.domain, m, pid, 200);
    rows.push(
      ...list
        .filter((k) => k.rankPosition == null || k.rankPosition <= 30)
        .filter((k) => !compRoots.some((r) => r.length >= 4 && normKeyword(k.keyword).replace(/ /g, "").includes(r)))
        .map((k) => toInput(k, "competitor")),
    );
  }
  await ctx.progress("Từ khóa site đang có thứ hạng");
  const own = await rankedKeywords(p.domain, m, pid, 300);
  rows.push(...own.map((k) => ({ ...toInput(k, "gsc"), target_url: k.rankUrl ?? null })));
  // Truy vấn Search Console đã đồng bộ
  const gsc = await sql`
    select query, impressions from gsc_queries
    where project_id = ${pid} and period_end = (select max(period_end) from gsc_queries where project_id = ${pid}) and impressions >= 10
    order by impressions desc limit 500`;
  rows.push(...gsc.map((g) => ({ keyword: g.query, source: "gsc" })));
  // Ưu tiên từ có volume, giới hạn 2000 từ mới mỗi lần
  rows.sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));
  await ctx.progress(`Lưu ${rows.length} từ khóa`);
  const added = await upsertKeywords(pid, rows, 2000);
  await ctx.progress(`Xong: thêm ${added} từ khóa mới`);
};

/** Lấy volume, CPC, xu hướng, độ khó, intent theo thị trường. */
export const keywordsMetrics: Handler = async (job, ctx) => {
  if (!features.dataforseo) throw new DataForSeoDisabledError();
  const pid = job.project_id!;
  const p = await loadProject(pid);
  const m = marketOf(p);
  const rows = job.payload.all
    ? await sql`select keyword from keywords where project_id = ${pid} and status <> 'rejected' limit 3000`
    : await sql`select keyword from keywords where project_id = ${pid} and status <> 'rejected' and (volume is null or difficulty is null) limit 3000`;
  const list = rows.map((r) => r.keyword as string);
  if (!list.length) return ctx.progress("Không có từ khóa thiếu số liệu");
  await ctx.progress(`Lấy volume cho ${list.length} từ khóa`);
  const vol = await searchVolume(list, m, pid);
  await ctx.progress("Lấy độ khó");
  const kd = await keywordDifficulty(list, m, pid);
  await ctx.progress("Lấy intent");
  const intents = await searchIntent(list, p.language_code, pid);
  const byKw = new Map(vol.map((v) => [normKeyword(v.keyword), v]));
  await sql.begin(async (tx) => {
    for (const k of list) {
      const v = byKw.get(k);
      const d = kd.get(k) ?? null;
      const intent = intents.get(k) ?? null;
      await tx`
        update keywords set
          volume = coalesce(${v?.volume ?? null}, volume),
          cpc = coalesce(${v?.cpc ?? null}, cpc),
          trend = coalesce(${v?.trend?.length ? tx.json(v.trend as any) : null}, trend),
          difficulty = coalesce(${d}, difficulty),
          intent = coalesce(${intent}, intent)
        where project_id = ${pid} and keyword = ${k}`;
    }
  });
  await refreshScores(pid);
  await ctx.progress(`Xong: cập nhật ${list.length} từ khóa`);
};

/** Gom cụm: theo SERP nếu có DataForSEO, nếu không thì theo từ ngữ. Sau đó dò trang đích và tạo đầu việc. */
export const keywordsCluster: Handler = async (job, ctx) => {
  const pid = job.project_id!;
  const p = await loadProject(pid);
  const kws = (await sql`
    select id, keyword, volume, intent, stage from keywords
    where project_id = ${pid} and status <> 'rejected' order by volume desc nulls last limit 3000`).map((r) => ({
    id: r.id, keyword: r.keyword, volume: r.volume == null ? null : Number(r.volume), intent: r.intent, stage: r.stage,
  })) as KwForCluster[];
  if (!kws.length) return ctx.progress("Chưa có từ khóa để gom cụm");

  let serps = await latestSerpUrls(pid);
  if (features.dataforseo && job.payload.useSerp !== false) {
    const missing = kws.filter((k) => !serps.has(k.keyword)).slice(0, 1000).map((k) => k.keyword);
    if (missing.length) {
      await ctx.progress(`Lấy SERP cho ${missing.length} từ khóa (hàng chờ thường, vài phút)`);
      const res = await serpBatch(missing, marketOf(p), pid, {
        depth: 10,
        onProgress: (d, t) => ctx.progress(`SERP: ${d}/${t}`),
      });
      for (const [kw, s] of res) {
        await sql`insert into serp_snapshots (project_id, keyword, location_code, language_code, device, items, features)
          values (${pid}, ${kw}, ${p.location_code}, ${p.language_code}, ${p.device}, ${sql.json(s.items.slice(0, 10) as any)}, ${s.features})`;
      }
      serps = await latestSerpUrls(pid);
    }
  }
  await ctx.progress("Gom cụm");
  const bySerp = clusterBySerp(kws, serps);
  const inSerp = new Set(bySerp.flat().map((k) => k.id));
  const lexical = clusterLexical(kws.filter((k) => !inSerp.has(k.id)));
  const groups = [...bySerp, ...lexical];
  await saveClusters(pid, groups);
  await ctx.progress("Dò trang đích trong lần audit gần nhất");
  const d = await detectLandings(pid);
  await syncClusterTasks(pid);
  await ctx.progress(`Xong: ${groups.length} cụm (${bySerp.length} theo SERP), ${d.found} cụm đã có trang đích`);
};

/** Nhập truy vấn Search Console 28 ngày gần nhất thành từ khóa ứng viên. */
export const keywordsGscImport: Handler = async (job, ctx) => {
  if (!features.google) throw new Error("Chưa cấu hình Google service account.");
  const pid = job.project_id!;
  const p = await loadProject(pid);
  if (!p.gsc_property) throw new Error("Project chưa nhập Search Console property.");
  const end = new Date(Date.now() - 2 * 86400000);
  const start = new Date(end.getTime() - 27 * 86400000);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  await ctx.progress("Lấy truy vấn từ Search Console");
  const rows = await gscQuery(p.gsc_property, { startDate: iso(start), endDate: iso(end), dimensions: ["query"], rowLimit: 5000 }, pid);
  await sql.begin(async (tx) => {
    for (const r of rows) {
      await tx`insert into gsc_queries (project_id, period_end, query, clicks, impressions, ctr, position)
        values (${pid}, ${iso(end)}, ${r.keys[0]}, ${r.clicks}, ${r.impressions}, ${r.ctr}, ${r.position})
        on conflict (project_id, period_end, query) do update set clicks = excluded.clicks, impressions = excluded.impressions, ctr = excluded.ctr, position = excluded.position`;
    }
  });
  const min = Number(job.payload.minImpressions ?? 20);
  const added = await upsertKeywords(pid, rows.filter((r) => r.impressions >= min).map((r) => ({ keyword: r.keys[0], source: "gsc" })), 2000);
  await ctx.progress(`Xong: ${rows.length} truy vấn, thêm ${added} từ khóa mới (từ ${min} lượt hiển thị)`);
};

/** Lọc theo dịch vụ: AI chấm từng từ khóa, bỏ từ không liên quan, duyệt từ đúng dịch vụ có ý định thuê. */
export const keywordsQualify: Handler = async (job, ctx) => {
  const pid = job.project_id!;
  const r = await qualifyKeywords(pid, { all: Boolean(job.payload.all), onProgress: (m) => ctx.progress(m) });
  if (!r.checked) return ctx.progress("Không có từ khóa mới cần chấm");
  // Từ bị bỏ không còn được tính vào cụm: gom lại để danh sách cụm gọn hơn (SERP đã lấy được dùng lại, gần như không tốn thêm)
  if (r.rejected > 0 && (await sql`select 1 from clusters where project_id = ${pid} limit 1`).length && !(await hasActiveJob("keywords.cluster", pid))) {
    await enqueue("keywords.cluster", pid);
  }
  const parts = (Object.keys(r.byUsage) as (keyof typeof r.byUsage)[]).filter((u) => r.byUsage[u]).map((u) => `${USAGE_LABEL[u]} ${r.byUsage[u]}`);
  await ctx.progress(`Xong: chấm ${r.checked} từ, tự duyệt ${r.approved}, bỏ ${r.rejected}. ${parts.join(", ")}`);
};
