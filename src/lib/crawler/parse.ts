import * as cheerio from "cheerio";
import { createHash } from "node:crypto";

export type LinkInfo = { href: string; anchor: string; nofollow: boolean; internal: boolean };
export type ImageInfo = { src: string; alt: string | null };

export type PageData = {
  title: string | null;
  titleCount: number;
  metaDescription: string | null;
  metaRobots: string | null;
  canonicals: string[];
  lang: string | null;
  h1: string[];
  headings: { level: number; text: string }[];
  wordCount: number;
  textHash: string;
  textSample: string;
  links: LinkInfo[];
  images: ImageInfo[];
  hreflang: { lang: string; href: string }[];
  schemaTypes: string[];
  schemaErrors: number;
  ogTitle: boolean;
  ogImage: boolean;
  viewport: boolean;
  mixedContent: number;
  hasForm: boolean;
  contactLinks: string[]; // tel, mailto, zalo, whatsapp, messenger
  analytics: { ga4: boolean; gtm: boolean; ids: string[]; others: string[] };
  breadcrumb: boolean;
  author: boolean;
  datePublished: string | null;
  dateModified: string | null;
  jsShell: boolean; // trang có vẻ cần render JS
};

/** Chuẩn hóa tiếng Việt: NFC, chữ thường, gộp khoảng trắng. */
export function normalizeText(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

export function normalizeUrl(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = "";
    // bỏ tham số theo dõi
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|_ga)/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return null;
  }
}

export function sameSite(a: string, b: string): boolean {
  try {
    const ha = new URL(a).hostname.replace(/^www\./, "");
    const hb = new URL(b).hostname.replace(/^www\./, "");
    return ha === hb;
  } catch {
    return false;
  }
}

function collectSchemaTypes(node: any, out: Set<string>, ctx: { author: boolean; breadcrumb: boolean; published?: string; modified?: string }) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return node.forEach((n) => collectSchemaTypes(n, out, ctx));
  const t = node["@type"];
  for (const ty of Array.isArray(t) ? t : t ? [t] : []) {
    out.add(String(ty));
    if (ty === "BreadcrumbList") ctx.breadcrumb = true;
  }
  if (node.author) ctx.author = true;
  if (node.datePublished && !ctx.published) ctx.published = String(node.datePublished);
  if (node.dateModified && !ctx.modified) ctx.modified = String(node.dateModified);
  for (const k of Object.keys(node)) if (k !== "@context" && typeof node[k] === "object") collectSchemaTypes(node[k], out, ctx);
}

export function parsePage(html: string, url: string): PageData {
  const $ = cheerio.load(html);
  const isHttps = url.startsWith("https:");

  const titles = $("head title, title").first().length ? $("title") : $("title");
  const title = titles.first().text().trim() || null;
  const metaDescription = $('meta[name="description" i]').attr("content")?.trim() || null;
  const metaRobots = $('meta[name="robots" i], meta[name="googlebot" i]').map((_, e) => $(e).attr("content")).get().join(",") || null;
  const canonicals = $('link[rel="canonical" i]').map((_, e) => $(e).attr("href")).get().filter(Boolean).map((h) => normalizeUrl(h, url)).filter(Boolean) as string[];
  const lang = $("html").attr("lang")?.trim() || null;

  const headings: { level: number; text: string }[] = [];
  $("h1,h2,h3,h4,h5,h6").each((_, e) => {
    headings.push({ level: Number(e.tagName.slice(1)), text: $(e).text().replace(/\s+/g, " ").trim().slice(0, 200) });
  });
  const h1 = headings.filter((h) => h.level === 1).map((h) => h.text);

  // schema
  const schemaSet = new Set<string>();
  const ctx = { author: false, breadcrumb: false } as { author: boolean; breadcrumb: boolean; published?: string; modified?: string };
  let schemaErrors = 0;
  $('script[type="application/ld+json" i]').each((_, e) => {
    try {
      collectSchemaTypes(JSON.parse($(e).contents().text()), schemaSet, ctx);
    } catch {
      schemaErrors++;
    }
  });
  $("[itemtype]").each((_, e) => {
    const t = $(e).attr("itemtype")?.split("/").pop();
    if (t) schemaSet.add(t);
    if (t === "BreadcrumbList") ctx.breadcrumb = true;
  });

  // analytics (đọc trước khi xóa script)
  const scripts = $("script").map((_, e) => ($(e).attr("src") ?? "") + " " + $(e).html()).get().join(" ");
  const ids = [...new Set([...(scripts.match(/\bG-[A-Z0-9]{6,12}\b/g) ?? []), ...(scripts.match(/\bGTM-[A-Z0-9]{4,9}\b/g) ?? [])])];
  const OTHER_TOOLS: [RegExp, string][] = [
    [/clarity\.ms|clarity\(/i, "Microsoft Clarity"],
    [/plausible\.io/i, "Plausible"],
    [/matomo|piwik/i, "Matomo"],
    [/connect\.facebook\.net|fbq\(/i, "Meta Pixel"],
    [/hotjar/i, "Hotjar"],
    [/analytics\.tiktok\.com/i, "TikTok Pixel"],
    [/static\.cloudflareinsights\.com/i, "Cloudflare Web Analytics"],
  ];
  const others = OTHER_TOOLS.filter(([re]) => re.test(scripts)).map(([, n]) => n);
  const analytics = { ga4: /\bG-[A-Z0-9]{6,12}\b/.test(scripts) || /gtag\/js/.test(scripts), gtm: /GTM-[A-Z0-9]{4,9}/.test(scripts), ids, others };

  const mixedContent = isHttps ? $('img[src^="http:"], script[src^="http:"], link[rel="stylesheet"][href^="http:"], iframe[src^="http:"]').length : 0;

  const links: LinkInfo[] = [];
  const contactLinks = new Set<string>();
  $("a[href]").each((_, e) => {
    const raw = $(e).attr("href")!.trim();
    if (/^tel:/i.test(raw)) contactLinks.add("tel");
    else if (/^mailto:/i.test(raw)) contactLinks.add("email");
    else if (/zalo\.me/i.test(raw)) contactLinks.add("zalo");
    else if (/wa\.me|whatsapp/i.test(raw)) contactLinks.add("whatsapp");
    else if (/m\.me\/|messenger/i.test(raw)) contactLinks.add("messenger");
    const href = normalizeUrl(raw, url);
    if (!href) return;
    const rel = ($(e).attr("rel") ?? "").toLowerCase();
    const anchor = ($(e).text().replace(/\s+/g, " ").trim() || $(e).find("img").attr("alt") || "").slice(0, 150);
    links.push({ href, anchor, nofollow: rel.includes("nofollow"), internal: sameSite(href, url) });
  });

  const images: ImageInfo[] = $("img").map((_, e) => ({ src: $(e).attr("src") ?? $(e).attr("data-src") ?? "", alt: $(e).attr("alt") ?? null })).get();
  const hreflang = $('link[rel="alternate" i][hreflang]').map((_, e) => ({ lang: $(e).attr("hreflang")!, href: normalizeUrl($(e).attr("href") ?? "", url) ?? "" })).get();

  const author =
    ctx.author ||
    $('meta[name="author" i], [rel="author"], [itemprop="author"], .author, .byline, .post-author, .entry-author').length > 0;
  const datePublished = ctx.published ?? $('meta[property="article:published_time"]').attr("content") ?? null;
  const dateModified = ctx.modified ?? $('meta[property="article:modified_time"]').attr("content") ?? null;
  const breadcrumb = ctx.breadcrumb || $('[aria-label*="breadcrumb" i], .breadcrumb, .breadcrumbs, #breadcrumbs').length > 0;
  const hasForm = $("form").filter((_, f) => $(f).find('input[type="email"], input[type="tel"], textarea, input[name*="phone" i], input[name*="email" i]').length > 0).length > 0;

  // text
  const bodyClone = $("body").clone();
  bodyClone.find("script,style,noscript,svg,template,iframe").remove();
  // Chèn khoảng trắng sau thẻ khối để chữ ở các thẻ liền nhau không bị dính ("Việt NamThành")
  bodyClone.find("p,div,li,ul,ol,h1,h2,h3,h4,h5,h6,br,td,th,tr,section,article,header,footer,nav,aside,blockquote,dt,dd,figcaption,a,button,label,span").each((_, e) => {
    $(e).append(" ");
  });
  const mainEl = bodyClone.find("main, article, [role=main]").first();
  const textSrc = (mainEl.length ? mainEl : bodyClone).text();
  const text = normalizeText(textSrc);
  const wordCount = text ? text.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;
  const textHash = createHash("sha1").update(text).digest("hex");

  const rootDivEmpty = $("#root, #__next, #app, [data-reactroot]").filter((_, e) => $(e).text().trim().length < 50).length > 0;
  const jsShell = wordCount < 80 && links.filter((l) => l.internal).length < 3 && (rootDivEmpty || $("script[src]").length > 3);

  return {
    title,
    titleCount: $("title").length,
    metaDescription,
    metaRobots,
    canonicals,
    lang,
    h1,
    headings,
    wordCount,
    textHash,
    textSample: text.slice(0, 20000),
    links,
    images,
    hreflang,
    schemaTypes: [...schemaSet],
    schemaErrors,
    ogTitle: $('meta[property="og:title"]').length > 0,
    ogImage: $('meta[property="og:image"]').length > 0,
    viewport: $('meta[name="viewport" i]').length > 0,
    mixedContent,
    hasForm,
    contactLinks: [...contactLinks],
    analytics,
    breadcrumb,
    author,
    datePublished,
    dateModified,
    jsShell,
  };
}

/** Phân loại trang để gán giá trị. */
export function classifyPage(url: string, d: Pick<PageData, "schemaTypes" | "datePublished">): string {
  const u = new URL(url);
  const p = decodeURIComponent(u.pathname).toLowerCase();
  if (p === "/" || p === "" || /^\/(vi|en)\/?$/.test(p)) return "home";
  if (/\/page\/\d+|[?&](page|paged|p)=\d+/.test(p + u.search)) return "pagination";
  if (/\/(tag|tags|the)\//.test(p)) return "tag";
  if (/\/(category|categories|danh-muc|chuyen-muc|chu-de)\//.test(p)) return "category";
  if (/\/(dich-vu|services?|giai-phap|solutions?|san-pham|products?|practice-areas?|linh-vuc)\b/.test(p)) return "service";
  if (/\/(lien-he|contact|gioi-thieu|about)/.test(p)) return "about";
  if (/\/(blog|tin-tuc|news|bai-viet|kien-thuc|insights?|articles?|cam-nang|huong-dan)\//.test(p) || d.datePublished || d.schemaTypes.some((t) => /Article|BlogPosting|NewsArticle/.test(t))) return "article";
  return "other";
}

export const PAGE_VALUE: Record<string, number> = {
  home: 3,
  service: 3,
  about: 1.5,
  article: 1,
  other: 1,
  category: 0.7,
  tag: 0.5,
  pagination: 0.5,
};
