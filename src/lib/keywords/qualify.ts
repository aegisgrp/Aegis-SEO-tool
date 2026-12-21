// Lọc từ khóa theo dịch vụ của khách: AI đọc website để lập danh sách dịch vụ, rồi chấm từng từ khóa
// (đúng dịch vụ hay không, người tìm muốn thuê hay chỉ tìm hiểu, nên dùng cho quảng cáo, trang dịch vụ hay bài blog).
import { z } from "zod";
import { sql } from "../db";
import { askAI } from "../ai";
import { fold } from "./text";

export type Fit = "core" | "adjacent" | "off";
export type Buyer = "hire" | "compare" | "research" | "info";
export type Usage = "ads" | "page" | "blog" | "skip";
export type ServiceItem = { name: string; url: string | null; seeds: string[] };
export type Services = { business: string; items: ServiceItem[]; source: "ai" | "manual"; at: string };

export const FIT_LABEL: Record<Fit, string> = { core: "Đúng dịch vụ", adjacent: "Liên quan", off: "Không liên quan" };
export const BUYER_LABEL: Record<Buyer, string> = { hire: "Muốn thuê", compare: "So sánh, hỏi giá", research: "Tìm hiểu thủ tục", info: "Thông tin chung" };
export const USAGE_LABEL: Record<Usage, string> = { ads: "Google Ads", page: "Trang dịch vụ", blog: "Bài blog", skip: "Không dùng" };

/** Tối đa số từ được tự duyệt mỗi project (mỗi từ đã duyệt được đo thứ hạng hằng tuần, tốn phí DataForSEO). */
export const AUTO_APPROVE_CAP = 60;
const BATCH = 120;

/**
 * Trạng thái mới của một từ khóa sau khi chấm. Chỉ đổi từ khóa đang là ứng viên:
 * từ người dùng đã tự duyệt hoặc tự bỏ thì giữ nguyên.
 */
export function decideStatus(current: string, fit: Fit, buyer: Buyer): "approved" | "rejected" | "candidate" | null {
  if (current !== "candidate") return null;
  if (fit === "off") return "rejected";
  if (fit === "core" && (buyer === "hire" || buyer === "compare")) return "approved";
  return null;
}

/** Cách dùng mặc định khi AI không trả lời rõ. */
export function defaultUsage(fit: Fit, buyer: Buyer): Usage {
  if (fit === "off") return "skip";
  if (fit === "core" && buyer === "hire") return "ads";
  if (fit === "core" && buyer === "compare") return "page";
  return "blog";
}

/** Từ phủ định gợi ý cho Google Ads: các từ hay xuất hiện ở truy vấn không có ý định thuê dịch vụ. */
const NEGATIVE_CANDIDATES = [
  "mẫu", "miễn phí", "free", "tải", "download", "pdf", "word", "doc", "tự làm", "cách tự", "là gì", "khái niệm", "định nghĩa",
  "tuyển dụng", "việc làm", "lương", "học", "khóa học", "giáo trình", "bài tập", "đề thi", "luận văn", "tiểu luận", "wiki",
];
export function negativeTerms(nonBuyerKeywords: string[], buyerKeywords: string[]): { term: string; count: number }[] {
  const has = (k: string, t: string) => ` ${fold(k)} `.includes(` ${fold(t)} `);
  return NEGATIVE_CANDIDATES.map((term) => ({
    term,
    count: nonBuyerKeywords.filter((k) => has(k, term)).length,
    clash: buyerKeywords.some((k) => has(k, term)),
  }))
    .filter((x) => x.count > 0 && !x.clash)
    .sort((a, b) => b.count - a.count)
    .map(({ term, count }) => ({ term, count }));
}

export function parseServicesText(text: string): ServiceItem[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 30)
    .map((l) => {
      const [name, url] = l.split("|").map((s) => s.trim());
      return { name: name.slice(0, 120), url: url && /^https?:\/\//.test(url) ? url : null, seeds: [] };
    })
    .filter((s) => s.name);
}

export async function loadServices(projectId: number): Promise<Services | null> {
  const [p] = await sql`select services from projects where id = ${projectId}`;
  const s = p?.services as Services | null;
  return s?.items?.length ? s : null;
}

/** AI đọc các trang của lần audit gần nhất để lập danh sách dịch vụ chính và từ khóa gốc cho từng dịch vụ. */
export async function deriveServices(projectId: number): Promise<Services> {
  const [p] = await sql`select name, domain, brand_name, industry, region, language_code from projects where id = ${projectId}`;
  const [run] = await sql`select id from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  if (!run) throw new Error("Chưa có lần quét website nào xong. Bấm Quét lại ở trang Website trước.");
  const pages = await sql`
    select coalesce(final_url, url) as url, page_type, title, meta_description, h1
    from pages where run_id = ${run.id} and status = 200 and title is not null
    order by case page_type when 'home' then 0 when 'service' then 1 when 'other' then 2 else 3 end, length(url)
    limit 80`;
  if (!pages.length) throw new Error("Lần quét gần nhất không có trang nào đọc được.");
  const res = await askAI({
    projectId,
    operation: "keywords.qualify",
    system:
      "Bạn là chuyên gia SEO và Google Ads. Từ danh sách trang của một website, xác định doanh nghiệp làm gì và các dịch vụ chính họ bán. " +
      "Chỉ ghi dịch vụ có trang hoặc được nêu rõ trên website, không suy đoán thêm. Viết tiếng Việt.",
    prompt:
      `Website: ${p.name} (${p.domain}). Ngành: ${p.industry ?? "chưa nhập"}. Khu vực: ${p.region ?? "chưa nhập"}. Ngôn ngữ tìm kiếm: ${p.language_code}.\n\n` +
      `Các trang (URL | loại | title | H1 | mô tả):\n` +
      pages.map((x) => `${x.url} | ${x.page_type ?? "-"} | ${x.title ?? ""} | ${(x.h1 ?? []).slice(0, 2).join(" / ")} | ${(x.meta_description ?? "").slice(0, 160)}`).join("\n") +
      `\n\nTrả về: business (1 câu mô tả doanh nghiệp làm gì, cho ai), và 3 đến 15 dịch vụ chính. Mỗi dịch vụ: name (ngắn, theo cách khách hàng gọi), ` +
      `url (trang dịch vụ tương ứng nếu có trong danh sách, không có thì để chuỗi rỗng), seeds (2 đến 3 từ khóa gốc mà người cần thuê dịch vụ này hay gõ trên Google, đúng ngôn ngữ tìm kiếm).`,
    schema: z.object({
      business: z.string(),
      items: z.array(z.object({ name: z.string(), url: z.string(), seeds: z.array(z.string()) })),
    }),
    effort: "medium",
    maxTokens: 8000,
  });
  if (!res) throw new Error("Chưa có kết nối AI. Vào trang Mô hình AI để kết nối Claude hoặc GPT.");
  const known = new Set(pages.map((x) => x.url));
  const services: Services = {
    business: res.business.slice(0, 400),
    items: res.items.slice(0, 15).map((s) => ({
      name: s.name.slice(0, 120),
      url: known.has(s.url) ? s.url : null,
      seeds: s.seeds.map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 3),
    })),
    source: "ai",
    at: new Date().toISOString(),
  };
  await sql`update projects set services = ${sql.json(services as any)} where id = ${projectId}`;
  return services;
}

const ItemSchema = z.object({
  i: z.number(),
  fit: z.enum(["core", "adjacent", "off"]),
  service: z.string(),
  buyer: z.enum(["hire", "compare", "research", "info"]),
  use: z.enum(["ads", "page", "blog", "skip"]),
  note: z.string(),
});

export type QualifyResult = { checked: number; approved: number; rejected: number; byUsage: Record<Usage, number> };

/** Chấm các từ khóa chưa chấm (hoặc tất cả nếu all), cập nhật trạng thái các từ còn là ứng viên. */
export async function qualifyKeywords(
  projectId: number,
  opts: { all?: boolean; onProgress?: (msg: string) => Promise<void> | void } = {},
): Promise<QualifyResult> {
  const services = (await loadServices(projectId)) ?? (await deriveServices(projectId));
  const [p] = await sql`select name, domain, industry, region from projects where id = ${projectId}`;
  const rows = await sql`
    select id, keyword, status, volume, cpc from keywords
    where project_id = ${projectId} and status <> 'rejected' ${opts.all ? sql`` : sql`and qualified_at is null`}
    order by priority_score desc nulls last, volume desc nulls last
    limit 3000`;
  const out: QualifyResult = { checked: 0, approved: 0, rejected: 0, byUsage: { ads: 0, page: 0, blog: 0, skip: 0 } };
  if (!rows.length) return out;
  const [cur] = await sql`select count(*)::int as n from keywords where project_id = ${projectId} and status = 'approved'`;
  let approveLeft = Math.max(0, AUTO_APPROVE_CAP - cur.n);
  const names = services.items.map((s) => s.name);
  const system =
    "Bạn là chuyên gia SEO và Google Ads. Phân loại từ khóa tìm kiếm cho một doanh nghiệp dịch vụ, để chỉ giữ lại người có nhu cầu dùng dịch vụ của họ. Ghi chú tối đa 12 từ, tiếng Việt.";
  const context =
    `Doanh nghiệp: ${p.name} (${p.domain}). ${services.business}\nNgành: ${p.industry ?? "-"}. Khu vực: ${p.region ?? "-"}.\n` +
    `Dịch vụ của họ:\n${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}\n\n` +
    `Với mỗi từ khóa, trả về:\n` +
    `- fit: core nếu người tìm cần đúng một dịch vụ trong danh sách; adjacent nếu cùng lĩnh vực, viết bài để thu hút được nhưng không bán trực tiếp; off nếu không liên quan, khác lĩnh vực, hoặc là tên thương hiệu của đơn vị khác.\n` +
    `- service: tên dịch vụ khớp, chép đúng như danh sách; không khớp thì chuỗi rỗng.\n` +
    `- buyer: hire nếu người tìm muốn thuê hoặc liên hệ đơn vị làm (dịch vụ, công ty, luật sư, văn phòng, báo giá, ở đâu, uy tín); compare nếu đang so sánh, hỏi chi phí, phí, giá; research nếu đang tìm hiểu thủ tục, hồ sơ, điều kiện, thời gian (có thể cần dịch vụ sau); info nếu chỉ tra cứu thông tin chung, tìm mẫu miễn phí, tự làm.\n` +
    `- use: ads nếu đáng chạy Google Ads (core và hire, hoặc core và compare có giá trị); page nếu nên có trang dịch vụ hoặc landing page nhắm vào; blog nếu nên viết bài blog; skip nếu không dùng.\n` +
    `- note: lý do ngắn.\n\nTừ khóa:\n`;
  const allowed = new Set(names);
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    await opts.onProgress?.(`Chấm từ khóa ${i + 1}–${i + chunk.length} / ${rows.length}`);
    const res = await askAI({
      projectId,
      operation: "keywords.qualify",
      system,
      prompt: context + chunk.map((k, j) => `${j + 1}. ${k.keyword}`).join("\n"),
      schema: z.object({ items: z.array(ItemSchema) }),
      effort: "low",
      maxTokens: 16000,
    });
    if (!res) throw new Error("Chưa có kết nối AI. Vào trang Mô hình AI để kết nối Claude hoặc GPT.");
    const by = new Map(res.items.map((x) => [x.i, x]));
    await sql.begin(async (tx) => {
      for (const [j, k] of chunk.entries()) {
        const r = by.get(j + 1);
        if (!r) continue;
        const service = allowed.has(r.service) ? r.service : null;
        const fit: Fit = r.fit === "core" && !service ? "adjacent" : r.fit;
        const usage: Usage = fit === "off" ? "skip" : r.use === "skip" ? defaultUsage(fit, r.buyer) : r.use;
        let next = decideStatus(k.status, fit, r.buyer);
        if (next === "approved") {
          if (approveLeft > 0) approveLeft--;
          else next = null;
        }
        await tx`
          update keywords set fit = ${fit}, service = ${service}, buyer = ${r.buyer}, usage = ${usage},
            qualify_note = ${r.note.slice(0, 200)}, qualified_at = now(),
            status = coalesce(${next}::text, status), is_priority = case when ${next === "rejected"} then false else is_priority end
          where id = ${k.id}`;
        out.checked++;
        out.byUsage[usage]++;
        if (next === "approved") out.approved++;
        if (next === "rejected") out.rejected++;
      }
    });
  }
  return out;
}
