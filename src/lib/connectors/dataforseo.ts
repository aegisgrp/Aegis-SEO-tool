import { env, features } from "../env";
import { assertBudget, recordUsage } from "../usage";
import { sleep } from "./http";

const BASE = "https://api.dataforseo.com/v3";

export class DataForSeoDisabledError extends Error {
  constructor() {
    super("Chưa cấu hình DataForSEO (DATAFORSEO_LOGIN, DATAFORSEO_PASSWORD trong .env).");
  }
}

export function dfsEnabled() {
  return features.dataforseo;
}

function auth() {
  return "Basic " + Buffer.from(`${env.dfsLogin}:${env.dfsPassword}`).toString("base64");
}

async function call(path: string, body: unknown, projectId: number | null | undefined, op: string, essential = false): Promise<any> {
  if (!features.dataforseo) throw new DataForSeoDisabledError();
  await assertBudget(projectId, essential);
  const res = await fetch(`${BASE}${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: auth(), "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120000),
  });
  const j: any = await res.json();
  await recordUsage(projectId, "dataforseo", op, Number(j?.cost ?? 0), j?.tasks_count ?? 1);
  if (!res.ok || (j.status_code && j.status_code >= 40000)) {
    throw new Error(`DataForSEO ${op}: ${j?.status_message ?? res.status}`);
  }
  for (const t of j.tasks ?? []) {
    if (t.status_code >= 40000 && t.status_code !== 40102 /* no results */) {
      throw new Error(`DataForSEO ${op}: ${t.status_message}`);
    }
  }
  return j;
}

export type Market = { location_code: number; language_code: string; device?: string };

// ---------- SERP ----------
export type SerpItem = { rank: number; url: string; domain: string; title: string; description: string; type: string };
export type Serp = { keyword: string; items: SerpItem[]; features: string[]; aiOverview: boolean; aiOverviewRefs: string[] };

/** Link kết quả dạng google.com/goto?url=... (chế độ live trả về thay cho URL thật). */
const isGoogleRedirect = (url: string) => /^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/i.test(url ?? "");

/** Tên miền thật của một kết quả: khi URL là link chuyển hướng của Google thì lấy từ breadcrumb ("https://site.vn › muc"). */
function realDomain(it: any): string {
  if (!isGoogleRedirect(it.url)) return it.domain;
  const m = /^https?:\/\/([^\s\/›]+)/i.exec(String(it.breadcrumb ?? ""));
  return m ? m[1].toLowerCase() : it.domain;
}

function parseSerp(result: any, keyword: string): Serp {
  const items: SerpItem[] = [];
  const featureSet = new Set<string>();
  let aiOverview = false;
  const aiRefs: string[] = [];
  for (const it of result?.items ?? []) {
    featureSet.add(it.type);
    if (it.type === "organic") {
      items.push({ rank: it.rank_group, url: it.url, domain: realDomain(it), title: it.title ?? "", description: it.description ?? "", type: "organic" });
    } else if (it.type === "ai_overview") {
      aiOverview = true;
      for (const r of it.references ?? []) if (r.url) aiRefs.push(r.url);
      for (const sub of it.items ?? []) for (const r of sub.references ?? []) if (r.url) aiRefs.push(r.url);
    }
  }
  featureSet.delete("organic");
  return { keyword: result?.keyword ?? keyword, items, features: [...featureSet], aiOverview, aiOverviewRefs: aiRefs };
}

/** Lấy 1 SERP ngay (chế độ live, đắt hơn). Dùng khi người dùng đang chờ, ví dụ tạo brief. */
export async function serpLive(keyword: string, m: Market, projectId?: number, depth = 10): Promise<Serp> {
  const j = await call(
    "/serp/google/organic/live/advanced",
    [{ keyword, location_code: m.location_code, language_code: m.language_code, device: m.device ?? "desktop", depth }],
    projectId,
    "serp.live",
  );
  return parseSerp(j.tasks?.[0]?.result?.[0], keyword);
}

/**
 * Lấy nhiều SERP qua hàng chờ thường (rẻ nhất). Gửi theo lô 100, rồi chờ kết quả.
 * onProgress báo tiến độ để hiển thị trong job.
 */
export async function serpBatch(
  keywords: string[],
  m: Market,
  projectId: number,
  opts: { depth?: number; essential?: boolean; timeoutMs?: number; onProgress?: (done: number, total: number) => Promise<void> | void } = {},
): Promise<Map<string, Serp>> {
  const out = new Map<string, Serp>();
  const pending = new Map<string, string>(); // task id -> keyword
  for (let i = 0; i < keywords.length; i += 100) {
    const chunk = keywords.slice(i, i + 100);
    const j = await call(
      "/serp/google/organic/task_post",
      chunk.map((k) => ({ keyword: k, location_code: m.location_code, language_code: m.language_code, device: m.device ?? "desktop", depth: opts.depth ?? 100, priority: 1 })),
      projectId,
      "serp.task_post",
      opts.essential,
    );
    for (const t of j.tasks ?? []) if (t.id && t.data?.keyword) pending.set(t.id, t.data.keyword);
  }
  const deadline = Date.now() + (opts.timeoutMs ?? 60 * 60 * 1000);
  while (pending.size > 0 && Date.now() < deadline) {
    await sleep(20000);
    for (const id of [...pending.keys()]) {
      const res = await fetch(`${BASE}/serp/google/organic/task_get/advanced/${id}`, { headers: { authorization: auth() } });
      const j: any = await res.json();
      const t = j.tasks?.[0];
      if (!t) continue;
      if (t.status_code === 20000) {
        out.set(pending.get(id)!, parseSerp(t.result?.[0], pending.get(id)!));
        pending.delete(id);
      } else if (t.status_code >= 40000 && t.status_code !== 40602 /* in queue */ && t.status_code !== 40601 /* handed */) {
        pending.delete(id);
      }
    }
    await opts.onProgress?.(out.size, keywords.length);
  }
  return out;
}

// ---------- Từ khóa ----------
export type KeywordInfo = {
  keyword: string;
  volume: number | null;
  cpc: number | null;
  competition: number | null;
  difficulty: number | null;
  intent: string | null;
  trend: { year: number; month: number; volume: number }[] | null;
  rankPosition?: number | null;
  rankUrl?: string | null;
};

function mapKeywordData(kd: any): KeywordInfo {
  const info = kd?.keyword_info ?? {};
  return {
    keyword: kd?.keyword,
    volume: info.search_volume ?? null,
    cpc: info.cpc ?? null,
    competition: info.competition ?? null,
    difficulty: kd?.keyword_properties?.keyword_difficulty ?? null,
    intent: kd?.search_intent_info?.main_intent ?? null,
    trend: (info.monthly_searches ?? []).map((x: any) => ({ year: x.year, month: x.month, volume: x.search_volume })),
  };
}

export async function keywordSuggestions(seed: string, m: Market, projectId: number, limit = 200): Promise<KeywordInfo[]> {
  const j = await call(
    "/dataforseo_labs/google/keyword_suggestions/live",
    [{ keyword: seed, location_code: m.location_code, language_code: m.language_code, limit, include_seed_keyword: true }],
    projectId,
    "labs.keyword_suggestions",
  );
  const r = j.tasks?.[0]?.result?.[0];
  const list: KeywordInfo[] = (r?.items ?? []).map(mapKeywordData);
  if (r?.seed_keyword_data) list.unshift(mapKeywordData({ ...r.seed_keyword_data, keyword: seed }));
  return list.filter((k) => k.keyword);
}

export async function relatedKeywords(seed: string, m: Market, projectId: number, limit = 200): Promise<KeywordInfo[]> {
  const j = await call(
    "/dataforseo_labs/google/related_keywords/live",
    [{ keyword: seed, location_code: m.location_code, language_code: m.language_code, depth: 2, limit }],
    projectId,
    "labs.related_keywords",
  );
  return (j.tasks?.[0]?.result?.[0]?.items ?? []).map((it: any) => mapKeywordData(it.keyword_data)).filter((k: KeywordInfo) => k.keyword);
}

/** Từ khóa một domain (đối thủ hoặc chính site) đang xếp hạng. */
export async function rankedKeywords(domain: string, m: Market, projectId: number, limit = 300): Promise<KeywordInfo[]> {
  const j = await call(
    "/dataforseo_labs/google/ranked_keywords/live",
    [{ target: domain.replace(/^https?:\/\//, "").replace(/\/.*$/, ""), location_code: m.location_code, language_code: m.language_code, limit, order_by: ["keyword_data.keyword_info.search_volume,desc"] }],
    projectId,
    "labs.ranked_keywords",
  );
  return (j.tasks?.[0]?.result?.[0]?.items ?? []).map((it: any) => ({
    ...mapKeywordData(it.keyword_data),
    rankPosition: it.ranked_serp_element?.serp_item?.rank_group ?? null,
    rankUrl: it.ranked_serp_element?.serp_item?.url ?? null,
  }));
}

/** Volume, CPC, xu hướng cho danh sách từ khóa (tối đa 1000 mỗi lần). */
export async function searchVolume(keywords: string[], m: Market, projectId: number): Promise<KeywordInfo[]> {
  const out: KeywordInfo[] = [];
  for (let i = 0; i < keywords.length; i += 1000) {
    const j = await call(
      "/keywords_data/google_ads/search_volume/live",
      [{ keywords: keywords.slice(i, i + 1000), location_code: m.location_code, language_code: m.language_code }],
      projectId,
      "ads.search_volume",
    );
    for (const it of j.tasks?.[0]?.result ?? []) {
      out.push({
        keyword: it.keyword,
        volume: it.search_volume ?? null,
        cpc: it.cpc ?? null,
        competition: it.competition_index ?? null,
        difficulty: null,
        intent: null,
        trend: (it.monthly_searches ?? []).map((x: any) => ({ year: x.year, month: x.month, volume: x.search_volume })),
      });
    }
  }
  return out;
}

export async function keywordDifficulty(keywords: string[], m: Market, projectId: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < keywords.length; i += 1000) {
    const j = await call(
      "/dataforseo_labs/google/bulk_keyword_difficulty/live",
      [{ keywords: keywords.slice(i, i + 1000), location_code: m.location_code, language_code: m.language_code }],
      projectId,
      "labs.bulk_keyword_difficulty",
    );
    for (const it of j.tasks?.[0]?.result?.[0]?.items ?? []) if (it.keyword_difficulty != null) out.set(it.keyword, it.keyword_difficulty);
  }
  return out;
}

export async function searchIntent(keywords: string[], languageCode: string, projectId: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < keywords.length; i += 1000) {
    const j = await call(
      "/dataforseo_labs/google/search_intent/live",
      [{ keywords: keywords.slice(i, i + 1000), language_code: languageCode }],
      projectId,
      "labs.search_intent",
    );
    for (const it of j.tasks?.[0]?.result?.[0]?.items ?? []) if (it.keyword_intent?.label) out.set(it.keyword, it.keyword_intent.label);
  }
  return out;
}

// ---------- Xu hướng ----------
export type RisingQuery = { query: string; value: number; seed: string };

/** Truy vấn đang tăng (rising) từ Google Trends qua DataForSEO, tối đa 5 từ khóa mỗi lần. */
export async function trendsRising(seeds: string[], m: Market, projectId: number): Promise<RisingQuery[]> {
  const out: RisingQuery[] = [];
  for (const seed of seeds) {
    const j = await call(
      "/keywords_data/google_trends/explore/live",
      [{ keywords: [seed], location_code: m.location_code, language_code: m.language_code, time_range: "past_30_days", item_types: ["google_trends_queries_list"] }],
      projectId,
      "trends.explore",
    );
    for (const item of j.tasks?.[0]?.result?.[0]?.items ?? []) {
      if (item.type !== "google_trends_queries_list") continue;
      for (const q of item.data?.rising ?? []) out.push({ query: q.query, value: Number(q.value ?? 0), seed });
    }
  }
  return out;
}

// ---------- Backlink ----------
export async function backlinkSummary(target: string, projectId: number) {
  const j = await call(
    "/backlinks/summary/live",
    [{ target: target.replace(/^https?:\/\//, "").replace(/\/.*$/, ""), include_subdomains: true, internal_list_limit: 10, backlinks_status_type: "live" }],
    projectId,
    "backlinks.summary",
  );
  const r = j.tasks?.[0]?.result?.[0] ?? {};
  return {
    rank: r.rank ?? null,
    backlinks: r.backlinks ?? 0,
    referring_domains: r.referring_domains ?? 0,
    referring_main_domains: r.referring_main_domains ?? 0,
    broken_backlinks: r.broken_backlinks ?? 0,
    referring_domains_nofollow: r.referring_domains_nofollow ?? 0,
    backlinks_spam_score: r.backlinks_spam_score ?? null,
  };
}

export async function backlinkNewLost(target: string, projectId: number, dateFrom: string) {
  const j = await call(
    "/backlinks/timeseries_new_lost_summary/live",
    [{ target: target.replace(/^https?:\/\//, "").replace(/\/.*$/, ""), date_from: dateFrom, group_range: "week", include_subdomains: true }],
    projectId,
    "backlinks.new_lost",
  );
  return (j.tasks?.[0]?.result?.[0]?.items ?? []).map((it: any) => ({
    date: it.date,
    new_backlinks: it.new_backlinks ?? 0,
    lost_backlinks: it.lost_backlinks ?? 0,
    new_referring_domains: it.new_referring_domains ?? 0,
    lost_referring_domains: it.lost_referring_domains ?? 0,
  }));
}

export async function referringDomains(target: string, projectId: number, limit = 100) {
  const j = await call(
    "/backlinks/referring_domains/live",
    [{ target: target.replace(/^https?:\/\//, "").replace(/\/.*$/, ""), limit, order_by: ["rank,desc"], include_subdomains: true }],
    projectId,
    "backlinks.referring_domains",
  );
  return (j.tasks?.[0]?.result?.[0]?.items ?? []).map((it: any) => ({
    domain: it.domain,
    rank: it.rank,
    backlinks: it.backlinks,
    first_seen: it.first_seen,
    lost_date: it.lost_date,
  }));
}

export const MARKETS: { label: string; country: string; location_code: number; language_code: string }[] = [
  { label: "Việt Nam, tiếng Việt", country: "VN", location_code: 2704, language_code: "vi" },
  { label: "Việt Nam, tiếng Anh", country: "VN", location_code: 2704, language_code: "en" },
  { label: "Singapore, tiếng Anh", country: "SG", location_code: 2702, language_code: "en" },
  { label: "Hoa Kỳ, tiếng Anh", country: "US", location_code: 2840, language_code: "en" },
  { label: "Úc, tiếng Anh", country: "AU", location_code: 2036, language_code: "en" },
  { label: "Nhật Bản, tiếng Nhật", country: "JP", location_code: 2392, language_code: "ja" },
];
