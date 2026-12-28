import { z } from "zod";
import { sql } from "../db";
import { fetchUrl } from "../connectors/http";
import { parsePage, normalizeText, sameSite } from "../crawler/parse";
import { dfsEnabled, serpLive, type Serp } from "../connectors/dataforseo";
import { askAI } from "../ai";
import { isQuestion, jaccard, tokenSet, tokens } from "./text";

export type BriefOutlineItem = { h2: string; h3: string[]; notes: string };
export type BriefContent = {
  keyword: string;
  generated_by: "claude" | "heuristic";
  serp: { source: "snapshot" | "live" | "manual" | "none"; fetched_at: string | null; features: string[] };
  title_options: string[];
  meta_description: string;
  outline: BriefOutlineItem[];
  questions: string[];
  target_word_count: number;
  angle: string;
  gaps: string[];
  cta: string;
  internal_links: { url: string; title: string; score: number }[];
  competitors: { url: string; title: string; words: number; h2_count: number; schema: string[]; error?: string }[];
  notes?: string[];
};

type Progress = (msg: string) => Promise<void> | void;

async function getSerp(projectId: number, keyword: string, market: { location_code: number; language_code: string; device: string }): Promise<{ serp: Serp | null; source: BriefContent["serp"]["source"]; fetched_at: string | null }> {
  const [snap] = await sql`
    select items, features, fetched_at from serp_snapshots
    where project_id = ${projectId} and lower(keyword) = lower(${keyword}) and fetched_at > now() - interval '14 days'
    order by fetched_at desc limit 1`;
  if (snap) {
    return {
      serp: { keyword, items: snap.items, features: snap.features ?? [], aiOverview: (snap.features ?? []).includes("ai_overview"), aiOverviewRefs: [] },
      source: "snapshot",
      fetched_at: new Date(snap.fetched_at).toISOString(),
    };
  }
  if (!dfsEnabled()) return { serp: null, source: "none", fetched_at: null };
  const serp = await serpLive(keyword, market, projectId, 10);
  await sql`
    insert into serp_snapshots (project_id, keyword, location_code, language_code, device, items, features)
    values (${projectId}, ${keyword}, ${market.location_code}, ${market.language_code}, ${market.device}, ${sql.json(serp.items as any)}, ${serp.features})`;
  return { serp, source: "live", fetched_at: new Date().toISOString() };
}

type CompetitorPage = { url: string; title: string; words: number; headings: { level: number; text: string }[]; schema: string[] };

async function fetchCompetitors(urls: string[], progress?: Progress): Promise<{ ok: CompetitorPage[]; failed: { url: string; error: string }[] }> {
  const ok: CompetitorPage[] = [];
  const failed: { url: string; error: string }[] = [];
  for (const url of urls) {
    if (ok.length >= 6) break;
    await progress?.(`Đọc trang đối thủ ${ok.length + 1}: ${url}`);
    const r = await fetchUrl(url, { timeoutMs: 20000 });
    if (r.status !== 200 || !r.body) {
      failed.push({ url, error: `HTTP ${r.status || r.error}` });
      continue;
    }
    const d = parsePage(r.body, r.finalUrl);
    if (d.wordCount < 100) {
      failed.push({ url, error: "nội dung quá ít hoặc cần render JavaScript" });
      continue;
    }
    ok.push({ url: r.finalUrl, title: d.title ?? url, words: d.wordCount, headings: d.headings.filter((h) => h.level >= 2 && h.level <= 3 && h.text.length > 2), schema: d.schemaTypes });
  }
  return { ok, failed };
}

async function internalLinkSuggestions(projectId: number, keyword: string) {
  const [run] = await sql`select id from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  if (!run) return [];
  const pages = await sql`select url, title, h1, page_type from pages where run_id = ${run.id} and status = 200 and title is not null and (data->>'indexable')::boolean is not false`;
  const kw = tokens(keyword);
  if (!kw.length) return [];
  const scored = pages
    .map((p) => {
      const t = tokenSet(`${p.title} ${(p.h1 ?? []).join(" ")}`);
      const shared = kw.filter((w) => t.has(w)).length;
      const bonus = p.page_type === "service" ? 0.15 : 0;
      return { url: p.url as string, title: p.title as string, score: Math.round((shared / kw.length + bonus) * 100) / 100 };
    })
    .filter((x) => x.score >= 0.3)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 8);
}

function median(nums: number[]) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Dàn ý từ tần suất heading của đối thủ (dùng khi chưa có Claude). */
const BOILERPLATE = /^(navigation|menu|main menu|footer|header|sidebar|search|tìm kiếm|liên hệ|contact( us)?|follow us|theo dõi|newsletter|subscribe|đăng ký nhận tin|disclaimer|legal|related (posts|articles)|bài viết liên quan|tin liên quan|tags?|categories|danh mục|chuyên mục|share|chia sẻ|comments?|bình luận|leave a reply|để lại bình luận|recent posts|bài viết mới|about us|về chúng tôi|quick links|liên kết|our (team|offices?)|văn phòng|copyright)$/i;

function isBoilerplate(text: string): boolean {
  const t = normalizeText(text).replace(/[^\p{L}\p{N}\s]/gu, "").trim();
  if (!t || BOILERPLATE.test(t)) return true;
  if (tokens(t).length < 2) return true;
  return text === text.toUpperCase() && text.length < 40 && /\p{L}/u.test(text);
}

function heuristicOutline(keyword: string, comps: CompetitorPage[], lang: string): { outline: BriefOutlineItem[]; gaps: string[] } {
  type G = { text: string; set: Set<string>; pages: Set<string>; h3: string[] };
  const groups: G[] = [];
  const hosts = new Set(comps.map((c) => new URL(c.url).hostname.replace(/^www\./, "")));
  comps.forEach((c) => {
    const ci = new URL(c.url).hostname.replace(/^www\./, ""); // mỗi domain chỉ tính một lần
    let current: G | null = null;
    for (const h of c.headings) {
      if (isBoilerplate(h.text)) continue;
      const set = tokenSet(h.text);
      if (!set.size) continue;
      if (h.level === 2) {
        let g = groups.find((x) => jaccard(x.set, set) >= 0.5);
        if (!g) {
          g = { text: h.text, set, pages: new Set(), h3: [] };
          groups.push(g);
        }
        g.pages.add(ci);
        current = g;
      } else if (current && current.h3.length < 6 && !current.h3.some((x) => jaccard(tokenSet(x), set) >= 0.5)) {
        current.h3.push(h.text);
      }
    }
  });
  const ranked = groups.filter((g) => g.text.length < 120).sort((a, b) => b.pages.size - a.pages.size);
  const minShare = hosts.size >= 2 ? 2 : 1;
  const common = ranked.filter((g) => g.pages.size >= minShare).slice(0, 8);
  const outline: BriefOutlineItem[] = common.map((g) => ({ h2: g.text, h3: g.h3.slice(0, 4), notes: `Có ở ${g.pages.size}/${hosts.size} site đối thủ.` }));
  if (outline.length < 4) {
    const vi = lang !== "en";
    const base = vi
      ? [`${cap(keyword)} là gì?`, `Khi nào cần ${keyword}?`, `Quy trình ${keyword}`, `Chi phí và thời gian`, `Hồ sơ, giấy tờ cần chuẩn bị`, `Những lỗi thường gặp`, `Câu hỏi thường gặp`]
      : [`What is ${keyword}?`, `When do you need ${keyword}?`, `Step-by-step process`, `Costs and timeline`, `Documents you need`, `Common mistakes`, `FAQ`];
    for (const b of base) if (outline.length < 7 && !outline.some((o) => jaccard(tokenSet(o.h2), tokenSet(b)) >= 0.5)) outline.push({ h2: b, h3: [], notes: "Mục gợi ý theo mẫu, kiểm tra lại với SERP." });
  }
  const gaps = hosts.size >= 2 ? ranked.filter((g) => g.pages.size === 1).slice(0, 5).map((g) => g.text) : [];
  return { outline, gaps };
}

/** Tạo brief cho một từ khóa. extraUrls: URL đối thủ nhập tay (dùng khi chưa có DataForSEO). */
export async function generateBrief(projectId: number, keyword: string, extraUrls: string[] = [], progress?: Progress): Promise<BriefContent> {
  const [p] = await sql`select * from projects where id = ${projectId}`;
  const market = { location_code: p.location_code, language_code: p.language_code, device: p.device };
  const notes: string[] = [];

  await progress?.("Lấy SERP top 10");
  let serpInfo: Awaited<ReturnType<typeof getSerp>> = { serp: null, source: "none", fetched_at: null };
  try {
    serpInfo = await getSerp(projectId, keyword, market);
  } catch (e: any) {
    notes.push(`Không lấy được SERP: ${e.message}`);
  }
  const serpUrls = (serpInfo.serp?.items ?? []).filter((i) => !sameSite(i.url, p.domain)).slice(0, 8).map((i) => i.url);
  const urls = [...new Set([...extraUrls.filter(Boolean), ...serpUrls])];
  if (!serpInfo.serp && !extraUrls.length) notes.push("Chưa có SERP (cần DataForSEO) và chưa nhập URL đối thủ, dàn ý dựa trên mẫu chung.");
  const source = serpInfo.serp ? serpInfo.source : extraUrls.length ? "manual" : "none";

  const { ok: comps, failed } = await fetchCompetitors(urls, progress);
  await progress?.("Tìm link nội bộ phù hợp");
  const internal = await internalLinkSuggestions(projectId, keyword);

  const allHeadings = comps.flatMap((c) => c.headings.map((h) => h.text));
  const questions = [...new Map(allHeadings.filter(isQuestion).map((q) => [normalizeText(q), q])).values()].slice(0, 12);
  const medWords = median(comps.map((c) => c.words));
  const target = medWords ? Math.max(600, Math.round((medWords * 1.1) / 100) * 100) : 1200;
  const lang = p.language_code;
  const year = new Date().getFullYear();

  const competitors = [
    ...comps.map((c) => ({ url: c.url, title: c.title, words: c.words, h2_count: c.headings.filter((h) => h.level === 2).length, schema: c.schema })),
    ...failed.map((f) => ({ url: f.url, title: f.url, words: 0, h2_count: 0, schema: [], error: f.error })),
  ];
  const serpMeta = { source, fetched_at: serpInfo.fetched_at, features: serpInfo.serp?.features ?? [] } as BriefContent["serp"];

  // Có Claude: tổng hợp brief
  await progress?.("Soạn brief");
  const schema = z.object({
    title_options: z.array(z.string()),
    meta_description: z.string(),
    outline: z.array(z.object({ h2: z.string(), h3: z.array(z.string()), notes: z.string() })),
    questions: z.array(z.string()),
    target_word_count: z.number(),
    angle: z.string(),
    gaps: z.array(z.string()),
    cta: z.string(),
  });
  try {
    const ai = await askAI({
      projectId,
      operation: "content.brief",
      system:
        "Bạn là biên tập viên SEO cấp cao, soạn brief cho người viết. Viết bằng ngôn ngữ của thị trường đo. Không bịa số liệu, quy định pháp luật hay tên cơ quan; chỗ cần số liệu thì ghi 'cần chuyên gia xác nhận'. Không dùng dấu gạch ngang dài.",
      prompt: [
        `Từ khóa chính: ${keyword}`,
        `Thị trường: ${p.country}, ngôn ngữ ${lang}. Website khách: ${p.domain}`,
        `Tính năng SERP: ${serpMeta.features.join(", ") || "không rõ"}`,
        `Độ dài trung vị của đối thủ: ${medWords || "không rõ"} từ`,
        `Title của các kết quả đang đứng đầu cho từ khóa này:\n${(serpInfo.serp?.items ?? []).filter((i) => !sameSite(i.url, p.domain) && i.title).slice(0, 10).map((i) => `- ${i.title}`).join("\n") || "(chưa có)"}`,
        "Dàn ý của các trang đối thủ trong top:",
        ...comps.map((c, i) => `#${i + 1} ${c.title} (${c.words} từ)\n${c.headings.map((h) => `${"  ".repeat(h.level - 2)}H${h.level}: ${h.text}`).join("\n")}`),
        `Trang nội bộ có thể link tới:\n${internal.map((x) => `- ${x.title} ${x.url}`).join("\n") || "(chưa có)"}`,
        "Yêu cầu: 3 phương án title 50 đến 65 ký tự, mở đầu bằng từ khóa theo đúng cách người dùng gõ, cùng dạng với title của các kết quả đang đứng đầu (cách làm, hướng dẫn, câu hỏi, dịch vụ) nhưng không chép nguyên văn và không đặt kiểu tít báo; meta description tối đa 160 ký tự; dàn ý H2/H3 có ghi chú nội dung cần viết; câu hỏi thường gặp; số từ mục tiêu; góc tiếp cận khác biệt; các khoảng trống đối thủ chưa nói; gợi ý CTA.",
      ].join("\n\n"),
      schema,
      effort: "medium",
      maxTokens: 12000,
    });
    if (ai) {
      return {
        keyword,
        generated_by: "claude",
        serp: serpMeta,
        ...ai,
        title_options: ai.title_options.slice(0, 3),
        target_word_count: Math.round(ai.target_word_count || target),
        internal_links: internal,
        competitors,
        notes,
      };
    }
  } catch (e: any) {
    notes.push(`Claude lỗi, dùng brief theo mẫu: ${e.message}`);
  }

  // Không có Claude: brief theo tần suất heading
  const { outline, gaps } = heuristicOutline(keyword, comps, lang);
  const K = cap(keyword);
  const title_options =
    lang === "en"
      ? [`${K}: A Complete Guide for ${year}`, `${K}: Process, Costs and Timeline`, `${K} Explained: What You Need to Know`]
      : [`${K}: Hướng dẫn đầy đủ, cập nhật ${year}`, `${K}: Quy trình, chi phí và thời gian`, `${K} là gì? Những điều cần biết trước khi làm`];
  return {
    keyword,
    generated_by: "heuristic",
    serp: serpMeta,
    title_options,
    meta_description:
      lang === "en"
        ? `${K}: step-by-step process, costs, timeline and common mistakes. Get expert advice before you start.`.slice(0, 160)
        : `${K}: quy trình từng bước, chi phí, thời gian và lỗi thường gặp. Nhận tư vấn từ chuyên gia trước khi bắt đầu.`.slice(0, 160),
    outline,
    questions,
    target_word_count: target,
    angle: comps.length
      ? `Bao quát các mục đối thủ đều có, bổ sung ví dụ thực tế và ý kiến chuyên gia mà ${comps.length} trang top chưa có.`
      : "Viết từ kinh nghiệm thực tế của khách hàng; bổ sung ví dụ, số liệu đã được chuyên gia xác nhận.",
    gaps,
    cta: lang === "en" ? "Contact our team for a free consultation." : "Liên hệ đội ngũ chuyên gia để được tư vấn miễn phí.",
    internal_links: internal,
    competitors,
    notes,
  };
}
