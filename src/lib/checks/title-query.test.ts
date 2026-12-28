import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePage, classifyPage, PAGE_VALUE } from "../crawler/parse";
import { parseRobots } from "../crawler/robots";
import type { CrawledPage, CrawlResult } from "../crawler/crawl";
import { CHECKS } from "./registry";
import { runChecks } from "./engine";
import type { AuditContext } from "./types";
import { commonPhrases, evaluateTitle, matchQuery, pickTitlePages, type TitleSerp } from "./title-query";

// Ví dụ thật: bài của Integritas Vu Legal và kết quả Google cho câu hỏi đời thường về cùng chủ đề (28/12/2026)
const IVL_TITLE = "TÀI SẢN CHUNG HAY TÀI SẢN RIÊNG KHI LY HÔN: CHỨNG CỨ NÀO BẢO VỆ QUYỀN SỞ HỮU?";
const IVL_URL = "https://www.integritasvulegal.com/vi/insights/tai-san-chung-hay-tai-san-rieng-khi-ly-hon-chung-cu-nao-bao-ve-quyen-so-huu";
const QUERY = "cách chứng minh tài sản chung và riêng khi ly hôn";
const TOP: [string, string][] = [
  ["https://ai-hay.vn/lam-sao-de-chung-minh", "Làm sao để chứng minh tài sản là riêng trong hôn nhân?"],
  ["https://luatvietnam.vn/tai-san-nao", "Tài sản nào không phải chia khi ly hôn?"],
  ["https://thuvienphapluat.vn/tin-tuc/huong-dan", "Hướng dẫn xác định tài sản chung, tài sản riêng của vợ chồng khi ly hôn"],
  ["https://www.facebook.com/luatsunhathang/posts/1", "Tài sản mỗi người có trước khi kết hôn;"],
  ["https://luatphucgia.vn/cach-xac-dinh", "Cách xác định tài sản chung, tài sản riêng trong hôn nhân"],
  ["https://www.toaan.gov.vn/ShowProperty/TAND", "Về xác định tài sản chung, tài sản riêng của vợ chồng"],
  ["https://luatsuhcm.com/Bai-viet/cach-chung-minh", "Cách chứng minh tài sản riêng khi ly hôn như thế nào?"],
];
const serp = (items: [string, string][], query = QUERY): TitleSerp => ({
  query,
  source: "ai",
  fetchedAt: null,
  items: items.map(([url, title], i) => ({ rank: i + 1, url, domain: new URL(url).hostname, title })),
});

test("title kiểu tít báo: thiếu cụm người dùng gõ dù có đủ tên chủ đề", () => {
  const m = matchQuery(QUERY, IVL_TITLE);
  // "chứng cứ" không được tính là đã có "chứng minh"
  assert.deepEqual(m.missing, ["cách chứng minh"]);
  assert.ok(m.coverage < 0.8, `độ khớp ${m.coverage}`);
});

test("ví dụ IVL: không có trong top 10 và title lệch truy vấn thì bị báo, kèm cụm các title đứng đầu hay dùng", () => {
  const e = evaluateTitle(IVL_TITLE, IVL_URL, "https://integritasvulegal.com", serp(TOP));
  assert.equal(e.siteRank, null);
  assert.equal(e.off, true);
  assert.equal(e.top.length, 7);
  assert.ok(e.common.some((c) => c.phrase.includes("xác định")), JSON.stringify(e.common));
});

test("title đã viết theo truy vấn thì không báo, dù website chưa vào top 10", () => {
  const e = evaluateTitle("Cách chứng minh tài sản chung, tài sản riêng khi ly hôn | IVL", IVL_URL, "https://integritasvulegal.com", serp(TOP));
  assert.deepEqual(e.missing, []);
  assert.equal(e.off, false);
});

test("website đã có trong top 10 thì không báo title", () => {
  const e = evaluateTitle(IVL_TITLE, IVL_URL, "https://integritasvulegal.com", serp([...TOP.slice(0, 3), [IVL_URL, IVL_TITLE], ...TOP.slice(3)]));
  assert.equal(e.siteRank, 4);
  assert.equal(e.pageRank, 4);
  assert.equal(e.top.length, 7);
  assert.equal(e.off, false);
});

test("khớp truy vấn: đổi thứ tự từ, từ đệm của câu hỏi, viết liền, không dấu", () => {
  assert.equal(matchQuery("thủ tục ly hôn thuận tình", "Thuận tình ly hôn: hồ sơ và thủ tục mới nhất").coverage, 1);
  assert.equal(matchQuery("ly hôn đơn phương như thế nào", "Thủ tục ly hôn đơn phương").coverage, 1);
  assert.equal(matchQuery("luật sư ly hôn tphcm", "Luật sư tư vấn ly hôn tại TP.HCM").coverage, 1);
  assert.equal(matchQuery("luat su ly hon", "Dịch vụ luật sư ly hôn trọn gói").coverage, 1);
  assert.deepEqual(matchQuery("chi phí thành lập công ty", "Thành lập công ty trọn gói, phí từ 1 triệu").missing, ["chi phí"]);
  assert.deepEqual(matchQuery("luật sư ly hôn", "Luật sư hôn nhân và gia đình").missing, ["ly hôn"]);
  // Tiếng Anh so từng từ, số nhiều vẫn tính là khớp
  assert.equal(matchQuery("corporate lawyer vietnam", "Vietnam Corporate Law Firm | Lawyers for Foreign Investors").coverage, 1);
  assert.deepEqual(matchQuery("divorce lawyer cost", "Family Law Firm in Hanoi").missing, ["divorce lawyer cost"]);
});

test("cụm chung: mỗi tên miền tính một lần, bỏ cụm title mình đã có", () => {
  const c = commonPhrases(TOP.map((t) => t[1]), "Hướng dẫn xác định tài sản chung và riêng", true);
  assert.ok(!c.some((x) => x.phrase.includes("xác định")), JSON.stringify(c));
  assert.deepEqual(commonPhrases(["A b", "A b"], "x", true), []);
});

test("chọn trang để so title: bỏ trang chủ và trang danh mục, trang cùng ngôn ngữ project trước", () => {
  const mk = (url: string, pageType: string, lang: string, value = 1) => ({ url, pageType, lang, value, inlinks: 1, title: "t" });
  const picked = pickTitlePages([mk("/", "home", "vi", 3), mk("/en/a", "article", "en"), mk("/vi/a", "article", "vi"), mk("/vi/dv", "service", "vi", 3), mk("/tag/x", "tag", "vi")], "vi", 2);
  assert.deepEqual(picked.map((p) => p.url), ["/vi/dv", "/vi/a"]);
});

// ---------- qua bộ check ----------
const ORIGIN = "https://www.integritasvulegal.com";
function ctxFor(title: string, items: [string, string][] | null): AuditContext {
  const html = `<!doctype html><html lang="vi"><head><title>${title}</title><link rel="canonical" href="${IVL_URL}"></head><body><h1>${title}</h1><p>${"nội dung ".repeat(300)}</p></body></html>`;
  const data = parsePage(html, IVL_URL);
  const pageType = classifyPage(IVL_URL, data);
  const page: CrawledPage = {
    url: IVL_URL, finalUrl: IVL_URL, status: 200, contentType: "text/html", depth: 2, redirects: [], ms: 200, bytes: html.length,
    xRobots: null, data, pageType, value: PAGE_VALUE[pageType], inlinks: 3, inSitemap: true, blockedByRobots: false,
  };
  const robotsRaw = "User-agent: *\nAllow: /";
  const crawl: CrawlResult = {
    origin: ORIGIN, https: true, httpRedirectsToHttps: true,
    robots: { found: true, status: 200, raw: robotsRaw, ...parseRobots(robotsRaw) },
    sitemap: { found: true, sources: [], urls: [IVL_URL], lastmod: new Map() },
    pages: new Map([[IVL_URL, page]]), rendered: false, jsShellDetected: false, externalLinks: new Map(), truncated: false,
  };
  return {
    crawl, project: { id: 1, domain: ORIGIN, language_code: "vi", gsc_property: null, ga4_property: null },
    psi: [], gscInspections: new Map(), ga4KeyEvents: null, backlinks: null, clusters: [], placedLinks: { total: 0, missing: 0 },
    priorityUrls: new Set(), titleSerp: new Map(items ? [[IVL_URL, serp(items)]] : []), available: new Set(items ? ["serp" as const] : []),
  };
}
const only = CHECKS.filter((c) => c.id === "title_off_query");

test("check title_off_query: báo trang IVL kèm truy vấn, cụm thiếu và title đang đứng đầu", () => {
  const { issues, results } = runChecks(ctxFor(IVL_TITLE, TOP), only);
  assert.equal(results[0].triggered, true);
  assert.equal(results[0].ratio, 1);
  const d = issues[0].details as any;
  assert.equal(issues[0].page_url, IVL_URL);
  assert.equal(d.query, QUERY);
  assert.deepEqual(d.title_missing, ["cách chứng minh"]);
  assert.equal(d.top_titles.length, 5);
  assert.match(d.top_titles[0], /^#1 ai-hay\.vn: Làm sao/);
});

test("check title_off_query: title đã sửa thì hết báo; chưa có kết quả tìm kiếm thì ghi là chưa chạy", () => {
  const fixed = runChecks(ctxFor("Cách chứng minh tài sản chung, tài sản riêng khi ly hôn", TOP), only);
  assert.equal(fixed.results[0].ran, true);
  assert.equal(fixed.results[0].triggered, false);
  const none = runChecks(ctxFor(IVL_TITLE, null), only);
  assert.equal(none.results[0].ran, false);
  assert.equal(none.issues.length, 0);
});
