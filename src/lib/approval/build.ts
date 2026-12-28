// Soạn một đợt duyệt: việc sửa các trang đang có (từ audit) và chủ đề bài viết mới (từ từ khóa blog).
import { sql } from "../db";
import { prepareFixItems } from "../content/fix-doc";
import { OWNER_LABEL } from "../checks/guide";
import { detailText } from "../recommendations";
import { proposeTopics } from "./topics";
import { readSettings } from "./logic";
import type { ItemKind, Section, TagRow, WebBody } from "./types";

const SEVERITY: Record<string, string> = { error: "Cần sửa ngay", warning: "Nên sửa", notice: "Cải thiện thêm" };
const EFFORT: Record<string, string> = { S: "Nhỏ", M: "Vừa", L: "Lớn" };

type NewItem = { section: Section; kind: ItemKind; ref: string | null; title: string; body: object };

async function webItems(projectId: number, note: string, progress: (m: string) => Promise<void>, warnings: string[]): Promise<NewItem[]> {
  const f = await prepareFixItems(projectId, note, progress);
  warnings.push(...f.warnings);
  const out: NewItem[] = [];

  // Title và meta: một mục duy nhất, mỗi trang một dòng
  const tagRows: TagRow[] = [];
  for (const it of f.items.filter((i) => i.kind !== "other")) {
    for (const r of it.rows) {
      if (!r.page_url || !f.need.has(r.page_url) || tagRows.some((x) => x.url === r.page_url)) continue;
      const page = f.pageMap.get(r.page_url);
      const rw = f.rewrites.get(r.page_url);
      const issues = f.items.filter((i) => i.kind !== "other").flatMap((i) => i.rows.filter((x) => x.page_url === r.page_url).map((x) => `${i.kind === "title" ? "Title" : "Mô tả"}: ${String(x.details?.issue ?? "").toLowerCase()}`));
      tagRows.push({
        url: r.page_url,
        query: f.serps.get(r.page_url)?.query ?? null,
        oldTitle: page?.title ?? null,
        oldMeta: page?.meta_description ?? null,
        title: rw?.title || page?.title || "",
        meta: rw?.meta || page?.meta_description || "",
        issue: issues.join("; "),
      });
    }
  }
  if (tagRows.length) {
    const tags = f.items.find((i) => i.kind === "title") ?? f.items.find((i) => i.kind === "meta")!;
    out.push({
      section: "web",
      kind: "tags",
      ref: "tags",
      title: `Viết lại tiêu đề và mô tả hiện trên Google cho ${tagRows.length} trang`,
      body: {
        why: "Tiêu đề và mô tả là dòng chữ người dùng thấy trên Google trước khi bấm vào. Tiêu đề mới mở đầu bằng câu người dùng thật sự gõ khi tìm chủ đề đó (đối chiếu với các kết quả đang đứng đầu Google), dài vừa đủ để không bị cắt chữ. Không đổi đường dẫn, H1 hay nội dung bài.",
        steps: ["Dán tiêu đề mới vào trường Tiêu đề SEO và mô tả mới vào trường Mô tả SEO của đúng trang.", "Giữ nguyên đường dẫn, H1 và nội dung trang.", "Nếu mẫu trang tự thêm tên thương hiệu vào cuối tiêu đề, đặt để không bị thêm hai lần."],
        verify: "Mở từng trang, xem mã nguồn: thẻ title và meta description đúng như bảng.",
        owner: OWNER_LABEL.dev,
        severity: SEVERITY[tags.severity],
        effort: EFFORT[tags.effort],
        rows: tagRows,
      } satisfies WebBody,
    });
  }

  // Việc chính: mỗi nhóm lỗi một mục
  for (const it of f.main.filter((i) => i.kind === "other")) {
    const guide = f.guideOf(it);
    const steps = (it.id ? f.steps.get(it.id) : undefined) ?? [it.fix];
    out.push({
      section: "web",
      kind: "fix",
      ref: it.id ?? null,
      title: it.title,
      body: {
        why: it.why,
        steps,
        verify: guide?.verify,
        owner: guide ? OWNER_LABEL[guide.owner] : undefined,
        severity: SEVERITY[it.severity],
        effort: EFFORT[it.effort],
        pages: it.rows.filter((r) => r.page_url).slice(0, 40).map((r) => ({ url: r.page_url!, detail: detailText(r.details) || undefined })),
      } satisfies WebBody,
    });
  }

  // Cải thiện nhỏ gom thành một mục để khách không phải duyệt từng việc kỹ thuật
  const minor = f.extra.filter((i) => i.kind === "other");
  if (minor.length) {
    out.push({
      section: "web",
      kind: "minor",
      ref: "minor",
      title: `Các cải thiện kỹ thuật nhỏ (${minor.length} việc)`,
      body: {
        why: "Các việc nhỏ, không gấp, giúp Google đọc trang tốt hơn. Aegis kiểm và báo kết quả trong báo cáo tháng.",
        owner: OWNER_LABEL.dev,
        severity: SEVERITY.notice,
        list: minor.map((i) => ({ title: i.title, fix: i.fix, examples: i.rows.map((r) => r.page_url).filter(Boolean).slice(0, 3) as string[] })),
      } satisfies WebBody,
    });
  }
  return out;
}

/** Chạy trong worker: soạn các mục của một đợt duyệt. */
export async function buildRound(roundId: number, progress: (m: string) => Promise<void>) {
  const [r] = await sql`select * from approval_rounds where id = ${roundId}`;
  if (!r) return;
  const s = readSettings(r.settings);
  const warnings: string[] = [];
  const note = r.note ?? "";
  const [run] = await sql`select id from crawl_runs where project_id = ${r.project_id} and status = 'done' limit 1`;
  let web: NewItem[] = [];
  if (run) web = await webItems(r.project_id, note, progress, warnings);
  else warnings.push("Chưa có lần quét website nào hoàn thành nên chưa có việc sửa web. Chạy Site Audit rồi tạo đợt mới, hoặc thêm việc bằng tay.");
  await progress("Chọn chủ đề bài viết mới");
  const topics = await proposeTopics(r.project_id, s.postsPerWeek * s.weeks, note, progress, warnings);
  const items: NewItem[] = [...web, ...topics.map((t) => ({ section: "content" as const, kind: "topic" as const, ref: t.ref, title: t.title, body: t.body }))];
  await sql.begin(async (tx) => {
    await tx`delete from approval_items where round_id = ${roundId}`;
    let ord = 0;
    for (const it of items) {
      await tx`insert into approval_items (round_id, section, kind, ord, ref, title, body) values (${roundId}, ${it.section}, ${it.kind}, ${ord++}, ${it.ref}, ${it.title}, ${tx.json(it.body as any)})`;
    }
    await tx`update approval_rounds set status = 'draft', warnings = ${tx.json(warnings)}, error = null, updated_at = now() where id = ${roundId}`;
  });
}
