// So title của một trang với truy vấn người dùng hay gõ và với title các kết quả đang đứng đầu Google.
// Các hàm ở đây thuần túy (không gọi database, AI hay API) để dễ kiểm thử.
import { tokens } from "../content/text";
import { fold, hostOf } from "../keywords/text";

export type SerpTitle = { rank: number; url: string; domain: string; title: string };

export type TitleSerp = {
  /** Truy vấn người dùng hay gõ khi tìm chủ đề của trang. */
  query: string;
  /** keyword: từ khóa đã duyệt gắn với trang. ai: AI đoán từ nội dung trang. */
  source: "keyword" | "ai";
  /** Kết quả tự nhiên top 10 cho truy vấn, gồm cả website mình nếu có. */
  items: SerpTitle[];
  fetchedAt: string | null;
};

export type TitleEval = {
  /** Vị trí tốt nhất của website mình trong top 10 (null: không có). */
  siteRank: number | null;
  /** Vị trí của chính trang này trong top 10 (null: không có). */
  pageRank: number | null;
  /** Tỷ lệ từ của truy vấn có trong title, 0 đến 1. */
  coverage: number;
  /** Cụm từ của truy vấn mà title chưa có. */
  missing: string[];
  /** Cụm từ nhiều title đang đứng đầu cùng dùng mà title mình chưa có. */
  common: { phrase: string; count: number }[];
  /** Title của các website khác trong top 10, mỗi tên miền một dòng. */
  top: SerpTitle[];
  /** Không thấy website trong top 10 và title thiếu phần chính của truy vấn. */
  off: boolean;
};

/** Title phải chứa ít nhất chừng này từ của truy vấn thì mới coi là khớp. */
export const MIN_COVERAGE = 0.8;

const VI = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
// Từ đệm trong câu hỏi ("làm sao", "như thế nào", "ra sao", "bao lâu"): title không cần lặp lại
const FILLER = new Set(["làm", "sao", "thế", "ra", "lâu", "đâu", "vậy", "nhỉ", "ạ", "à", "mà", "nên", "cần", "phải", "bị"]);

/** Tên miền của một kết quả. Link chuyển hướng của Google (google.com/goto?...) không cho biết trang thật, khi đó dùng trường domain. */
export const itemHost = (i: Pick<SerpTitle, "url" | "domain">) => (/^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/i.test(i.url) && i.domain ? hostOf(i.domain) : hostOf(i.url));
const isHost = (h: string, host: string) => h === host || h.endsWith("." + host);
const urlKey = (u: string) => {
  try {
    const x = new URL(u);
    return hostOf(u) + decodeURI(x.pathname).replace(/\/$/, "");
  } catch {
    return u;
  }
};

/** Tách từ để so khớp. Truy vấn gõ không dấu thì so không dấu ở cả hai phía. */
function words(s: string, accented: boolean): string[] {
  const t = tokens(s);
  return accented ? t : t.map((w) => fold(w)).filter(Boolean);
}

/**
 * Từ nào của truy vấn đã có trong title.
 * Tiếng Việt: một từ thường gồm hai tiếng, nên một tiếng chỉ tính là có khi nó đứng cạnh đúng tiếng bên cạnh trong truy vấn
 * ("chứng cứ" không được tính là đã có "chứng minh"), hoặc khi các tiếng hai bên nó đều đã khớp theo cặp.
 */
export function matchQuery(query: string, title: string): { coverage: number; missing: string[] } {
  const vi = VI.test(query);
  const q = words(query, vi).filter((w) => !FILLER.has(w));
  if (!q.length) return { coverage: 1, missing: [] };
  const t = words(title, vi);
  const set = new Set(t);
  const tight = t.join("");
  const text = ` ${t.join(" ")} `;
  const uni = q.map((w) => set.has(w) || (w.length >= 4 && tight.includes(w)));
  let covered = uni;
  if (vi && q.length > 1) {
    const pair = (i: number) => i >= 0 && i < q.length - 1 && text.includes(` ${q[i]} ${q[i + 1]} `);
    const strong = q.map((_, i) => uni[i] && (pair(i - 1) || pair(i)));
    covered = q.map((_, i) => strong[i] || (uni[i] && (i === 0 || strong[i - 1]) && (i === q.length - 1 || strong[i + 1])));
  }
  const missing: string[] = [];
  let run: string[] = [];
  q.forEach((w, i) => {
    if (!covered[i]) run.push(w);
    if ((covered[i] || i === q.length - 1) && run.length) {
      missing.push(run.join(" "));
      run = [];
    }
  });
  return { coverage: covered.filter(Boolean).length / q.length, missing };
}

/** Cụm từ xuất hiện ở từ 30% số title đang đứng đầu (ít nhất 2) mà title mình chưa có. */
export function commonPhrases(titles: string[], ownTitle: string, vi: boolean, max = 4): { phrase: string; count: number }[] {
  if (titles.length < 3) return [];
  const min = Math.max(2, Math.ceil(titles.length * 0.3));
  // Tiếng Việt tính từ cụm hai tiếng trở lên; lấy cụm dài nhất có thể để đọc được trọn ý
  const [lo, hi] = vi ? [2, 10] : [1, 8];
  const count = new Map<string, number>();
  for (const title of titles) {
    const t = words(title, vi);
    const seen = new Set<string>();
    for (let n = lo; n <= hi; n++) for (let i = 0; i + n <= t.length; i++) seen.add(t.slice(i, i + n).join(" "));
    for (const g of seen) count.set(g, (count.get(g) ?? 0) + 1);
  }
  const own = new Set(words(ownTitle, vi));
  const shown = new Set<string>();
  const out: { phrase: string; count: number }[] = [];
  // Cụm dài xét trước; cụm nào không thêm được từ mới so với title mình và các cụm đã chọn thì bỏ
  const ranked = [...count].filter(([, c]) => c >= min).sort((a, b) => b[0].split(" ").length - a[0].split(" ").length || b[1] - a[1]);
  for (const [phrase, c] of ranked) {
    const fresh = phrase.split(" ").filter((w) => !own.has(w) && !/^\d+$/.test(w));
    if (!fresh.length || fresh.every((w) => shown.has(w))) continue;
    fresh.forEach((w) => shown.add(w));
    out.push({ phrase, count: c });
  }
  return out.sort((a, b) => b.count - a.count).slice(0, max);
}

/** Chấm title của một trang theo truy vấn và kết quả tìm kiếm của truy vấn đó. */
export function evaluateTitle(title: string, pageUrl: string, siteDomain: string, serp: TitleSerp): TitleEval {
  const host = hostOf(siteDomain);
  const mine = serp.items.filter((i) => isHost(itemHost(i), host));
  const siteRank = mine.length ? Math.min(...mine.map((i) => i.rank)) : null;
  const pageRank = mine.find((i) => urlKey(i.url) === urlKey(pageUrl))?.rank ?? null;
  const seen = new Set<string>();
  const top = serp.items
    .filter((i) => !isHost(itemHost(i), host) && i.title)
    .sort((a, b) => a.rank - b.rank)
    .filter((i) => !seen.has(itemHost(i)) && seen.add(itemHost(i)));
  const { coverage, missing } = matchQuery(serp.query, title);
  const common = commonPhrases(top.map((i) => i.title), title, VI.test(serp.query));
  return { siteRank, pageRank, coverage, missing, common, top, off: serp.items.length > 0 && siteRank === null && coverage < MIN_COVERAGE };
}

/** Chi tiết lưu kèm lỗi audit, đọc được ở trang chi tiết check và trong bản đề xuất. */
export function titleIssueDetails(serp: TitleSerp, e: TitleEval): Record<string, unknown> {
  return {
    query: serp.query,
    query_source: serp.source === "keyword" ? "từ khóa đã duyệt" : "AI đoán từ nội dung trang",
    site_rank: "không có trong 10 kết quả đầu",
    title_missing: e.missing,
    top_common: e.common.map((c) => `${c.phrase} (${c.count}/${e.top.length} title)`),
    top_titles: e.top.slice(0, 5).map((t) => `#${t.rank} ${itemHost(t)}: ${t.title}`),
  };
}

export type TitleCandidate = { url: string; pageType: string; value: number; inlinks: number; lang: string | null; title: string | null };

/** Ngôn ngữ tìm kiếm của trang: theo thẻ lang của trang, không có thì theo project. */
export function searchLang(pageLang: string | null | undefined, projectLang: string): string {
  const m = /^[a-z]{2}/i.exec(pageLang ?? "");
  return (m ? m[0] : projectLang).toLowerCase();
}

/** Chọn trang đáng so title: trang dịch vụ và bài viết, trang cùng ngôn ngữ với project trước, giá trị cao trước. */
export function pickTitlePages<T extends TitleCandidate>(pages: T[], projectLang: string, limit: number): T[] {
  const own = (p: T) => (searchLang(p.lang, projectLang) === projectLang.toLowerCase() ? 1 : 0);
  return pages
    .filter((p) => p.title && ["service", "article", "other"].includes(p.pageType))
    .sort((a, b) => own(b) - own(a) || b.value - a.value || b.inlinks - a.inlinks || a.url.localeCompare(b.url))
    .slice(0, limit);
}
