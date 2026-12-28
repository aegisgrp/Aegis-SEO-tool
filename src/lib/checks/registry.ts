import type { CrawledPage } from "../crawler/crawl";
import { AI_BOTS, isAllowed } from "../crawler/robots";
import type { AuditContext, CheckDef, PageHit } from "./types";
import { evaluateTitle, titleIssueDetails } from "./title-query";

// ---------- helpers ----------
const stripSlash = (u: string) => u.replace(/\/$/, "");

export function robotsDirectives(p: CrawledPage): string {
  return `${p.data?.metaRobots ?? ""},${p.xRobots ?? ""}`.toLowerCase();
}

export function isHtml(p: CrawledPage): boolean {
  return p.status === 200 && p.data !== null;
}

export function isIndexable(p: CrawledPage): boolean {
  if (!isHtml(p) || p.blockedByRobots) return false;
  if (/noindex|none/.test(robotsDirectives(p))) return false;
  const c = p.data!.canonicals[0];
  if (c && stripSlash(c) !== stripSlash(p.finalUrl)) return false;
  return true;
}

/** Ước tính độ rộng pixel title trên Google (font Arial 20px). */
export function titlePixelWidth(t: string): number {
  let w = 0;
  for (const ch of t.normalize("NFC")) {
    if (/[ilj.,:;'|!]/.test(ch)) w += 5;
    else if (/[mwMW]/.test(ch)) w += 15;
    else if (/[A-ZĐ]/.test(ch)) w += 12;
    else if (ch === " ") w += 5;
    else w += 9.5;
  }
  return Math.round(w);
}

function groupBy<T>(items: T[], key: (t: T) => string | null | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!k) continue;
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  return m;
}

const pagesOf = (ctx: AuditContext) => [...ctx.crawl.pages.values()];
const indexable = (ctx: AuditContext) => pagesOf(ctx).filter(isIndexable);

const GENERIC_ANCHORS = /^(xem thêm|xem tiếp|chi tiết|tại đây|click here|here|read more|more|learn more|đọc thêm|xem chi tiết|link|liên kết|nhấn vào đây|bấm vào đây)$/i;
const VALID_HREFLANG = /^(x-default|[a-z]{2,3}(-[A-Za-z]{2}|-[A-Za-z]{4}|-\d{3})?)$/;

// ---------- registry ----------
export const CHECKS: CheckDef[] = [
  // ===== Thu thập và lập chỉ mục =====
  {
    id: "robots_blocks_all", group: "crawl", severity: "error", blocker: true, effort: "S", scope: "site",
    title: "robots.txt chặn Googlebot khỏi toàn bộ site",
    why: "Google không được phép đọc trang nào, nên site gần như không thể xếp hạng.",
    fix: "Sửa robots.txt: bỏ dòng `Disallow: /` trong nhóm `User-agent: *` hoặc `User-agent: Googlebot`. Thường gặp khi site vừa chuyển từ môi trường thử nghiệm.",
    test: (ctx) => (ctx.crawl.robots.found && !isAllowed(ctx.crawl.robots, "googlebot", ctx.crawl.origin + "/") ? { details: {} } : null),
  },
  {
    id: "home_noindex", group: "crawl", severity: "error", blocker: true, effort: "S", scope: "site",
    title: "Trang chủ bị noindex hoặc lỗi",
    why: "Trang chủ là trang có giá trị nhất. Nếu bị noindex hoặc không trả về 200, Google sẽ bỏ nó khỏi kết quả.",
    fix: "Bỏ thẻ `<meta name=\"robots\" content=\"noindex\">` hoặc header `X-Robots-Tag: noindex` ở trang chủ; kiểm tra plugin SEO (Yoast/RankMath: Settings > Reading > Discourage search engines).",
    test: (ctx) => {
      const home = pagesOf(ctx).find((p) => p.pageType === "home" || p.depth === 0);
      if (!home) return { details: { reason: "không tải được trang chủ" } };
      if (home.status !== 200) return { details: { status: home.status } };
      return /noindex|none/.test(robotsDirectives(home)) ? { details: { robots: robotsDirectives(home) } } : null;
    },
  },
  {
    id: "http_4xx", group: "crawl", severity: "error", effort: "S", scope: "page", applies: "all",
    title: "Trang trả về lỗi 4xx",
    why: "Link trỏ tới trang lỗi làm lãng phí lượt crawl và mất giá trị liên kết.",
    fix: "Khôi phục trang, hoặc redirect 301 sang trang thay thế gần nhất, rồi sửa link nội bộ trỏ tới URL này.",
    test: (p) => (p.status >= 400 && p.status < 500 ? { status: p.status } : null),
  },
  {
    id: "http_5xx", group: "crawl", severity: "error", effort: "M", scope: "page", applies: "all",
    title: "Trang lỗi máy chủ (5xx) hoặc không phản hồi",
    why: "Lỗi máy chủ lặp lại khiến Google giảm tần suất crawl và có thể bỏ trang khỏi chỉ mục.",
    fix: "Kiểm tra log máy chủ, hosting, plugin gây lỗi; tăng timeout hoặc tài nguyên máy chủ.",
    test: (p) => (p.status >= 500 || (p.status === 0 && !p.blockedByRobots) ? { status: p.status, error: p.error } : null),
  },
  {
    id: "redirect_chain", group: "crawl", severity: "warning", effort: "S", scope: "page", applies: "all",
    title: "Chuỗi redirect nhiều bước",
    why: "Mỗi bước redirect làm chậm trang và có thể mất một phần giá trị liên kết.",
    fix: "Cho URL gốc redirect thẳng tới đích cuối cùng trong 1 bước, và sửa link nội bộ trỏ thẳng tới URL đích.",
    test: (p) => (p.redirects.length > 1 ? { chain: p.redirects.map((r) => `${r.status} ${r.url}`), final: p.finalUrl } : null),
  },
  {
    id: "redirect_302", group: "crawl", severity: "notice", effort: "S", scope: "page", applies: "all",
    title: "Redirect tạm thời (302/307)",
    why: "Redirect tạm thời báo Google giữ URL cũ trong chỉ mục.",
    fix: "Nếu chuyển hướng là vĩnh viễn, đổi sang 301 hoặc 308.",
    test: (p) => (p.redirects.some((r) => r.status === 302 || r.status === 307) ? { chain: p.redirects } : null),
  },
  {
    id: "noindex_in_sitemap", group: "crawl", severity: "error", effort: "S", scope: "page", applies: "html",
    title: "Trang noindex nhưng nằm trong sitemap",
    why: "Tín hiệu mâu thuẫn: sitemap nói hãy index, thẻ robots nói đừng index.",
    fix: "Quyết định trang có cần index không: cần thì bỏ noindex, không cần thì bỏ khỏi sitemap.",
    test: (p) => (p.inSitemap && /noindex|none/.test(robotsDirectives(p)) ? { robots: robotsDirectives(p) } : null),
  },
  {
    id: "noindex_page", group: "crawl", severity: "notice", effort: "S", scope: "page", applies: "html",
    title: "Trang có noindex",
    why: "Để biết: trang sẽ không xuất hiện trên Google. Đúng với trang cảm ơn, tìm kiếm nội bộ; sai nếu là trang dịch vụ hoặc bài viết.",
    fix: "Rà danh sách, bỏ noindex ở những trang cần xếp hạng.",
    test: (p) => (/noindex|none/.test(robotsDirectives(p)) ? { robots: robotsDirectives(p) } : null),
  },
  {
    id: "blocked_in_sitemap", group: "crawl", severity: "warning", effort: "S", scope: "page", applies: "all",
    title: "URL trong sitemap bị robots.txt chặn",
    why: "Google được mời crawl một URL nhưng lại không được phép đọc nó.",
    fix: "Bỏ URL khỏi sitemap hoặc gỡ quy tắc Disallow tương ứng.",
    test: (p) => (p.blockedByRobots && p.inSitemap ? {} : null),
  },
  {
    id: "sitemap_non200", group: "crawl", severity: "warning", effort: "S", scope: "page", applies: "all",
    title: "URL trong sitemap không trả về 200",
    why: "Sitemap chỉ nên chứa URL cuối cùng, trả 200 và cần index. URL lỗi hoặc redirect làm Google mất niềm tin vào sitemap.",
    fix: "Tạo lại sitemap chỉ với URL canonical, trả về 200.",
    test: (p) => (p.inSitemap && !p.blockedByRobots && (p.status !== 200 || p.redirects.length > 0) ? { status: p.status, final: p.finalUrl } : null),
  },
  {
    id: "canonical_missing", group: "crawl", severity: "warning", effort: "S", scope: "page", applies: "html",
    title: "Thiếu thẻ canonical",
    why: "Không có canonical, Google tự chọn phiên bản URL (có tham số, có hoặc không có dấu /), dễ gây trùng lặp.",
    fix: "Thêm `<link rel=\"canonical\" href=\"URL-chuẩn\">` tự trỏ về chính nó trên mọi trang cần index.",
    test: (p) => (!/noindex/.test(robotsDirectives(p)) && p.data!.canonicals.length === 0 ? {} : null),
  },
  {
    id: "canonical_multiple", group: "crawl", severity: "error", effort: "S", scope: "page", applies: "html",
    title: "Nhiều thẻ canonical khác nhau",
    why: "Khi có nhiều canonical mâu thuẫn, Google bỏ qua tất cả.",
    fix: "Chỉ giữ một thẻ canonical (thường do theme và plugin SEO cùng chèn).",
    test: (p) => (new Set(p.data!.canonicals.map(stripSlash)).size > 1 ? { canonicals: p.data!.canonicals } : null),
  },
  {
    id: "canonical_broken", group: "crawl", severity: "error", effort: "S", scope: "site", applies: "html",
    title: "Canonical trỏ tới trang lỗi hoặc redirect",
    why: "Canonical phải trỏ tới URL trả 200. Trỏ sai làm trang mất khả năng xếp hạng.",
    fix: "Sửa canonical trỏ tới URL cuối cùng, trả về 200.",
    test: (ctx) => {
      const hits: PageHit[] = [];
      for (const p of pagesOf(ctx).filter(isHtml)) {
        const c = p.data!.canonicals[0];
        if (!c || stripSlash(c) === stripSlash(p.finalUrl)) continue;
        const target = ctx.crawl.pages.get(c) ?? ctx.crawl.pages.get(c + "/") ?? ctx.crawl.pages.get(stripSlash(c));
        if (target && (target.status !== 200 || target.redirects.length)) hits.push({ url: p.url, details: { canonical: c, status: target.status } });
      }
      return hits.length ? { pages: hits } : null;
    },
  },
  {
    id: "robots_missing", group: "crawl", severity: "warning", effort: "S", scope: "site",
    title: "Không có robots.txt",
    why: "robots.txt giúp khai báo sitemap và chặn các khu vực không cần crawl (giỏ hàng, tìm kiếm nội bộ).",
    fix: "Tạo /robots.txt với tối thiểu `User-agent: *`, `Allow: /` và dòng `Sitemap: https://domain/sitemap.xml`.",
    test: (ctx) => (!ctx.crawl.robots.found ? { details: { status: ctx.crawl.robots.status } } : null),
  },
  {
    id: "sitemap_missing", group: "crawl", severity: "warning", effort: "S", scope: "site",
    title: "Không tìm thấy XML sitemap",
    why: "Sitemap giúp Google phát hiện trang mới nhanh hơn, đặc biệt với site có nhiều bài viết.",
    fix: "Tạo sitemap (WordPress: Yoast/RankMath tự tạo), khai báo trong robots.txt và gửi trong Search Console.",
    test: (ctx) => (!ctx.crawl.sitemap.found ? { details: { tried: ctx.crawl.sitemap.sources.map((s) => `${s.url} (${s.status})`) } } : null),
  },
  {
    id: "sitemap_not_in_robots", group: "crawl", severity: "notice", effort: "S", scope: "site",
    title: "robots.txt chưa khai báo sitemap",
    why: "Khai báo sitemap trong robots.txt giúp mọi công cụ tìm kiếm tìm thấy nó.",
    fix: "Thêm dòng `Sitemap: https://domain/sitemap.xml` vào robots.txt.",
    test: (ctx) => (ctx.crawl.robots.found && ctx.crawl.sitemap.found && ctx.crawl.robots.sitemaps.length === 0 ? { details: {} } : null),
  },
  {
    id: "ai_bots_blocked", group: "crawl", severity: "notice", effort: "S", scope: "site",
    title: "robots.txt chặn bot AI",
    why: "Bot của ChatGPT, Claude, Perplexity bị chặn thì site khó được trích dẫn trong câu trả lời AI. Có thể là chủ đích, cần xác nhận với khách.",
    fix: "Nếu muốn xuất hiện trong AI Search, cho phép các bot tìm kiếm (OAI-SearchBot, Claude-SearchBot, PerplexityBot).",
    test: (ctx) => {
      if (!ctx.crawl.robots.found) return null;
      const blocked = AI_BOTS.filter((b) => !isAllowed(ctx.crawl.robots, b, ctx.crawl.origin + "/"));
      return blocked.length ? { details: { blocked } } : null;
    },
  },
  {
    id: "gsc_not_indexed", group: "crawl", severity: "warning", effort: "M", scope: "site", needs: "gsc",
    title: "Trang quan trọng chưa được Google index",
    why: "Search Console báo trang crawl được nhưng chưa nằm trong chỉ mục, nên không thể có thứ hạng.",
    fix: "Xem lý do trong URL Inspection (trùng lặp, chất lượng thấp, chưa crawl). Tăng link nội bộ tới trang, cải thiện nội dung, rồi yêu cầu lập chỉ mục.",
    test: (ctx) => {
      if (!ctx.gscInspections.size) return null;
      const hits: PageHit[] = [];
      for (const [url, r] of ctx.gscInspections) if (r.verdict && r.verdict !== "PASS") hits.push({ url, details: { coverage: r.coverageState } });
      return hits.length ? { pages: hits, ratio: hits.length / ctx.gscInspections.size } : null;
    },
  },

  // ===== On-page =====
  {
    id: "title_missing", group: "onpage", severity: "error", effort: "S", scope: "page", applies: "indexable",
    title: "Thiếu thẻ title",
    why: "Title là yếu tố on-page quan trọng nhất và là dòng tiêu đề hiển thị trên Google.",
    fix: "Viết title riêng cho từng trang, chứa từ khóa chính, 50 đến 60 ký tự.",
    test: (p) => (!p.data!.title ? {} : null),
  },
  {
    id: "title_too_long", group: "onpage", severity: "warning", effort: "S", scope: "page", applies: "indexable",
    title: "Title quá dài, bị cắt trên Google",
    why: "Google cắt title rộng quá khoảng 580 pixel, phần quan trọng ở cuối sẽ bị mất.",
    fix: "Rút title còn 50 đến 60 ký tự, đưa từ khóa chính lên đầu.",
    test: (p) => {
      const t = p.data!.title;
      if (!t) return null;
      const w = titlePixelWidth(t);
      return w > 580 || t.length > 65 ? { length: t.length, pixels: w, title: t } : null;
    },
  },
  {
    id: "title_too_short", group: "onpage", severity: "warning", effort: "S", scope: "page", applies: "indexable",
    title: "Title quá ngắn",
    why: "Title dưới 30 ký tự thường bỏ phí chỗ để đưa từ khóa và lợi ích vào.",
    fix: "Mở rộng title: từ khóa chính + điểm khác biệt hoặc thương hiệu.",
    test: (p) => (p.data!.title && p.data!.title.length < 30 ? { length: p.data!.title.length, title: p.data!.title } : null),
  },
  {
    id: "title_duplicate", group: "onpage", severity: "warning", effort: "S", scope: "site", applies: "indexable",
    title: "Title trùng nhau giữa nhiều trang",
    why: "Title trùng khiến Google khó phân biệt trang nào phù hợp với truy vấn nào, các trang tự cạnh tranh nhau.",
    fix: "Viết title riêng cho từng trang theo từ khóa mà trang đó nhắm tới.",
    test: (ctx) => {
      const hits: PageHit[] = [];
      for (const [t, ps] of groupBy(indexable(ctx), (p) => p.data!.title?.toLowerCase().trim())) {
        if (ps.length > 1) for (const p of ps) hits.push({ url: p.url, details: { title: t, count: ps.length } });
      }
      return hits.length ? { pages: hits } : null;
    },
  },
  {
    id: "title_off_query", group: "onpage", severity: "warning", effort: "S", scope: "site", applies: "indexable", needs: "serp",
    title: "Title chưa khớp cách người dùng tìm kiếm",
    why: "Tìm chủ đề của trang theo cách nói thông thường thì website không có trong 10 kết quả đầu, và title thiếu phần chính của truy vấn đó. Trang chỉ hiện khi gõ gần đúng nguyên văn title thì rất ít người tìm thấy.",
    fix: "Viết lại title theo truy vấn người dùng hay gõ: đặt cụm truy vấn ở đầu, tham khảo cách đặt title của các kết quả đang đứng đầu (ghi trong chi tiết từng trang), dài 50 đến 60 ký tự. Sửa H1 và đoạn mở đầu cho khớp với title mới.",
    test: (ctx) => {
      const hits: PageHit[] = [];
      let checked = 0;
      for (const [url, serp] of ctx.titleSerp) {
        const p = ctx.crawl.pages.get(url);
        if (!p || !isIndexable(p) || !p.data!.title) continue;
        checked++;
        const e = evaluateTitle(p.data!.title, p.finalUrl, ctx.crawl.origin, serp);
        if (e.off) hits.push({ url, details: titleIssueDetails(serp, e) });
      }
      return hits.length ? { pages: hits, ratio: hits.length / checked } : null;
    },
  },
  {
    id: "meta_desc_missing", group: "onpage", severity: "warning", effort: "S", scope: "page", applies: "indexable",
    title: "Thiếu meta description",
    why: "Không có mô tả, Google tự trích đoạn văn bất kỳ, thường kém hấp dẫn và làm giảm tỷ lệ nhấp.",
    fix: "Viết meta description 120 đến 160 ký tự, nêu lợi ích và lời kêu gọi hành động.",
    test: (p) => (!p.data!.metaDescription ? {} : null),
  },
  {
    id: "meta_desc_too_long", group: "onpage", severity: "notice", effort: "S", scope: "page", applies: "indexable",
    title: "Meta description dài quá 160 ký tự",
    why: "Phần vượt quá sẽ bị cắt trên kết quả tìm kiếm.",
    fix: "Rút gọn còn tối đa 160 ký tự, giữ thông điệp chính ở đầu.",
    test: (p) => (p.data!.metaDescription && p.data!.metaDescription.length > 160 ? { length: p.data!.metaDescription.length } : null),
  },
  {
    id: "meta_desc_duplicate", group: "onpage", severity: "warning", effort: "S", scope: "site", applies: "indexable",
    title: "Meta description trùng nhau",
    why: "Mô tả trùng làm các trang trông giống nhau trên kết quả tìm kiếm.",
    fix: "Viết mô tả riêng cho từng trang.",
    test: (ctx) => {
      const hits: PageHit[] = [];
      for (const [d, ps] of groupBy(indexable(ctx), (p) => p.data!.metaDescription?.toLowerCase().trim())) {
        if (ps.length > 1) for (const p of ps) hits.push({ url: p.url, details: { description: d.slice(0, 80), count: ps.length } });
      }
      return hits.length ? { pages: hits } : null;
    },
  },
  {
    id: "h1_missing", group: "onpage", severity: "error", effort: "S", scope: "page", applies: "indexable",
    title: "Thiếu thẻ H1",
    why: "H1 cho Google và người đọc biết chủ đề chính của trang.",
    fix: "Thêm một H1 duy nhất chứa từ khóa chính ở đầu nội dung.",
    test: (p) => (p.data!.h1.filter(Boolean).length === 0 ? {} : null),
  },
  {
    id: "h1_multiple", group: "onpage", severity: "warning", effort: "S", scope: "page", applies: "indexable",
    title: "Nhiều thẻ H1",
    why: "Nhiều H1 làm loãng chủ đề chính. Checklist nội dung yêu cầu một H1 duy nhất.",
    fix: "Giữ một H1, đổi các H1 còn lại (thường là logo, tiêu đề widget) thành H2 hoặc thẻ khác.",
    test: (p) => (p.data!.h1.length > 1 ? { h1: p.data!.h1.slice(0, 5) } : null),
  },
  {
    id: "heading_skip", group: "onpage", severity: "notice", effort: "S", scope: "page", applies: "indexable",
    title: "Cấu trúc heading nhảy cấp",
    why: "Nhảy từ H2 xuống H4 làm dàn ý khó hiểu với người đọc màn hình và công cụ tìm kiếm.",
    fix: "Dùng heading theo thứ tự H1 > H2 > H3, không dùng heading để định dạng chữ.",
    test: (p) => {
      const hs = p.data!.headings;
      for (let i = 1; i < hs.length; i++) if (hs[i].level - hs[i - 1].level > 1) return { at: `H${hs[i - 1].level} > H${hs[i].level}: ${hs[i].text.slice(0, 60)}` };
      return null;
    },
  },
  {
    id: "img_alt_missing", group: "onpage", severity: "warning", effort: "S", scope: "page", applies: "indexable",
    title: "Ảnh thiếu thuộc tính alt",
    why: "Alt giúp ảnh xuất hiện trên Google Hình ảnh và hỗ trợ người khiếm thị.",
    fix: "Thêm alt mô tả nội dung ảnh; ảnh trang trí để alt rỗng (alt=\"\").",
    test: (p) => {
      const missing = p.data!.images.filter((i) => i.alt === null && i.src && !/data:image|\.svg/.test(i.src));
      return missing.length ? { count: missing.length, total: p.data!.images.length, examples: missing.slice(0, 3).map((i) => i.src) } : null;
    },
  },
  {
    id: "url_unfriendly", group: "onpage", severity: "notice", effort: "L", scope: "page", applies: "indexable",
    title: "URL chưa thân thiện",
    why: "URL dài, có chữ hoa, dấu gạch dưới hoặc nhiều tham số khó đọc và khó chia sẻ.",
    fix: "Dùng URL ngắn, chữ thường, không dấu, nối bằng gạch ngang. Đổi URL cũ phải kèm redirect 301.",
    test: (p) => {
      const u = new URL(p.url);
      const reasons: string[] = [];
      if (/[A-Z]/.test(u.pathname)) reasons.push("chữ hoa");
      if (/_/.test(u.pathname)) reasons.push("gạch dưới");
      if (p.url.length > 115) reasons.push("dài");
      if ([...u.searchParams.keys()].length > 2) reasons.push("nhiều tham số");
      if (/%[0-9A-F]{2}/i.test(u.pathname)) reasons.push("ký tự mã hóa (có dấu)");
      return reasons.length ? { reasons } : null;
    },
  },
  {
    id: "schema_missing", group: "onpage", severity: "notice", effort: "M", scope: "page", applies: "indexable",
    title: "Không có dữ liệu có cấu trúc (schema)",
    why: "Schema giúp Google hiểu trang và có thể hiển thị kết quả nhiều định dạng (FAQ, breadcrumb, đánh giá).",
    fix: "Thêm JSON-LD phù hợp: Organization/LocalBusiness cho trang chủ, Service cho trang dịch vụ, Article cho bài viết, BreadcrumbList cho mọi trang.",
    test: (p) => (p.data!.schemaTypes.length === 0 ? {} : null),
  },
  {
    id: "schema_invalid", group: "onpage", severity: "warning", effort: "S", scope: "page", applies: "html",
    title: "JSON-LD lỗi cú pháp",
    why: "Schema lỗi cú pháp bị Google bỏ qua hoàn toàn.",
    fix: "Kiểm tra bằng Rich Results Test, sửa dấu phẩy, ngoặc, ký tự đặc biệt chưa escape.",
    test: (p) => (p.data!.schemaErrors > 0 ? { blocks: p.data!.schemaErrors } : null),
  },
  {
    id: "lang_missing", group: "onpage", severity: "warning", effort: "S", scope: "page", applies: "indexable",
    title: "Thiếu khai báo ngôn ngữ (html lang)",
    why: "Khai báo ngôn ngữ giúp trình duyệt và công cụ tìm kiếm xử lý đúng nội dung.",
    fix: "Thêm `<html lang=\"vi\">` (hoặc `en`) vào template.",
    test: (p) => (!p.data!.lang ? {} : null),
  },
  {
    id: "hreflang_invalid", group: "onpage", severity: "warning", effort: "M", scope: "page", applies: "indexable",
    title: "Hreflang sai mã hoặc thiếu tự tham chiếu",
    why: "Hreflang sai khiến Google hiển thị nhầm phiên bản ngôn ngữ cho người dùng.",
    fix: "Dùng mã ISO (vi, en, en-SG), mỗi trang có hreflang trỏ về chính nó và tới các bản dịch, kèm x-default.",
    test: (p) => {
      const hl = p.data!.hreflang;
      if (!hl.length) return null;
      const bad = hl.filter((h) => !VALID_HREFLANG.test(h.lang)).map((h) => h.lang);
      const self = hl.some((h) => stripSlash(h.href) === stripSlash(p.finalUrl));
      return bad.length || !self ? { invalid: bad, selfReference: self } : null;
    },
  },
  {
    id: "og_missing", group: "onpage", severity: "notice", effort: "S", scope: "page", applies: "indexable",
    title: "Thiếu thẻ Open Graph",
    why: "Không có og:title, og:image thì link chia sẻ lên Facebook, Zalo, LinkedIn hiển thị kém.",
    fix: "Bật Open Graph trong plugin SEO hoặc thêm thẻ og:title, og:description, og:image.",
    test: (p) => (!p.data!.ogTitle || !p.data!.ogImage ? { ogTitle: p.data!.ogTitle, ogImage: p.data!.ogImage } : null),
  },

  // ===== Hiệu suất và trải nghiệm =====
  {
    id: "https_missing", group: "performance", severity: "error", blocker: true, effort: "M", scope: "site",
    title: "Site không chạy HTTPS",
    why: "HTTPS là tín hiệu xếp hạng; trình duyệt cảnh báo 'Không bảo mật' làm mất khách.",
    fix: "Cài chứng chỉ SSL (Let's Encrypt miễn phí), redirect 301 toàn bộ http sang https.",
    test: (ctx) => (!ctx.crawl.https ? { details: { origin: ctx.crawl.origin } } : null),
  },
  {
    id: "http_not_redirected", group: "performance", severity: "error", effort: "S", scope: "site",
    title: "Bản http:// không redirect sang https://",
    why: "Hai phiên bản cùng tồn tại tạo nội dung trùng lặp và rủi ro bảo mật.",
    fix: "Cấu hình máy chủ redirect 301 mọi URL http sang https.",
    test: (ctx) => (ctx.crawl.https && ctx.crawl.httpRedirectsToHttps === false ? { details: {} } : null),
  },
  {
    id: "mixed_content", group: "performance", severity: "warning", effort: "S", scope: "page", applies: "html",
    title: "Nội dung hỗn hợp (tài nguyên http trên trang https)",
    why: "Trình duyệt chặn hoặc cảnh báo tài nguyên http trên trang https.",
    fix: "Đổi đường dẫn ảnh, script, CSS sang https (WordPress: plugin Better Search Replace).",
    test: (p) => (p.data!.mixedContent > 0 ? { count: p.data!.mixedContent } : null),
  },
  {
    id: "viewport_missing", group: "performance", severity: "error", effort: "S", scope: "page", applies: "indexable",
    title: "Thiếu thẻ viewport (không thân thiện mobile)",
    why: "Google index theo bản mobile. Thiếu viewport, trang hiển thị như bản desktop thu nhỏ.",
    fix: "Thêm `<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">`.",
    test: (p) => (!p.data!.viewport ? {} : null),
  },
  {
    id: "slow_response", group: "performance", severity: "warning", effort: "M", scope: "page", applies: "html",
    title: "Máy chủ phản hồi chậm (trên 3 giây)",
    why: "Phản hồi chậm kéo theo LCP chậm và làm Google crawl ít trang hơn.",
    fix: "Bật cache trang (WP Rocket, LiteSpeed Cache), CDN, nâng cấp hosting.",
    test: (p) => (p.ms > 3000 ? { ms: p.ms } : null),
  },
  {
    id: "page_heavy", group: "performance", severity: "notice", effort: "M", scope: "page", applies: "html",
    title: "HTML nặng (trên 1 MB)",
    why: "HTML lớn làm chậm tải trang, nhất là trên 4G.",
    fix: "Giảm inline CSS/JS, bỏ widget không cần, phân trang danh sách dài.",
    test: (p) => (p.bytes > 1_000_000 ? { kb: Math.round(p.bytes / 1024) } : null),
  },
  {
    id: "cwv_lcp", group: "performance", severity: "error", effort: "M", scope: "site", needs: "psi",
    title: "LCP chậm (tải nội dung chính)",
    why: "LCP là chỉ số Core Web Vitals. Trên 2,5 giây là cần cải thiện, trên 4 giây là kém.",
    fix: "Nén và chuyển ảnh đầu trang sang WebP/AVIF, preload ảnh LCP, giảm CSS chặn hiển thị, bật cache.",
    test: (ctx) => {
      const ok = ctx.psi.filter((r) => r.lcpMs != null);
      const hits = ok.filter((r) => r.lcpMs! > 2500).map((r) => ({ url: r.url, details: { lcp_ms: Math.round(r.lcpMs!), field: r.fieldData } }));
      return hits.length ? { pages: hits, ratio: hits.length / ok.length } : null;
    },
  },
  {
    id: "cwv_cls", group: "performance", severity: "warning", effort: "M", scope: "site", needs: "psi",
    title: "CLS cao (bố cục nhảy khi tải)",
    why: "Bố cục nhảy làm người dùng bấm nhầm. Trên 0,1 là cần cải thiện.",
    fix: "Khai báo width/height cho ảnh và iframe, giữ chỗ cho banner và quảng cáo, tránh chèn nội dung phía trên.",
    test: (ctx) => {
      const ok = ctx.psi.filter((r) => r.cls != null);
      const hits = ok.filter((r) => r.cls! > 0.1).map((r) => ({ url: r.url, details: { cls: r.cls } }));
      return hits.length ? { pages: hits, ratio: hits.length / ok.length } : null;
    },
  },
  {
    id: "cwv_inp", group: "performance", severity: "warning", effort: "L", scope: "site", needs: "psi",
    title: "INP chậm (phản hồi khi tương tác)",
    why: "INP trên 200 ms là cần cải thiện: trang phản hồi chậm khi bấm, gõ.",
    fix: "Giảm JavaScript bên thứ ba (chat, pixel), chia nhỏ tác vụ dài, trì hoãn script không cần thiết.",
    test: (ctx) => {
      const ok = ctx.psi.filter((r) => r.inpMs != null);
      if (!ok.length) return null;
      const hits = ok.filter((r) => r.inpMs! > 200).map((r) => ({ url: r.url, details: { inp_ms: r.inpMs } }));
      return hits.length ? { pages: hits, ratio: hits.length / ok.length } : null;
    },
  },
  {
    id: "perf_score_low", group: "performance", severity: "warning", effort: "M", scope: "site", needs: "psi",
    title: "Điểm Performance (Lighthouse mobile) dưới 50",
    why: "Điểm thấp phản ánh nhiều vấn đề tốc độ cùng lúc trên thiết bị di động.",
    fix: "Xem mục Opportunities trong PageSpeed Insights; ưu tiên ảnh, JavaScript, font.",
    test: (ctx) => {
      const ok = ctx.psi.filter((r) => r.perfScore != null);
      const hits = ok.filter((r) => r.perfScore! < 50).map((r) => ({ url: r.url, details: { score: r.perfScore } }));
      return hits.length ? { pages: hits, ratio: hits.length / ok.length } : null;
    },
  },

  // ===== Nội dung =====
  {
    id: "thin_content", group: "content", severity: "warning", effort: "M", scope: "page", applies: "indexable",
    title: "Nội dung mỏng",
    why: "Trang dịch vụ, bài viết quá ít chữ khó cạnh tranh và có thể bị đánh giá chất lượng thấp.",
    fix: "Bổ sung nội dung thật: quy trình, chi phí, câu hỏi thường gặp, ví dụ; hoặc gộp với trang tương tự rồi redirect.",
    test: (p) => {
      const min = p.pageType === "article" ? 600 : p.pageType === "service" ? 400 : p.pageType === "home" ? 250 : 0;
      return min && p.data!.wordCount < min ? { words: p.data!.wordCount, min } : null;
    },
  },
  {
    id: "duplicate_content", group: "content", severity: "error", effort: "M", scope: "site", applies: "indexable",
    title: "Nội dung trùng lặp giữa các trang",
    why: "Nhiều URL có nội dung giống hệt nhau chia sẻ tín hiệu xếp hạng và có thể bị lọc khỏi kết quả.",
    fix: "Gộp nội dung, dùng canonical trỏ về bản chính, hoặc redirect 301 bản trùng.",
    test: (ctx) => {
      const hits: PageHit[] = [];
      for (const [, ps] of groupBy(indexable(ctx).filter((p) => p.data!.wordCount > 50), (p) => p.data!.textHash)) {
        if (ps.length > 1) for (const p of ps) hits.push({ url: p.url, details: { same_as: ps.filter((x) => x !== p).map((x) => x.url).slice(0, 3) } });
      }
      return hits.length ? { pages: hits } : null;
    },
  },
  {
    id: "stale_content", group: "content", severity: "notice", effort: "M", scope: "page", applies: "indexable",
    title: "Bài viết lâu chưa cập nhật (trên 18 tháng)",
    why: "Nội dung cũ (luật, thuế, giá) dễ sai và mất thứ hạng cho truy vấn cần thông tin mới.",
    fix: "Rà soát, cập nhật số liệu và quy định mới, ghi ngày cập nhật.",
    test: (p) => {
      if (p.pageType !== "article") return null;
      const d = p.data!.dateModified ?? p.data!.datePublished;
      if (!d) return null;
      const age = (Date.now() - new Date(d).getTime()) / (86400000 * 30);
      return age > 18 ? { months: Math.round(age), date: d } : null;
    },
  },
  {
    id: "cluster_no_landing", group: "content", severity: "warning", effort: "L", scope: "site", needs: "keywords",
    title: "Cụm từ khóa chưa có trang đích",
    why: "Không có trang nhắm tới cụm từ khóa thì không thể xếp hạng cho cụm đó.",
    fix: "Tạo trang hoặc bài viết cho từng cụm còn trống trong Content Studio, ưu tiên cụm gần quyết định mua.",
    test: (ctx) => {
      if (!ctx.clusters.length) return null;
      const missing = ctx.clusters.filter((c) => !c.landing_exists);
      return missing.length ? { ratio: missing.length / ctx.clusters.length, details: { clusters: missing.map((c) => c.name) } } : null;
    },
  },

  // ===== Cấu trúc và liên kết nội bộ =====
  {
    id: "broken_internal_link", group: "structure", severity: "error", effort: "S", scope: "site", applies: "html",
    title: "Trang chứa link nội bộ hỏng",
    why: "Link hỏng làm người dùng gặp trang lỗi và lãng phí giá trị liên kết.",
    fix: "Sửa hoặc bỏ các link trỏ tới URL lỗi (danh sách link hỏng nằm trong chi tiết).",
    test: (ctx) => {
      const broken = new Set(pagesOf(ctx).filter((p) => p.status >= 400 || (p.status === 0 && !p.blockedByRobots)).map((p) => p.url));
      if (!broken.size) return null;
      const hits: PageHit[] = [];
      for (const p of pagesOf(ctx).filter(isHtml)) {
        const bad = [...new Set(p.data!.links.filter((l) => l.internal && broken.has(l.href)).map((l) => l.href))];
        if (bad.length) hits.push({ url: p.url, details: { broken: bad.slice(0, 10), count: bad.length } });
      }
      return hits.length ? { pages: hits } : null;
    },
  },
  {
    id: "link_to_redirect", group: "structure", severity: "notice", effort: "S", scope: "site", applies: "html",
    title: "Link nội bộ trỏ tới URL redirect",
    why: "Mỗi lần người dùng và bot bấm phải đi qua một bước redirect.",
    fix: "Cập nhật link trỏ thẳng tới URL đích.",
    test: (ctx) => {
      const redir = new Set(pagesOf(ctx).filter((p) => p.redirects.length > 0).map((p) => p.url));
      if (!redir.size) return null;
      const hits: PageHit[] = [];
      for (const p of pagesOf(ctx).filter(isHtml)) {
        const bad = [...new Set(p.data!.links.filter((l) => l.internal && redir.has(l.href)).map((l) => l.href))];
        if (bad.length) hits.push({ url: p.url, details: { links: bad.slice(0, 10) } });
      }
      return hits.length ? { pages: hits } : null;
    },
  },
  {
    id: "orphan_page", group: "structure", severity: "warning", effort: "S", scope: "page", applies: "indexable",
    title: "Trang mồ côi (không có link nội bộ trỏ tới)",
    why: "Trang chỉ có trong sitemap, không có link nội bộ, thường được Google đánh giá thấp và crawl ít.",
    fix: "Thêm link từ trang chuyên mục, trang dịch vụ liên quan hoặc bài viết cùng chủ đề.",
    test: (p) => (p.pageType !== "home" && p.inlinks === 0 && p.inSitemap ? {} : null),
  },
  {
    id: "deep_page", group: "structure", severity: "warning", effort: "M", scope: "page", applies: "indexable",
    title: "Trang nằm sâu (hơn 3 cú click từ trang chủ)",
    why: "Trang càng sâu càng ít được crawl và nhận ít giá trị liên kết.",
    fix: "Đưa trang quan trọng lên menu, trang chuyên mục hoặc thêm link từ trang có nhiều traffic.",
    test: (p) => (p.depth > 3 && p.depth !== 99 ? { depth: p.depth } : null),
  },
  {
    id: "few_inlinks", group: "structure", severity: "notice", effort: "S", scope: "page", applies: "indexable",
    title: "Trang dịch vụ có ít link nội bộ trỏ tới",
    why: "Trang dịch vụ là trang tạo doanh thu, cần nhiều link nội bộ từ bài viết liên quan.",
    fix: "Thêm link từ 3 đến 5 bài viết cùng chủ đề, dùng anchor mô tả dịch vụ.",
    test: (p) => (p.pageType === "service" && p.inlinks < 3 ? { inlinks: p.inlinks } : null),
  },
  {
    id: "breadcrumb_missing", group: "structure", severity: "notice", effort: "M", scope: "page", applies: "indexable",
    title: "Thiếu breadcrumb",
    why: "Breadcrumb giúp người dùng định hướng và hiển thị đường dẫn đẹp trên Google.",
    fix: "Bật breadcrumb trong theme hoặc plugin SEO, kèm schema BreadcrumbList.",
    test: (p) => (p.pageType !== "home" && !p.data!.breadcrumb ? {} : null),
  },
  {
    id: "generic_anchor", group: "structure", severity: "notice", effort: "S", scope: "page", applies: "indexable",
    title: "Anchor text chung chung",
    why: "Anchor như 'xem thêm', 'tại đây' không cho Google biết trang đích nói về gì.",
    fix: "Đổi anchor thành cụm mô tả, ví dụ 'thủ tục thành lập công ty' thay cho 'xem thêm'.",
    test: (p) => {
      const g = p.data!.links.filter((l) => l.internal && GENERIC_ANCHORS.test(l.anchor.trim()));
      return g.length >= 3 ? { count: g.length } : null;
    },
  },
  {
    id: "internal_nofollow", group: "structure", severity: "notice", effort: "S", scope: "page", applies: "html",
    title: "Link nội bộ có nofollow",
    why: "Nofollow trên link nội bộ chặn dòng giá trị liên kết giữa các trang của chính mình.",
    fix: "Bỏ rel=nofollow khỏi link nội bộ.",
    test: (p) => {
      const n = p.data!.links.filter((l) => l.internal && l.nofollow).length;
      return n ? { count: n } : null;
    },
  },
  {
    id: "broken_external_link", group: "structure", severity: "warning", effort: "S", scope: "site", applies: "html",
    title: "Link ra ngoài bị hỏng",
    why: "Link ngoài hỏng làm giảm trải nghiệm và độ tin cậy của nội dung.",
    fix: "Thay bằng nguồn còn hoạt động hoặc bỏ link.",
    test: (ctx) => {
      const bad = [...ctx.crawl.externalLinks].filter(([, v]) => v.status === 404 || v.status === 410 || v.status === 0);
      if (!bad.length) return null;
      const byPage = new Map<string, string[]>();
      for (const [u, v] of bad) for (const f of v.from) byPage.set(f, [...(byPage.get(f) ?? []), u]);
      return { pages: [...byPage].map(([url, links]) => ({ url, details: { links } })) };
    },
  },

  // ===== Uy tín =====
  {
    id: "author_missing", group: "authority", severity: "warning", effort: "M", scope: "page", applies: "indexable",
    title: "Bài viết không có thông tin tác giả",
    why: "Nội dung pháp lý, thuế, tài chính cần thể hiện chuyên môn (E-E-A-T): ai viết, ai duyệt.",
    fix: "Thêm hộp tác giả và chuyên gia duyệt (tên, chức danh, link hồ sơ), kèm schema author.",
    test: (p) => (p.pageType === "article" && !p.data!.author ? {} : null),
  },
  {
    id: "about_contact_missing", group: "authority", severity: "warning", effort: "S", scope: "site",
    title: "Thiếu trang Giới thiệu hoặc Liên hệ",
    why: "Trang Giới thiệu, Liên hệ là tín hiệu tin cậy cơ bản với cả người dùng và Google.",
    fix: "Tạo trang Giới thiệu (đội ngũ, giấy phép, kinh nghiệm) và Liên hệ (địa chỉ, điện thoại, bản đồ), đặt link ở menu hoặc footer.",
    test: (ctx) => {
      const all = pagesOf(ctx).flatMap((p) => p.data?.links ?? []).map((l) => decodeURIComponent(l.href).toLowerCase());
      const about = all.some((u) => /gioi-thieu|about|ve-chung-toi/.test(u));
      const contact = all.some((u) => /lien-he|contact/.test(u));
      return !about || !contact ? { details: { about, contact } } : null;
    },
  },
  {
    id: "referring_domains_low", group: "authority", severity: "warning", effort: "L", scope: "site", needs: "backlinks",
    title: "Ít tên miền trỏ về",
    why: "Số tên miền uy tín trỏ về là một trong những tín hiệu xếp hạng mạnh nhất.",
    fix: "Lập kế hoạch offpage: hồ sơ doanh nghiệp, hiệp hội ngành, báo chí, đối tác, bài chuyên gia.",
    test: (ctx) => {
      const rd = ctx.backlinks?.referring_domains ?? 0;
      if (rd >= 30) return null;
      return { ratio: rd >= 10 ? 0.5 : 1, details: { referring_domains: rd } };
    },
  },
  {
    id: "placed_links_missing", group: "authority", severity: "warning", effort: "S", scope: "site",
    title: "Link đã đặt bị gỡ hoặc đổi nofollow",
    why: "Link offpage đã trả công nhưng bị gỡ thì mất giá trị.",
    fix: "Liên hệ bên đăng để khôi phục link, xem danh sách trong Authority Monitor.",
    test: (ctx) => (ctx.placedLinks.missing > 0 ? { ratio: ctx.placedLinks.missing / ctx.placedLinks.total, details: ctx.placedLinks } : null),
  },

  // ===== Đo lường và chuyển đổi =====
  {
    id: "analytics_missing", group: "measurement", severity: "error", effort: "S", scope: "page", applies: "indexable",
    title: "Trang không gắn mã GA4 hoặc GTM",
    why: "Không đo được truy cập và chuyển đổi thì không chứng minh được hiệu quả SEO.",
    fix: "Gắn Google Tag Manager hoặc GA4 vào template chung của site.",
    test: (p) => (!p.data!.analytics.ga4 && !p.data!.analytics.gtm ? { other_tools: p.data!.analytics.others } : null),
  },
  {
    id: "gsc_not_connected", group: "measurement", severity: "warning", effort: "S", scope: "site",
    title: "Chưa kết nối Search Console",
    why: "Không có Search Console thì thiếu số liệu hiển thị, lượt nhấp, tình trạng index.",
    fix: "Khách thêm email service account của công ty vào Search Console (quyền Restricted), rồi nhập property trong Cài đặt project.",
    test: (ctx) => (!ctx.project.gsc_property ? { details: {} } : null),
  },
  {
    id: "ga4_not_connected", group: "measurement", severity: "warning", effort: "S", scope: "site",
    title: "Chưa kết nối GA4",
    why: "Không có GA4 thì không đo được truy cập tự nhiên và yêu cầu tư vấn cho báo cáo KPI.",
    fix: "Khách thêm email service account vào GA4 (quyền Viewer), rồi nhập Property ID trong Cài đặt project.",
    test: (ctx) => (!ctx.project.ga4_property ? { details: {} } : null),
  },
  {
    id: "ga4_no_key_events", group: "measurement", severity: "error", effort: "M", scope: "site", needs: "ga4",
    title: "GA4 chưa ghi nhận sự kiện chuyển đổi",
    why: "Không có key event (gửi form, gọi điện, WhatsApp, Zalo) thì không đo được yêu cầu tư vấn.",
    fix: "Cấu hình sự kiện trong GTM cho form, click tel:, wa.me, zalo.me và đánh dấu là key event trong GA4.",
    test: (ctx) => (ctx.ga4KeyEvents && ctx.ga4KeyEvents.length === 0 ? { details: {} } : null),
  },
  {
    id: "service_no_cta", group: "measurement", severity: "warning", effort: "S", scope: "page", applies: "indexable",
    title: "Trang dịch vụ không có form hoặc nút liên hệ",
    why: "Trang dịch vụ có traffic nhưng không có cách liên hệ nhanh thì không ra yêu cầu tư vấn.",
    fix: "Thêm form ngắn và nút gọi, Zalo, WhatsApp ở đầu và cuối trang dịch vụ.",
    test: (p) => ((p.pageType === "service" || p.pageType === "home") && !p.data!.hasForm && p.data!.contactLinks.length === 0 ? {} : null),
  },
];

export const CHECK_MAP = new Map(CHECKS.map((c) => [c.id, c]));
