import { env } from "../env";
import { fetchUrl, sleep, type FetchResult } from "../connectors/http";
import { parsePage, classifyPage, normalizeUrl, sameSite, PAGE_VALUE, type PageData } from "./parse";
import { fetchRobots, isAllowed, type Robots } from "./robots";
import { loadSitemaps, type SitemapResult } from "./sitemap";
import { renderPage, playwrightAvailable } from "./render";

export type CrawledPage = {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  depth: number;
  redirects: { url: string; status: number }[];
  ms: number;
  bytes: number;
  xRobots: string | null;
  error?: string;
  data: PageData | null;
  pageType: string;
  value: number;
  inlinks: number;
  inSitemap: boolean;
  blockedByRobots: boolean;
};

export type CrawlResult = {
  origin: string;
  https: boolean;
  httpRedirectsToHttps: boolean | null;
  robots: Robots;
  sitemap: SitemapResult;
  pages: Map<string, CrawledPage>;
  rendered: boolean;
  jsShellDetected: boolean;
  externalLinks: Map<string, { status: number; from: string[] }>;
  truncated: boolean;
};

/** Đuôi file không phải trang HTML: bỏ qua khi crawl và khi lấy mẫu link. */
export const SKIP_EXT = /\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|rar|mp4|mp3|avi|mov|doc|docx|xls|xlsx|ppt|pptx|css|js|json|xml|txt|woff2?|ttf|eot)(\?|$)/i;

export type CrawlOptions = {
  domain: string;
  maxPages: number;
  rps: number;
  renderJs: "auto" | "never" | "always";
  device: string;
  onProgress?: (msg: string) => Promise<void> | void;
  checkExternal?: number; // số link ngoài kiểm tra trạng thái
};

export async function crawlSite(opts: CrawlOptions): Promise<CrawlResult> {
  const start = opts.domain.startsWith("http") ? opts.domain : `https://${opts.domain}`;
  // Xác định origin thật (theo redirect của trang chủ)
  const home = await fetchUrl(start);
  const origin = new URL(home.finalUrl || start).origin;
  const https = origin.startsWith("https:");

  let httpRedirectsToHttps: boolean | null = null;
  if (https) {
    const httpVer = await fetchUrl(origin.replace(/^https:/, "http:") + "/", { timeoutMs: 15000 });
    httpRedirectsToHttps = httpVer.status === 0 ? null : httpVer.finalUrl.startsWith("https:");
  }

  await opts.onProgress?.("Đọc robots.txt và sitemap");
  const robots = await fetchRobots(origin);
  const smCandidates = robots.sitemaps.length ? robots.sitemaps : [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];
  const sitemap = await loadSitemaps(smCandidates, Math.max(opts.maxPages * 4, 2000));
  const sitemapSet = new Set(sitemap.urls);

  let render = opts.renderJs === "always";
  const pwOk = render || opts.renderJs === "auto" ? await playwrightAvailable() : false;
  if (render && !pwOk) render = false;

  const pages = new Map<string, CrawledPage>();
  const inlinkCount = new Map<string, number>();
  const queue: { url: string; depth: number }[] = [{ url: normalizeUrl(origin + "/", origin)!, depth: 0 }];
  const queued = new Set(queue.map((q) => q.url));
  // URL trong sitemap vào hàng đợi sau cùng (để phát hiện trang mồ côi)
  const sitemapQueue = sitemap.urls.filter((u) => sameSite(u, origin));

  const delay = 1000 / Math.max(0.2, opts.rps);
  let jsShellDetected = false;
  let truncated = false;

  async function processOne(url: string, depth: number) {
    const allowed = isAllowed(robots, env.userAgent, url) && isAllowed(robots, "googlebot", url);
    if (!allowed) {
      pages.set(url, {
        url, finalUrl: url, status: 0, contentType: "", depth, redirects: [], ms: 0, bytes: 0, xRobots: null,
        data: null, pageType: "other", value: 1, inlinks: 0, inSitemap: sitemapSet.has(url), blockedByRobots: true,
      });
      return;
    }
    let r: FetchResult = await fetchUrl(url);
    let data: PageData | null = null;
    const ct = r.headers["content-type"] ?? "";
    const isHtml = /text\/html|application\/xhtml/i.test(ct) || (!ct && /<html/i.test(r.body.slice(0, 1000)));
    if (r.status === 200 && isHtml) {
      data = parsePage(r.body, r.finalUrl);
      if (data.jsShell) {
        jsShellDetected = true;
        if (opts.renderJs === "auto" && pwOk) render = true;
      }
      if (render) {
        const rr = await renderPage(r.finalUrl, env.userAgent, opts.device !== "desktop");
        if (rr && rr.status === 200) data = parsePage(rr.html, rr.finalUrl);
      }
    }
    const finalNorm = normalizeUrl(r.finalUrl, url) ?? url;
    const pageType = data ? classifyPage(finalNorm, data) : "other";
    pages.set(url, {
      url,
      finalUrl: finalNorm,
      status: r.status,
      contentType: ct,
      depth,
      redirects: r.redirects,
      ms: r.ms,
      bytes: r.bytes,
      xRobots: r.headers["x-robots-tag"] ?? null,
      error: r.error,
      data,
      pageType,
      value: PAGE_VALUE[pageType] ?? 1,
      inlinks: 0,
      inSitemap: sitemapSet.has(url),
      blockedByRobots: false,
    });
    // redirect nội bộ: crawl đích
    if (r.redirects.length && sameSite(finalNorm, origin) && !queued.has(finalNorm)) {
      queued.add(finalNorm);
      queue.unshift({ url: finalNorm, depth });
    }
    if (!data) return;
    const robotsMeta = (data.metaRobots ?? "") + "," + (r.headers["x-robots-tag"] ?? "");
    if (/nofollow/i.test(robotsMeta)) return;
    for (const l of data.links) {
      if (!l.internal || SKIP_EXT.test(l.href)) continue;
      inlinkCount.set(l.href, (inlinkCount.get(l.href) ?? 0) + 1);
      if (!queued.has(l.href)) {
        queued.add(l.href);
        queue.push({ url: l.href, depth: depth + 1 });
      }
    }
  }

  while (pages.size < opts.maxPages) {
    let next = queue.shift();
    if (!next) {
      const sm = sitemapQueue.shift();
      if (!sm) break;
      if (queued.has(sm)) continue;
      queued.add(sm);
      next = { url: sm, depth: 99 }; // 99 = chỉ tìm thấy qua sitemap
    }
    if (pages.has(next.url)) continue;
    await processOne(next.url, next.depth);
    if (pages.size % 10 === 0) await opts.onProgress?.(`Đã crawl ${pages.size} trang`);
    await sleep(delay);
  }
  if (queue.length || sitemapQueue.some((u) => !queued.has(u))) truncated = true;

  for (const [u, p] of pages) p.inlinks = inlinkCount.get(u) ?? 0;

  // Kiểm tra mẫu link ngoài
  const externalLinks = new Map<string, { status: number; from: string[] }>();
  const ext = new Map<string, string[]>();
  for (const p of pages.values()) for (const l of p.data?.links ?? []) if (!l.internal) ext.set(l.href, [...(ext.get(l.href) ?? []), p.url].slice(0, 5));
  const sample = [...ext.keys()].filter((u) => !/facebook|twitter|x\.com|linkedin|instagram|youtube|tiktok|zalo|google\.com\/maps/i.test(u)).slice(0, opts.checkExternal ?? 100);
  if (sample.length) await opts.onProgress?.(`Kiểm tra ${sample.length} link ngoài`);
  for (let i = 0; i < sample.length; i += 8) {
    const batch = sample.slice(i, i + 8);
    const res = await Promise.all(batch.map((u) => fetchUrl(u, { timeoutMs: 12000, maxBytes: 20000 })));
    res.forEach((r, k) => externalLinks.set(batch[k], { status: r.status, from: ext.get(batch[k])! }));
  }

  return { origin, https, httpRedirectsToHttps, robots, sitemap, pages, rendered: render, jsShellDetected, externalLinks, truncated };
}
