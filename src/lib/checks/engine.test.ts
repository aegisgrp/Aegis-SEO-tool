import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePage, classifyPage, normalizeText, PAGE_VALUE } from "../crawler/parse";
import { parseRobots, isAllowed } from "../crawler/robots";
import type { CrawledPage, CrawlResult } from "../crawler/crawl";
import { CHECKS, titlePixelWidth } from "./registry";
import { runChecks, computeScores } from "./engine";
import type { AuditContext } from "./types";

const ORIGIN = "https://example.com";

function page(path: string, html: string, extra: Partial<CrawledPage> = {}): CrawledPage {
  const url = ORIGIN + path;
  const data = parsePage(html, url);
  const pageType = classifyPage(url, data);
  return {
    url, finalUrl: url, status: 200, contentType: "text/html", depth: 1, redirects: [], ms: 200, bytes: html.length,
    xRobots: null, data, pageType, value: PAGE_VALUE[pageType], inlinks: 3, inSitemap: true, blockedByRobots: false, ...extra,
  };
}

function ctx(pages: CrawledPage[], robotsRaw = "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml"): AuditContext {
  const crawl: CrawlResult = {
    origin: ORIGIN, https: true, httpRedirectsToHttps: true,
    robots: { found: true, status: 200, raw: robotsRaw, ...parseRobots(robotsRaw) },
    sitemap: { found: true, sources: [], urls: pages.map((p) => p.url), lastmod: new Map() },
    pages: new Map(pages.map((p) => [p.url, p])), rendered: false, jsShellDetected: false, externalLinks: new Map(), truncated: false,
  };
  return {
    crawl, project: { id: 1, domain: ORIGIN, language_code: "vi", gsc_property: "x", ga4_property: "y" },
    psi: [], gscInspections: new Map(), ga4KeyEvents: null, backlinks: null, clusters: [], placedLinks: { total: 0, missing: 0 },
    priorityUrls: new Set(), titleSerp: new Map(), available: new Set(),
  };
}

const GOOD = (title: string, path = "/") => `<!doctype html><html lang="vi"><head>
<title>${title}</title><meta name="description" content="Mô tả đủ dài cho trang này, nêu lợi ích chính và lời kêu gọi hành động rõ ràng cho khách.">
<link rel="canonical" href="${ORIGIN}${path}"><meta name="viewport" content="width=device-width">
<meta property="og:title" content="x"><meta property="og:image" content="x.png">
<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC1234567"></script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[]}</script>
</head><body><main><h1>${title}</h1><h2>Phần một</h2><p>${"nội dung hữu ích ".repeat(200)}</p>
<a href="/gioi-thieu">Giới thiệu</a><a href="/lien-he">Liên hệ</a><a href="tel:0900">Gọi</a><form><input type="email"></form></main></body></html>`;

test("chuẩn hóa tiếng Việt về NFC", () => {
  const decomposed = "thành lập";
  assert.equal(normalizeText(decomposed), normalizeText("thành lập"));
});

test("robots.txt: quy tắc dài nhất thắng, allow thắng khi bằng nhau", () => {
  const r = parseRobots("User-agent: *\nDisallow: /admin\nAllow: /admin/public\n\nUser-agent: GPTBot\nDisallow: /");
  assert.equal(isAllowed(r, "Googlebot", "https://x.com/admin/a"), false);
  assert.equal(isAllowed(r, "Googlebot", "https://x.com/admin/public/a"), true);
  assert.equal(isAllowed(r, "GPTBot", "https://x.com/"), false);
  assert.equal(isAllowed(r, "Googlebot", "https://x.com/"), true);
});

test("trang chuẩn không dính lỗi hay cảnh báo cấp trang", () => {
  const p = page("/", GOOD("Dịch vụ thành lập công ty trọn gói tại TP.HCM"), { depth: 0 });
  const { issues } = runChecks(ctx([p]));
  const bad = issues.filter((i) => CHECKS.find((c) => c.id === i.check_id)!.severity !== "notice");
  assert.deepEqual(bad.map((i) => i.check_id), []);
});

test("trang chủ noindex là lỗi chặn: điểm tổng tối đa 60", () => {
  const html = GOOD("Dịch vụ thành lập công ty trọn gói tại TP.HCM").replace("<head>", '<head><meta name="robots" content="noindex">');
  const home = page("/", html, { depth: 0 });
  const others = Array.from({ length: 30 }, (_, i) => page(`/bai-viet/b${i}`, GOOD(`Bài viết số ${i} về thủ tục pháp lý doanh nghiệp`, `/bai-viet/b${i}`)));
  const { results } = runChecks(ctx([home, ...others]));
  const s = computeScores(results);
  assert.ok(s.blockers.includes("home_noindex"));
  assert.ok(s.score! <= 60, `điểm ${s.score}`);
  assert.ok(s.groups.crawl.score! <= 40);
});

test("lỗi ở trang giá trị cao bị phạt nặng hơn lỗi ở trang tag", () => {
  const mk = (bad: "service" | "tag") => {
    const pages = [
      page("/", GOOD("Trang chủ công ty luật uy tín tại Hà Nội"), { depth: 0 }),
      page("/dich-vu/a", (bad === "service" ? GOOD("", "/dich-vu/a").replace("<title></title>", "") : GOOD("Dịch vụ tư vấn luật doanh nghiệp chuyên sâu", "/dich-vu/a")), {}),
      page("/tag/x", (bad === "tag" ? GOOD("", "/tag/x").replace("<title></title>", "") : GOOD("Tag pháp lý doanh nghiệp tổng hợp bài viết", "/tag/x")), {}),
    ];
    return computeScores(runChecks(ctx(pages)).results).groups.onpage.score!;
  };
  assert.ok(mk("service") < mk("tag"));
});

test("title đo theo pixel", () => {
  assert.ok(titlePixelWidth("Ngắn") < 100);
  assert.ok(titlePixelWidth("Thủ tục thành lập công ty TNHH một thành viên mới nhất năm 2026 chi tiết từng bước") > 580);
});

test("nhóm thiếu nguồn dữ liệu ghi là chấm một phần, độ phủ dưới 100", () => {
  const p = page("/", GOOD("Dịch vụ thành lập công ty trọn gói tại TP.HCM"), { depth: 0 });
  const s = computeScores(runChecks(ctx([p])).results);
  assert.equal(s.groups.performance.partial, true);
  assert.ok(s.coverage < 100);
});
