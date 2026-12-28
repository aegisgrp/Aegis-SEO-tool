// Kiểm một trang cho cổng công khai (hợp đồng public-check-v2).
// Không ghi database, không vào hàng đợi, không gọi dịch vụ trả phí hay AI. Mọi yêu cầu tới trang đích đi qua safeFetch;
// riêng PageSpeed là máy của Google mở trang, chỉ gọi sau khi checkTarget đã cho phép địa chỉ.
import { env, features } from "../env";
import type { FetchResult } from "../connectors/http";
import type { PsiResult } from "../connectors/pagespeed";
import type { CrawlResult, CrawledPage } from "../crawler/crawl";
import { SKIP_EXT } from "../crawler/crawl";
import { classifyPage, normalizeUrl, parsePage, PAGE_VALUE, type PageData } from "../crawler/parse";
import { isAllowed, parseRobots, type Robots } from "../crawler/robots";
import { computeScores, runChecks, scoreBand, type CheckResult } from "../checks/engine";
import { CHECK_MAP, CHECKS } from "../checks/registry";
import { GROUPS, type AuditContext, type CheckDef, type Group, type Severity } from "../checks/types";
import { checkTarget, safeFetch, type SafeDeps, type SafeFetchFn } from "./safe-fetch";

export const PUBLIC_CHECK_VERSION = "public-check-v2";

/** Mã lấy từ registry, cấp trang (mục 5.1 của hợp đồng). */
export const PAGE_IDS = [
  "http_4xx", "http_5xx", "redirect_chain", "redirect_302", "noindex_page", "canonical_missing", "canonical_multiple",
  "title_missing", "title_too_long", "title_too_short", "meta_desc_missing", "meta_desc_too_long", "h1_missing", "h1_multiple",
  "heading_skip", "img_alt_missing", "url_unfriendly", "schema_missing", "schema_invalid", "lang_missing", "hreflang_invalid",
  "og_missing", "mixed_content", "viewport_missing", "slow_response", "page_heavy", "thin_content", "breadcrumb_missing",
  "generic_anchor", "internal_nofollow",
  // bản 2
  "analytics_missing", "service_no_cta", "author_missing", "stale_content",
] as const;
/** Mã lấy từ registry, cấp site (mục 5.2). */
export const SITE_IDS = [
  "robots_blocks_all", "robots_missing", "sitemap_missing", "sitemap_not_in_robots", "ai_bots_blocked", "https_missing", "http_not_redirected",
  // bản 2: tốc độ (PageSpeed điện thoại) và hai phép kiểm chạy được trên một trang
  "cwv_lcp", "cwv_cls", "cwv_inp", "perf_score_low", "about_contact_missing", "home_noindex",
] as const;
/** Mã cổng tự tính (mục 5.3). */
export const OWN_IDS = ["blocked_by_robots", "canonical_other", "broken_internal_link", "link_to_redirect"] as const;
/** Đủ 51 mã, đúng thứ tự trả về. */
export const ALL_IDS: string[] = [...PAGE_IDS, ...SITE_IDS, ...OWN_IDS];

const PUBLIC_IDS = new Set<string>([...PAGE_IDS, ...SITE_IDS]);
const PUBLIC_CHECKS = CHECKS.filter((c) => PUBLIC_IDS.has(c.id));
const ROBOTS_IDS = new Set(["robots_blocks_all", "robots_missing", "sitemap_not_in_robots", "ai_bots_blocked"]);

/** Hai mã cổng tự tính không có trong registry: chỉ khai nhóm và mức để chấm điểm. */
const ownDef = (id: string, group: Group, severity: Severity, blocker: boolean): CheckDef => ({
  id, group, severity, blocker, effort: "S", scope: "site", title: id, why: "", fix: "", test: () => null,
});
/** Định nghĩa của đúng 51 mã, dùng cho computeScores (không truyền cả registry: mã cần quét cả site sẽ kéo độ phủ xuống). */
export const SCORE_DEFS: CheckDef[] = [
  ...PUBLIC_CHECKS,
  ownDef("blocked_by_robots", "crawl", "error", true),
  ownDef("canonical_other", "crawl", "warning", false),
  CHECK_MAP.get("broken_internal_link")!,
  CHECK_MAP.get("link_to_redirect")!,
];
const DEF_OF = new Map(SCORE_DEFS.map((c) => [c.id, c]));

export type Reason =
  | "js_shell" | "time_budget"
  | "blocked_by_robots" | "http_error" | "not_html" | "timeout" | "dns" | "connect" | "too_many_redirects";

export type CheckOut = {
  id: string;
  ran: boolean;
  triggered: boolean;
  details: Record<string, unknown> | null;
  group: Group;
  severity: Severity;
  blocker: boolean;
  ratio: number;
};

export type PsiOut = { perfScore: number | null; lcpMs: number | null; inpMs: number | null; cls: number | null; fieldData: boolean };

export type ScoreOut = {
  total: number | null;
  coverage: number;
  band: "good" | "warn" | "bad" | "none";
  groups: { id: Group; weight: number; score: number | null; checksRun: number; checksTotal: number; blocker: boolean; partial: boolean }[];
  blockers: string[];
  counts: { error: number; warning: number; notice: number };
};

export type PublicCheckResult = {
  version: typeof PUBLIC_CHECK_VERSION;
  checkedAt: string;
  status: "ok" | "partial" | "unreadable";
  reason: Reason | null;
  page: {
    requestedUrl: string;
    finalUrl: string;
    httpStatus: number;
    ms: number;
    bytes: number;
    redirects: { url: string; status: number }[];
    title: string | null;
    metaDescription: string | null;
    h1: string[];
    lang: string | null;
    canonical: string | null;
    wordCount: number;
    pageType: string;
    jsShell: boolean;
  };
  site: { origin: string; https: boolean; httpRedirectsToHttps: boolean | null; robotsFound: boolean; sitemapFound: boolean };
  links: { internalTotal: number; sampled: number };
  checks: CheckOut[];
  score: ScoreOut;
  psi: { mobile: PsiOut | null; desktop: PsiOut | null } | null;
};

export type PsiRunner = (url: string, strategy: "mobile" | "desktop") => Promise<PsiResult | null>;

export class PublicCheckError extends Error {
  constructor(public code: "invalid_url" | "forbidden_target") {
    super(code);
  }
}

export type RunDeps = SafeDeps & {
  /** Thay hàm lấy trang (test). Mặc định safeFetch. */
  fetch?: SafeFetchFn;
  /** Quỹ thời gian cả lượt, mặc định 20 giây. */
  budgetMs?: number;
  now?: () => Date;
  /** Thay lời gọi PageSpeed (test). null: tắt PageSpeed. Mặc định: bật khi có PAGESPEED_API_KEY hoặc service account Google. */
  psi?: PsiRunner | null;
  /** Thời gian chờ mỗi lượt PageSpeed, mặc định 45 giây. */
  psiTimeoutMs?: number;
};

const BUDGET_MS = 20_000;
const PAGE_TIMEOUT = 8_000;
const SIDE_TIMEOUT = 5_000;
const LINK_SAMPLE = 15;
const LINK_PARALLEL = 5;
/** Không bắt đầu một yêu cầu khi quỹ còn ít hơn mức này. */
const MIN_LEFT = 500;
const PSI_TIMEOUT = 45_000;

/** Lời gọi PageSpeed thật. Nạp động để phần cổng công khai không nạp module database; record: false để không ghi api_usage. */
const defaultPsi: PsiRunner = async (url, strategy) =>
  (await import("../connectors/pagespeed")).runPageSpeed(url, strategy, undefined, { record: false });

/** Quá giờ hoặc lỗi thì trả null. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<null>((r) => (timer = setTimeout(() => r(null), ms)));
  return Promise.race([p.catch(() => null), t]).finally(() => clearTimeout(timer));
}

/** Lỗi của Google chỉ ghi log phía máy chủ, bỏ URL và khóa nếu có. */
const cleanErr = (e: unknown) =>
  String(e ?? "").replace(/https?:\/\/\S+/g, "<url>").replace(/key=[^&\s]+/gi, "key=<hidden>").slice(0, 160);

const psiOut = (r: PsiResult | null): PsiOut | null =>
  r ? { perfScore: r.perfScore, lcpMs: r.lcpMs, inpMs: r.inpMs, cls: r.cls, fieldData: r.fieldData } : null;

const stripSlash = (u: string) => u.replace(/\/$/, "");

/** Thêm https:// nếu thiếu, bỏ phần #... Ném PublicCheckError khi không dùng được. */
export function normalizeInput(raw: unknown): string {
  if (typeof raw !== "string") throw new PublicCheckError("invalid_url");
  const t = raw.trim();
  if (!t || t.length > 2000) throw new PublicCheckError("invalid_url");
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t.replace(/^\/+/, "")}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    throw new PublicCheckError("invalid_url");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new PublicCheckError("invalid_url");
  return normalizeUrl(u.toString(), u.toString()) ?? u.toString();
}

function cut(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return v.length > 300 ? v.slice(0, 300) : v;
  if (Array.isArray(v)) return v.slice(0, 10).map((x) => cut(x, depth + 1));
  if (v instanceof Map || v instanceof Set) return cut([...v], depth);
  if (v && typeof v === "object") {
    if (depth > 5) return null;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cut(x, depth + 1)]));
  }
  return v;
}

function reasonOf(r: FetchResult): Reason {
  switch (r.error) {
    case "timeout":
      return "timeout";
    case "dns":
      return "dns";
    case "too_many_redirects":
      return "too_many_redirects";
    default:
      // Gồm cả chuyển hướng tới địa chỉ nội bộ (forbidden_target ở một bước chuyển hướng)
      return "connect";
  }
}

export async function runPublicCheck(rawUrl: unknown, deps: RunDeps = {}): Promise<PublicCheckResult> {
  const started = Date.now();
  const deadline = started + (deps.budgetMs ?? BUDGET_MS);
  const left = () => deadline - Date.now();
  const get: SafeFetchFn = deps.fetch ?? safeFetch;
  const agent = env.publicCheckUserAgent;
  const fetchOpts = (timeoutMs: number, maxBytes?: number) => ({
    resolve: deps.resolve,
    dial: deps.dial,
    extraPorts: deps.extraPorts,
    userAgent: agent,
    timeoutMs: Math.max(1, Math.min(timeoutMs, left())),
    ...(maxBytes ? { maxBytes } : {}),
  });

  // 1. Chuẩn hóa và chặn địa chỉ nội bộ
  const requestedUrl = normalizeInput(rawUrl);
  const verdict = await checkTarget(requestedUrl, deps);
  if (verdict === "invalid_url" || verdict === "forbidden_target") throw new PublicCheckError(verdict);
  const reqOrigin = new URL(requestedUrl).origin;
  const host = new URL(requestedUrl).hostname;

  // PageSpeed: bắt đầu ngay khi địa chỉ được phép, chạy song song với phần đọc HTML
  const psiRun: PsiRunner | null = deps.psi === null ? null : deps.psi ?? (env.psiKey || features.google ? defaultPsi : null);
  const psiCall = (s: "mobile" | "desktop") =>
    withTimeout(psiRun!(requestedUrl, s), deps.psiTimeoutMs ?? PSI_TIMEOUT).then((r) => {
      if (!r) console.warn(`[public-check] psi ${s} host=${host} quá giờ hoặc lỗi`);
      else if (r.error) console.warn(`[public-check] psi ${s} host=${host} lỗi: ${cleanErr(r.error)}`);
      return r && !r.error ? r : null;
    });
  const psiPromise = psiRun ? Promise.all([psiCall("mobile"), psiCall("desktop")]) : null;

  // 2. robots.txt (tên miền không phân giải được thì các yêu cầu dưới đây đều thất bại ngay với lỗi dns)
  let robots: Robots = { found: false, status: 0, raw: "", groups: [], sitemaps: [] };
  const rr = await get(new URL("/robots.txt", reqOrigin).toString(), fetchOpts(SIDE_TIMEOUT, 200_000));
  // Không trả lời được thì chưa biết có robots.txt hay không: các phép kiểm robots ghi là chưa đo
  const robotsMeasured = rr.status > 0;
  if (rr.status === 200 && !/<html/i.test(rr.body.slice(0, 500))) {
    robots = { found: true, status: rr.status, raw: rr.body.slice(0, 100_000), ...parseRobots(rr.body) };
  } else robots = { ...robots, status: rr.status };

  // 3. robots có chặn trang này không
  let blockedAgent: "googlebot" | "tool" | null = null;
  if (robots.found) {
    if (!isAllowed(robots, "googlebot", requestedUrl)) blockedAgent = "googlebot";
    else if (!isAllowed(robots, agent, requestedUrl)) blockedAgent = "tool";
  }

  // 4 và 5: trang đích, bản http và sitemap chạy song song
  const pagePromise: Promise<FetchResult | null> = blockedAgent ? Promise.resolve(null) : get(requestedUrl, fetchOpts(PAGE_TIMEOUT));
  const httpsReq = requestedUrl.startsWith("https:");
  const httpVerPromise: Promise<FetchResult | null> = httpsReq
    ? get(reqOrigin.replace(/^https:/, "http:") + "/", fetchOpts(SIDE_TIMEOUT, 20_000))
    : Promise.resolve(null);
  let budgetHit = false;
  const sitemapPromise = (async () => {
    const sources: { url: string; status: number; urls: number; error?: string }[] = [];
    const candidates = robots.sitemaps.length ? robots.sitemaps.slice(0, 3) : [`${reqOrigin}/sitemap.xml`, `${reqOrigin}/sitemap_index.xml`];
    let allAnswered = true;
    for (const url of candidates) {
      if (left() < MIN_LEFT) {
        budgetHit = true;
        return { found: false, measured: false, sources };
      }
      const r = await get(url, fetchOpts(SIDE_TIMEOUT, 200_000));
      sources.push({ url, status: r.status, urls: 0, ...(r.error ? { error: r.error } : {}) });
      if (r.status === 200 && /<(urlset|sitemapindex)/i.test(r.body)) return { found: true, measured: true, sources };
      if (r.status === 0) allAnswered = false;
    }
    // Chỉ kết luận "không có sitemap" khi mọi địa chỉ đều trả lời; hết giờ hay lỗi kết nối thì coi là chưa đo được
    return { found: false, measured: allAnswered, sources };
  })();
  const pageRes = await pagePromise;

  // Kết quả trang đích
  let data: PageData | null = null;
  let reason: Reason | null = null;
  const ct = pageRes?.headers["content-type"] ?? "";
  if (blockedAgent || !pageRes) reason = "blocked_by_robots";
  else if (pageRes.status === 0) reason = reasonOf(pageRes);
  else if (pageRes.status !== 200) reason = "http_error";
  else {
    const isHtml = /text\/html|application\/xhtml/i.test(ct) || (!ct && /<html/i.test(pageRes.body.slice(0, 1000)));
    if (!isHtml) reason = "not_html";
    else data = parsePage(pageRes.body, pageRes.finalUrl);
  }
  const finalUrl = pageRes ? normalizeUrl(pageRes.finalUrl, requestedUrl) ?? pageRes.finalUrl : requestedUrl;
  const origin = new URL(finalUrl).origin;
  const https = origin.startsWith("https:");

  // 6. Lấy mẫu link nội bộ (chạy song song với phần sitemap còn dở)
  const internal: string[] = [];
  if (data) {
    const seen = new Set<string>([stripSlash(finalUrl), stripSlash(requestedUrl)]);
    for (const l of data.links) {
      if (!l.internal || SKIP_EXT.test(l.href)) continue;
      const key = stripSlash(l.href);
      if (seen.has(key)) continue;
      seen.add(key);
      internal.push(l.href);
    }
  }
  const sample = internal.slice(0, LINK_SAMPLE);
  const linkResults: { href: string; r: FetchResult }[] = [];
  let linksComplete = sample.length > 0;
  const linksPromise = (async () => {
    for (let i = 0; i < sample.length && linksComplete; i += LINK_PARALLEL) {
      if (left() < MIN_LEFT) {
        linksComplete = false;
        budgetHit = true;
        break;
      }
      const batch = sample.slice(i, i + LINK_PARALLEL);
      const rs = await Promise.all(batch.map((href) => get(href, fetchOpts(SIDE_TIMEOUT, 20_000))));
      rs.forEach((r, k) => linkResults.push({ href: batch[k], r }));
      // Link chậm vì hết quỹ thời gian thì không kết luận là link hỏng
      if (rs.some((r) => r.error === "timeout") && left() < MIN_LEFT) {
        linksComplete = false;
        budgetHit = true;
      }
    }
  })();
  const [httpVer, sm] = await Promise.all([httpVerPromise, sitemapPromise, linksPromise]);

  // Chờ PageSpeed sau khi phần HTML xong. Không đọc được trang thì không chờ (không chấm điểm trang này).
  const [psiMobile, psiDesktop] = psiPromise && data ? await psiPromise : [null, null];

  let httpRedirectsToHttps: boolean | null = null;
  if (https && httpsReq) httpRedirectsToHttps = !httpVer || httpVer.status === 0 ? null : httpVer.finalUrl.startsWith("https:");
  // Khách nhập http://: chính lượt lấy trang cho biết có chuyển sang https hay không
  else if (https && pageRes && pageRes.status > 0) httpRedirectsToHttps = true;

  // 7. Dựng dữ liệu crawl một trang
  const pageType = data ? classifyPage(finalUrl, data) : "other";
  const page: CrawledPage = {
    url: requestedUrl,
    finalUrl,
    status: pageRes?.status ?? 0,
    contentType: ct,
    depth: 0,
    redirects: pageRes?.redirects ?? [],
    ms: pageRes?.ms ?? 0,
    bytes: pageRes?.bytes ?? 0,
    xRobots: pageRes?.headers["x-robots-tag"] ?? null,
    error: pageRes?.error,
    data,
    pageType,
    value: PAGE_VALUE[pageType] ?? 1,
    inlinks: 0,
    inSitemap: false,
    blockedByRobots: Boolean(blockedAgent),
  };
  const crawl: CrawlResult = {
    origin,
    https,
    httpRedirectsToHttps,
    robots,
    sitemap: { found: sm.found, sources: sm.sources, urls: [], lastmod: new Map() },
    pages: new Map([[requestedUrl, page]]),
    rendered: false,
    jsShellDetected: Boolean(data?.jsShell),
    externalLinks: new Map(),
    truncated: false,
  };
  // Chỉ kết quả điện thoại vào ngữ cảnh chấm, giống tool nội bộ (Lighthouse mobile). Máy tính chỉ để hiển thị.
  const ctx: AuditContext = {
    crawl,
    project: { id: 0, domain: new URL(finalUrl).hostname, language_code: "vi", gsc_property: null, ga4_property: null },
    psi: psiMobile ? [{ ...psiMobile, url: requestedUrl }] : [],
    gscInspections: new Map(),
    ga4KeyEvents: null,
    backlinks: null,
    clusters: [],
    placedLinks: { total: 0, missing: 0 },
    priorityUrls: new Set(),
    titleSerp: new Map(),
    available: new Set(),
  };
  if (ctx.psi.some((r) => r.perfScore != null || r.lcpMs != null)) ctx.available.add("psi");

  // 8. Chạy các phép kiểm của registry
  const { issues, results } = runChecks(ctx, PUBLIC_CHECKS);
  const scope = new Map(PUBLIC_CHECKS.map((c) => [c.id, c.scope]));
  const detailsOf = new Map<string, Record<string, unknown>>();
  for (const i of issues) if (!detailsOf.has(i.check_id)) detailsOf.set(i.check_id, i.details ?? {});
  const out = new Map<string, CheckOut>();
  const scored = new Map<string, CheckResult>();
  const fetched = Boolean(pageRes) && !blockedAgent;
  // home_noindex của registry coi trang depth 0 là trang chủ: chỉ chạy khi trang được kiểm đúng là trang chủ
  const isHome = new URL(requestedUrl).pathname === "/";
  const put = (r: CheckResult, details: Record<string, unknown> | null) => {
    const def = DEF_OF.get(r.id)!;
    scored.set(r.id, r);
    out.set(r.id, {
      id: r.id, ran: r.ran, triggered: r.triggered, details: r.triggered ? details ?? {} : null,
      group: def.group, severity: def.severity, blocker: Boolean(def.blocker), ratio: r.ratio,
    });
  };
  for (const r of results) {
    let ran = r.ran;
    if (scope.get(r.id) === "page") {
      // Mẫu số bằng 0 (trang noindex, canonical sang trang khác, không đọc được HTML) nghĩa là không đo, không phải đạt
      if (r.applicable === 0 || !fetched) ran = false;
    } else {
      if (ROBOTS_IDS.has(r.id) && !robotsMeasured) ran = false;
      if ((r.id === "sitemap_missing" || r.id === "sitemap_not_in_robots") && !sm.measured) ran = false;
      if (r.id === "http_not_redirected" && httpRedirectsToHttps === null) ran = false;
      // Chưa lấy được trang thì chưa biết địa chỉ cuối cùng có dùng https hay không
      if (r.id === "https_missing" && !(pageRes && pageRes.status > 0)) ran = false;
      if (r.id === "about_contact_missing" && !data) ran = false;
      if (r.id === "home_noindex" && !(isHome && fetched && pageRes!.status > 0)) ran = false;
    }
    const triggered = ran && r.triggered;
    put({ ...r, ran, triggered, ratio: triggered ? r.ratio : 0 }, detailsOf.get(r.id) ?? null);
  }

  // 9. Các mã cổng tự tính
  const own = (id: string, ran: boolean, hit: Record<string, unknown> | null) => {
    const triggered = ran && Boolean(hit);
    put({ id, ran, triggered, affected: triggered ? 1 : 0, applicable: ran ? 1 : 0, ratio: triggered ? 1 : 0, affectedValue: triggered ? 1 : 0 }, hit);
  };
  own("blocked_by_robots", robotsMeasured, blockedAgent ? { agent: blockedAgent } : null);
  const canonical = data?.canonicals[0] ?? null;
  own("canonical_other", Boolean(data), canonical && stripSlash(canonical) !== stripSlash(finalUrl) ? { canonical } : null);
  const linksRan = linksComplete && linkResults.length > 0;
  const broken = linkResults.filter(({ r }) => r.status === 0 || r.status >= 400).map(({ href, r }) => ({ href, status: r.status }));
  const redirected = linkResults.filter(({ r }) => r.redirects.length > 0).map(({ href }) => href);
  own("broken_internal_link", linksRan, broken.length ? { broken, sampled: linkResults.length, total: internal.length } : null);
  own("link_to_redirect", linksRan, redirected.length ? { links: redirected, sampled: linkResults.length, total: internal.length } : null);

  for (const id of ALL_IDS) {
    if (!out.has(id)) put({ id, ran: false, triggered: false, affected: 0, applicable: 0, ratio: 0, affectedValue: 0 }, null);
  }
  const checks = ALL_IDS.map((id) => {
    const c = out.get(id)!;
    return { ...c, details: c.details ? (cut(c.details) as Record<string, unknown>) : null };
  });

  const status: PublicCheckResult["status"] = !data ? "unreadable" : data.jsShell || budgetHit ? "partial" : "ok";
  if (data) reason = data.jsShell ? "js_shell" : budgetHit ? "time_budget" : null;

  // 10. Điểm theo bộ chấm nội bộ, trên đúng 51 mã (kể cả mã chưa chạy)
  const s = computeScores(ALL_IDS.map((id) => scored.get(id)!), SCORE_DEFS);
  const total = status === "unreadable" ? null : s.score;
  const score: ScoreOut = {
    total,
    coverage: s.coverage,
    band: scoreBand(total).tone,
    groups: (Object.keys(GROUPS) as Group[]).map((g) => ({
      id: g, weight: s.groups[g].weight, score: s.groups[g].score, checksRun: s.groups[g].checksRun,
      checksTotal: s.groups[g].checksTotal, blocker: s.groups[g].blocker, partial: s.groups[g].partial,
    })),
    blockers: s.blockers,
    counts: s.counts,
  };

  return {
    version: PUBLIC_CHECK_VERSION,
    checkedAt: (deps.now?.() ?? new Date()).toISOString(),
    status,
    reason,
    page: {
      requestedUrl,
      finalUrl,
      httpStatus: pageRes?.status ?? 0,
      ms: pageRes?.ms ?? 0,
      bytes: pageRes?.bytes ?? 0,
      redirects: (pageRes?.redirects ?? []).slice(0, 10),
      title: data?.title?.slice(0, 300) ?? null,
      metaDescription: data?.metaDescription?.slice(0, 300) ?? null,
      h1: (data?.h1 ?? []).slice(0, 5).map((h) => h.slice(0, 300)),
      lang: data?.lang ?? null,
      canonical: canonical?.slice(0, 2000) ?? null,
      wordCount: data?.wordCount ?? 0,
      pageType,
      jsShell: Boolean(data?.jsShell),
    },
    site: { origin, https, httpRedirectsToHttps, robotsFound: robots.found, sitemapFound: sm.found },
    links: { internalTotal: internal.length, sampled: linkResults.length },
    checks,
    score,
    psi: psiRun ? { mobile: psiOut(psiMobile), desktop: psiOut(psiDesktop) } : null,
  };
}
