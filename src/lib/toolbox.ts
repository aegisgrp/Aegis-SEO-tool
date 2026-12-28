import { fetchUrl } from "./connectors/http";
import { runPageSpeed } from "./connectors/pagespeed";
import { parsePage, classifyPage, PAGE_VALUE, normalizeText } from "./crawler/parse";
import { fetchRobots, isAllowed, parseRobots, AI_BOTS } from "./crawler/robots";
import { loadSitemaps } from "./crawler/sitemap";
import type { CrawledPage, CrawlResult } from "./crawler/crawl";
import { CHECKS } from "./checks/registry";
import { runChecks } from "./checks/engine";
import type { AuditContext } from "./checks/types";

/** Kiểm một URL bằng toàn bộ check cấp trang của Audit. */
export async function checkSingleUrl(url: string) {
  const r = await fetchUrl(url);
  const isHtml = /html/i.test(r.headers["content-type"] ?? "") && r.status === 200;
  const data = isHtml ? parsePage(r.body, r.finalUrl) : null;
  const pageType = data ? classifyPage(r.finalUrl, data) : "other";
  const page: CrawledPage = {
    url: r.finalUrl,
    finalUrl: r.finalUrl,
    status: r.status,
    contentType: r.headers["content-type"] ?? "",
    depth: 0,
    redirects: r.redirects,
    ms: r.ms,
    bytes: r.bytes,
    xRobots: r.headers["x-robots-tag"] ?? null,
    error: r.error,
    data,
    pageType,
    value: PAGE_VALUE[pageType] ?? 1,
    inlinks: 1,
    inSitemap: false,
    blockedByRobots: false,
  };
  const crawl = {
    origin: new URL(r.finalUrl || url).origin,
    https: (r.finalUrl || url).startsWith("https:"),
    httpRedirectsToHttps: null,
    robots: { found: false, status: 0, raw: "", groups: [], sitemaps: [] },
    sitemap: { found: true, sources: [], urls: [], lastmod: new Map() },
    pages: new Map([[page.url, page]]),
    rendered: false,
    jsShellDetected: Boolean(data?.jsShell),
    externalLinks: new Map(),
    truncated: false,
  } satisfies CrawlResult;
  const ctx: AuditContext = {
    crawl,
    project: { id: 0, domain: crawl.origin, language_code: "vi", gsc_property: "-", ga4_property: "-" },
    psi: [],
    gscInspections: new Map(),
    ga4KeyEvents: null,
    backlinks: null,
    clusters: [],
    placedLinks: { total: 0, missing: 0 },
    priorityUrls: new Set(),
    titleSerp: new Map(),
    available: new Set(),
  };
  const pageChecks = CHECKS.filter((c) => c.scope === "page" && c.id !== "orphan_page");
  const { issues, results } = runChecks(ctx, pageChecks);
  return { fetch: r, data, pageType, issues, checked: results.filter((x) => x.ran).length };
}

export async function redirectChain(url: string) {
  const r = await fetchUrl(url, { maxBytes: 50000 });
  return { steps: [...r.redirects, { url: r.finalUrl, status: r.status }], ms: r.ms, error: r.error };
}

export async function robotsTest(siteOrRaw: string, testUrl: string, agent: string) {
  let raw = siteOrRaw;
  let found = true;
  if (/^https?:\/\//.test(siteOrRaw.trim())) {
    const r = await fetchRobots(new URL(siteOrRaw.trim()).origin);
    raw = r.raw;
    found = r.found;
  }
  const parsed = parseRobots(raw);
  const target = testUrl.startsWith("http") ? testUrl : `https://example.com${testUrl.startsWith("/") ? "" : "/"}${testUrl}`;
  const agents = [agent || "Googlebot", "Bingbot", ...AI_BOTS];
  return {
    found,
    raw,
    sitemaps: parsed.sitemaps,
    verdicts: agents.map((a) => ({ agent: a, allowed: isAllowed(parsed, a, target) })),
  };
}

export async function sitemapCheck(url: string) {
  const sm = await loadSitemaps([url], 5000);
  const sample = sm.urls.slice(0, 25);
  const statuses = await Promise.all(sample.map(async (u) => ({ ...(await fetchUrl(u, { method: "HEAD", timeoutMs: 10000 })), url: u })));
  return { sm, statuses: statuses.map((s) => ({ url: s.url, status: s.status, redirected: s.redirects.length > 0 })) };
}

/** Đếm mật độ cụm từ khóa (chuẩn hóa NFC, không phân biệt hoa thường). */
export function keywordDensity(text: string, keyword: string) {
  const t = normalizeText(text);
  const words = t.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w));
  const kw = normalizeText(keyword);
  const kwWords = kw.split(" ").length;
  let count = 0;
  let idx = t.indexOf(kw);
  while (kw && idx !== -1) {
    const before = idx === 0 || /[\s.,;:!?()"'“”]/.test(t[idx - 1]);
    const after = idx + kw.length >= t.length || /[\s.,;:!?()"'“”]/.test(t[idx + kw.length]);
    if (before && after) count++;
    idx = t.indexOf(kw, idx + kw.length);
  }
  const density = words.length ? (count * kwWords * 100) / words.length : 0;
  // top cụm 2 và 3 từ
  const grams = new Map<string, number>();
  for (const n of [2, 3]) {
    for (let i = 0; i + n <= words.length; i++) {
      const g = words.slice(i, i + n).join(" ");
      if (g.length > 5) grams.set(g, (grams.get(g) ?? 0) + 1);
    }
  }
  const top = [...grams].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 15);
  return { words: words.length, count, density, top };
}

export async function pageSpeedOne(url: string) {
  const [m, d] = await Promise.all([runPageSpeed(url, "mobile"), runPageSpeed(url, "desktop")]);
  return { mobile: m, desktop: d };
}

/** Tách JSON-LD và kiểm các trường bắt buộc phổ biến. */
export async function schemaInspect(urlOrJson: string) {
  let blocks: string[] = [];
  if (/^https?:\/\//.test(urlOrJson.trim())) {
    const r = await fetchUrl(urlOrJson.trim());
    const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(r.body))) blocks.push(m[1]);
  } else blocks = [urlOrJson];
  const REQUIRED: Record<string, string[]> = {
    Organization: ["name", "url"],
    LocalBusiness: ["name", "address"],
    LegalService: ["name", "address"],
    Article: ["headline", "author", "datePublished"],
    BlogPosting: ["headline", "author", "datePublished"],
    NewsArticle: ["headline", "author", "datePublished"],
    FAQPage: ["mainEntity"],
    BreadcrumbList: ["itemListElement"],
    Service: ["name", "provider"],
    Product: ["name"],
    Person: ["name"],
    WebSite: ["name", "url"],
  };
  return blocks.map((b) => {
    try {
      const j = JSON.parse(b);
      const items: any[] = [];
      const walk = (n: any) => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) return n.forEach(walk);
        if (n["@graph"]) walk(n["@graph"]);
        if (n["@type"]) items.push(n);
      };
      walk(j);
      return {
        ok: true,
        items: items.map((it) => {
          const types = Array.isArray(it["@type"]) ? it["@type"] : [it["@type"]];
          const missing = types.flatMap((t: string) => (REQUIRED[t] ?? []).filter((f) => it[f] == null));
          return { type: types.join(", "), missing };
        }),
      };
    } catch (e: any) {
      return { ok: false, error: e.message, items: [] };
    }
  });
}

/** Mẫu JSON-LD cho các loại trang hay dùng. */
export function schemaTemplate(kind: string, f: Record<string, string>) {
  const base = { "@context": "https://schema.org" };
  switch (kind) {
    case "LegalService":
    case "LocalBusiness":
      return { ...base, "@type": kind, name: f.name, url: f.url, telephone: f.phone, address: { "@type": "PostalAddress", streetAddress: f.address, addressLocality: f.city, addressCountry: f.country || "VN" } };
    case "Article":
      return { ...base, "@type": "Article", headline: f.name, author: { "@type": "Person", name: f.author }, datePublished: f.date || new Date().toISOString().slice(0, 10), publisher: { "@type": "Organization", name: f.org } };
    case "FAQPage":
      return {
        ...base,
        "@type": "FAQPage",
        mainEntity: (f.faq || "").split("\n").filter((l) => l.includes("|")).map((l) => {
          const [q, a] = l.split("|");
          return { "@type": "Question", name: q.trim(), acceptedAnswer: { "@type": "Answer", text: a.trim() } };
        }),
      };
    case "BreadcrumbList":
      return {
        ...base,
        "@type": "BreadcrumbList",
        itemListElement: (f.crumbs || "").split("\n").filter((l) => l.includes("|")).map((l, i) => {
          const [name, item] = l.split("|");
          return { "@type": "ListItem", position: i + 1, name: name.trim(), item: item.trim() };
        }),
      };
    default:
      return { ...base, "@type": "Organization", name: f.name, url: f.url, logo: f.logo };
  }
}
