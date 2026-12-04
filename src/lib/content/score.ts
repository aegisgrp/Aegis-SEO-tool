import * as cheerio from "cheerio";
import { sql } from "../db";
import { fetchUrl } from "../connectors/http";
import { parsePage, normalizeText, sameSite } from "../crawler/parse";
import { titlePixelWidth } from "../checks/registry";
import { countPhrase, containsPhrase, jaccard, tokenSet } from "./text";

export type ScoreItem = {
  id: string;
  label: string;
  pass: boolean;
  level: "ok" | "warn" | "fail";
  value: string;
  weight: number;
  hint: string;
};

export type ArticleScore = {
  score: number;
  items: ScoreItem[];
  meta: { title: string | null; metaDescription: string | null; h1: string[]; words: number; h2: number; internalLinks: number; images: number; density: number };
};

/** Đổi link Google Docs sang link xuất HTML. Cần tài liệu chia sẻ "Bất kỳ ai có đường liên kết". */
export function gdocExportUrl(link: string): string | null {
  const m = link.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/);
  return m ? `https://docs.google.com/document/d/${m[1]}/export?format=html` : null;
}

export async function loadArticleHtml(sourceType: string, input: string): Promise<{ html: string; baseUrl: string | null; error?: string }> {
  if (sourceType === "paste") return { html: input, baseUrl: null };
  const url = sourceType === "gdoc" ? gdocExportUrl(input) : input;
  if (!url) return { html: "", baseUrl: null, error: "Link Google Docs không hợp lệ." };
  const r = await fetchUrl(url, { timeoutMs: 30000 });
  if (r.status !== 200) {
    return {
      html: "",
      baseUrl: null,
      error:
        sourceType === "gdoc"
          ? `Không tải được Google Docs (HTTP ${r.status}). Bật chia sẻ "Bất kỳ ai có đường liên kết đều có thể xem".`
          : `Không tải được URL (HTTP ${r.status || r.error}).`,
    };
  }
  if (sourceType === "gdoc" && /accounts\.google\.com|ServiceLogin/.test(r.finalUrl)) {
    return { html: "", baseUrl: null, error: 'Google Docs yêu cầu đăng nhập. Bật chia sẻ "Bất kỳ ai có đường liên kết đều có thể xem".' };
  }
  return { html: r.body, baseUrl: sourceType === "url" ? r.finalUrl : null };
}

function unwrapGoogleRedirect(href: string): string {
  try {
    const u = new URL(href);
    if (/google\.[a-z.]+$/.test(u.hostname) && u.pathname === "/url" && u.searchParams.get("q")) return u.searchParams.get("q")!;
  } catch {
    /* bỏ qua */
  }
  return href;
}

const CTA_PHRASES = /(liên hệ|tư vấn miễn phí|đặt lịch|gọi ngay|nhận báo giá|đăng ký|để lại thông tin|contact us|get a quote|book a|schedule a|call us|request a|free consultation)/i;

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
}

function syllablesEn(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  const m = w.replace(/e$/, "").match(/[aeiouy]+/g);
  return Math.max(1, m ? m.length : 1);
}

/**
 * Chấm bài theo checklist Content SEO. Trả về điểm 0-100 và từng mục.
 * domain: domain của project, để nhận link nội bộ. baseUrl: URL bài nếu lấy từ web.
 */
export function scoreArticle(
  html: string,
  keyword: string,
  opts: { domain: string; language?: string; targetWords?: number | null; titleOverride?: string | null; metaOverride?: string | null; baseUrl?: string | null },
): ArticleScore {
  const base = opts.baseUrl ?? opts.domain.replace(/\/$/, "") + "/";
  const data = parsePage(html, base);
  const $ = cheerio.load(html);
  const $c = cheerio.load(html);
  $c("script,style,noscript,svg,template").remove();
  // chèn khoảng trắng sau thẻ khối để chữ ở các thẻ liền nhau không dính vào nhau
  $c("p,h1,h2,h3,h4,h5,h6,li,div,br,td,th,tr,section,article,header,footer,blockquote,a,span,strong,em,figcaption").after(" ");
  const fullText = ($c("body").length ? $c("body").text() : $c.root().text()).replace(/\s+/g, " ").trim();
  const norm = normalizeText(fullText);
  const words = norm ? norm.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)) : [];
  const total = words.length;

  const title = (opts.titleOverride?.trim() || data.title || "").trim() || null;
  const metaDescription = (opts.metaOverride?.trim() || data.metaDescription || "").trim() || null;
  const kw = keyword.trim();
  const kwWords = normalizeText(kw).split(" ").filter(Boolean).length || 1;
  const items: ScoreItem[] = [];
  const push = (it: Omit<ScoreItem, "pass">) => items.push({ ...it, pass: it.level === "ok" });

  // 1. Độ dài title
  if (!title) push({ id: "title_length", label: "Title 50 đến 65 ký tự", level: "fail", value: "thiếu", weight: 8, hint: "Thêm title riêng cho bài (nhập ở ô Title nếu bài viết từ Google Docs)." });
  else {
    const px = titlePixelWidth(title);
    const ok = title.length >= 50 && title.length <= 65 && px <= 580;
    const warn = title.length >= 40 && title.length <= 70;
    push({ id: "title_length", label: "Title 50 đến 65 ký tự", level: ok ? "ok" : warn ? "warn" : "fail", value: `${title.length} ký tự, ~${px}px`, weight: 8, hint: "Giữ title trong khoảng 50 đến 65 ký tự và dưới 580 pixel để không bị cắt." });
  }
  // 2. Từ khóa trong title
  push({ id: "kw_title", label: "Từ khóa chính có trong title", level: containsPhrase(title, kw) ? "ok" : "fail", value: title ?? "–", weight: 10, hint: "Đưa nguyên cụm từ khóa vào title, càng gần đầu càng tốt." });
  // 3. Meta description
  push({
    id: "meta",
    label: "Meta description có và tối đa 160 ký tự",
    level: !metaDescription ? "fail" : metaDescription.length <= 160 && metaDescription.length >= 70 ? "ok" : "warn",
    value: metaDescription ? `${metaDescription.length} ký tự` : "thiếu",
    weight: 8,
    hint: "Viết 120 đến 160 ký tự, có từ khóa và lời kêu gọi hành động.",
  });
  // 4. Một H1 có từ khóa
  const h1 = data.h1.filter(Boolean);
  push({
    id: "h1",
    label: "Một H1 duy nhất chứa từ khóa",
    level: h1.length === 1 && containsPhrase(h1[0], kw) ? "ok" : h1.length === 1 ? "warn" : "fail",
    value: h1.length ? `${h1.length} H1: ${h1[0].slice(0, 80)}` : "không có H1",
    weight: 10,
    hint: "Bài chỉ có một H1 và H1 nên chứa từ khóa chính.",
  });
  // 5. Mật độ từ khóa (cảnh báo)
  const occ = countPhrase(fullText, kw);
  const density = total ? ((occ * kwWords) / total) * 100 : 0;
  push({
    id: "density",
    label: "Mật độ từ khóa 1 đến 3%",
    level: density >= 1 && density <= 3 ? "ok" : "warn",
    value: `${density.toFixed(2)}% (${occ} lần)`,
    weight: 6,
    hint: density > 3 ? "Mật độ cao, có thể bị xem là nhồi từ khóa. Dùng từ đồng nghĩa." : "Chỉ là tham khảo: nhắc từ khóa tự nhiên ở mở bài, một số heading và kết bài.",
  });
  // 6. Từ khóa trong 100 từ đầu
  const first100 = words.slice(0, 100).join(" ");
  push({ id: "kw_intro", label: "Từ khóa xuất hiện trong 100 từ đầu", level: containsPhrase(first100, kw) ? "ok" : "fail", value: containsPhrase(first100, kw) ? "có" : "không", weight: 8, hint: "Nhắc từ khóa chính ngay trong đoạn mở bài." });
  // 7. H2 và thứ tự heading
  const hs = data.headings;
  const h2 = hs.filter((h) => h.level === 2).length;
  push({ id: "h2", label: "Có ít nhất 3 H2", level: h2 >= 3 ? "ok" : h2 >= 1 ? "warn" : "fail", value: `${h2} H2`, weight: 8, hint: "Chia bài thành các phần rõ ràng bằng H2, theo dàn ý của brief." });
  let skip: string | null = null;
  for (let i = 1; i < hs.length; i++) if (hs[i].level - hs[i - 1].level > 1) { skip = `H${hs[i - 1].level} > H${hs[i].level}`; break; }
  push({ id: "heading_order", label: "Heading đúng thứ tự (không nhảy cấp)", level: skip ? "warn" : "ok", value: skip ?? "đúng", weight: 4, hint: "Dùng H2 rồi mới tới H3, không nhảy từ H2 xuống H4." });
  // 8. Ảnh có alt
  const imgs = data.images.filter((i) => i.src && !/data:image\/(gif|svg)/.test(i.src));
  const noAlt = imgs.filter((i) => !i.alt || !i.alt.trim()).length;
  push({
    id: "img_alt",
    label: "Ảnh có thuộc tính alt",
    level: imgs.length === 0 ? "warn" : noAlt === 0 ? "ok" : noAlt <= imgs.length / 3 ? "warn" : "fail",
    value: imgs.length ? `${imgs.length - noAlt}/${imgs.length} ảnh có alt` : "bài chưa có ảnh",
    weight: 6,
    hint: imgs.length ? "Thêm alt mô tả ảnh, có thể chứa từ khóa phụ." : "Nên có ít nhất 1 ảnh minh họa có alt.",
  });
  // 9. Link nội bộ
  const internal = new Set<string>();
  $("a[href]").each((_, e) => {
    const raw = unwrapGoogleRedirect($(e).attr("href")!.trim());
    if (/^(#|mailto:|tel:|javascript:)/i.test(raw)) return;
    try {
      const u = new URL(raw, base);
      if (sameSite(u.toString(), opts.domain)) internal.add(u.toString());
    } catch {
      /* bỏ qua */
    }
  });
  push({ id: "internal_links", label: "Ít nhất 3 link nội bộ", level: internal.size >= 3 ? "ok" : internal.size >= 1 ? "warn" : "fail", value: `${internal.size} link`, weight: 8, hint: "Thêm link tới trang dịch vụ và bài liên quan (xem gợi ý trong brief)." });
  // 10. CTA
  const contacts = new Set(data.contactLinks);
  const cta = data.hasForm || contacts.size > 0 || CTA_PHRASES.test(fullText.slice(-3000)) || CTA_PHRASES.test(fullText);
  push({ id: "cta", label: "Có lời kêu gọi hành động (CTA)", level: cta ? "ok" : "fail", value: cta ? [data.hasForm ? "form" : "", ...contacts].filter(Boolean).join(", ") || "có câu kêu gọi" : "không", weight: 8, hint: "Thêm CTA: form, nút gọi, Zalo, WhatsApp hoặc câu mời liên hệ tư vấn." });
  // 11. Độ dễ đọc
  const sentences = sentencesOf(fullText);
  const avgSentence = sentences.length ? total / sentences.length : total;
  const paras = $("p").map((_, e) => $(e).text().replace(/\s+/g, " ").trim()).get().filter((t) => t.length > 0);
  const longParas = paras.filter((p) => p.split(/\s+/).length > 150).length;
  let readOk = avgSentence <= 25 && longParas === 0;
  let readValue = `câu TB ${avgSentence.toFixed(1)} từ, ${longParas} đoạn quá dài`;
  if ((opts.language ?? "vi") === "en" && sentences.length && total) {
    const syl = words.reduce((s, w) => s + syllablesEn(w), 0);
    const flesch = 206.835 - 1.015 * (total / sentences.length) - 84.6 * (syl / total);
    readValue += `, Flesch ~${flesch.toFixed(0)}`;
    readOk = readOk && flesch >= 40;
  }
  push({ id: "readability", label: "Dễ đọc (câu ≤ 25 từ, đoạn ≤ 150 từ)", level: readOk ? "ok" : avgSentence <= 32 ? "warn" : "fail", value: readValue, weight: 8, hint: "Tách câu dài, mỗi đoạn 2 đến 4 câu, dùng danh sách gạch đầu dòng." });
  // 12. Số từ so với brief
  const target = opts.targetWords ?? null;
  const ratio = target ? total / target : null;
  push({
    id: "word_count",
    label: target ? `Độ dài đạt mục tiêu brief (${target} từ)` : "Độ dài tối thiểu 800 từ",
    level: target ? (ratio! >= 0.85 ? "ok" : ratio! >= 0.6 ? "warn" : "fail") : total >= 800 ? "ok" : total >= 500 ? "warn" : "fail",
    value: `${total} từ`,
    weight: 8,
    hint: "Bổ sung các phần còn thiếu theo dàn ý, ưu tiên câu hỏi thường gặp.",
  });

  const totalWeight = items.reduce((s, i) => s + i.weight, 0);
  const got = items.reduce((s, i) => s + (i.level === "ok" ? i.weight : i.level === "warn" ? i.weight / 2 : 0), 0);
  return {
    score: Math.round((got / totalWeight) * 100),
    items,
    meta: { title, metaDescription, h1, words: total, h2, internalLinks: internal.size, images: imgs.length, density: Math.round(density * 100) / 100 },
  };
}

export type Duplicate = { type: "page" | "article"; url: string | null; title: string; similarity: number };

/** Cảnh báo trùng chủ đề với trang đã có trên site và bài khác trong project. */
export async function findDuplicates(projectId: number, articleId: number | null, keyword: string, title: string | null, h1: string | null): Promise<Duplicate[]> {
  const [run] = await sql`select id from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  const pages = run ? await sql`select url, title, h1 from pages where run_id = ${run.id} and status = 200 and title is not null` : [];
  // Từ xuất hiện trong >= 40% title (thường là tên thương hiệu) bị loại khỏi phép so sánh
  const freq = new Map<string, number>();
  for (const p of pages) for (const w of tokenSet(p.title)) freq.set(w, (freq.get(w) ?? 0) + 1);
  const brand = new Set(pages.length >= 5 ? [...freq].filter(([, n]) => n / pages.length >= 0.4).map(([w]) => w) : []);
  const clean = (s: string | null | undefined) => new Set([...tokenSet(s)].filter((w) => !brand.has(w)));
  const usable = (x: Set<string>) => x.size >= 2;
  const mine = [clean(keyword), clean(title), clean(h1)].filter(usable);
  const out: Duplicate[] = [];
  const best = (theirs: Set<string>[]) => {
    let b = 0;
    for (const a of mine) for (const t of theirs) b = Math.max(b, jaccard(a, t));
    return Math.round(b * 100) / 100;
  };
  if (mine.length) {
    for (const p of pages) {
      const sim = best([clean(p.title), clean(p.h1?.[0])].filter(usable));
      if (sim >= 0.6) out.push({ type: "page", url: p.url, title: p.title, similarity: sim });
    }
    const arts = await sql`select id, keyword, title, published_url from articles where project_id = ${projectId} and id <> ${articleId ?? 0}`;
    for (const a of arts) {
      const sim = best([clean(a.keyword), clean(a.title)].filter(usable));
      if (sim >= 0.6) out.push({ type: "article", url: a.published_url ?? `/p/${projectId}/content/articles/${a.id}`, title: a.title ?? a.keyword, similarity: sim });
    }
  }
  return out.sort((a, b) => b.similarity - a.similarity).slice(0, 10);
}

/** Chấm lại một bài đã lưu: tải nguồn (nếu là URL/Google Docs), chấm, kiểm trùng, lưu. */
export async function rescoreArticle(articleId: number): Promise<{ score: number | null; error?: string }> {
  const [a] = await sql`select a.*, p.domain, p.language_code from articles a join projects p on p.id = a.project_id where a.id = ${articleId}`;
  if (!a) throw new Error("Bài viết không tồn tại");
  let html: string = a.html ?? "";
  let baseUrl: string | null = null;
  if (a.source_type !== "paste" && a.source_url) {
    const loaded = await loadArticleHtml(a.source_type, a.source_url);
    if (loaded.error) {
      await sql`update articles set score_details = ${sql.json({ error: loaded.error } as any)}, updated_at = now() where id = ${articleId}`;
      return { score: null, error: loaded.error };
    }
    html = loaded.html;
    baseUrl = loaded.baseUrl;
  }
  let target: number | null = null;
  if (a.brief_id) {
    const [b] = await sql`select content from briefs where id = ${a.brief_id}`;
    target = b?.content?.target_word_count ?? null;
  }
  const res = scoreArticle(html, a.keyword, { domain: a.domain, language: a.language_code, targetWords: target, titleOverride: a.title, metaOverride: a.meta_description, baseUrl });
  const dups = await findDuplicates(a.project_id, a.id, a.keyword, res.meta.title, res.meta.h1[0] ?? null);
  await sql`
    update articles set html = ${html}, score = ${res.score},
      title = coalesce(title, ${res.meta.title}),
      score_details = ${sql.json({ items: res.items, meta: res.meta, scored_at: new Date().toISOString() } as any)},
      duplicate_of = ${sql.json(dups as any)}, updated_at = now()
    where id = ${articleId}`;
  return { score: res.score };
}
