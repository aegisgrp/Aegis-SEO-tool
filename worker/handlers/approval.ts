import { sql } from "@/lib/db";
import { getAgency } from "@/lib/settings";
import { buildRound } from "@/lib/approval/build";
import { contentXlsx, devDocx } from "@/lib/approval/export";
import { readSettings } from "@/lib/approval/logic";
import { verifyRound } from "@/lib/approval/verify";
import { reviseTopic } from "@/lib/approval/topics";
import type { ApprovalItem } from "@/lib/approval/types";
import type { Handler } from "../types";

const err = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 500);

/** Soạn các mục của một đợt duyệt: việc sửa web từ audit và chủ đề bài mới từ từ khóa blog. */
export const approvalBuild: Handler = async (job, ctx) => {
  const id = Number(job.payload?.roundId);
  const [r] = await sql`select id from approval_rounds where id = ${id}`;
  if (!r) return ctx.progress("Đợt duyệt đã bị xóa");
  try {
    await buildRound(id, ctx.progress);
    await ctx.progress("Xong");
  } catch (e) {
    await sql`update approval_rounds set status = 'failed', error = ${err(e)}, updated_at = now() where id = ${id}`;
    throw e;
  }
};

/** Xuất file Excel cho content và file Word cho dev từ các mục đã duyệt. */
export const approvalExport: Handler = async (job, ctx) => {
  const id = Number(job.payload?.roundId);
  const [r] = await sql`select r.*, p.name, p.brand_name, p.domain from approval_rounds r join projects p on p.id = r.project_id where r.id = ${id}`;
  if (!r) return ctx.progress("Đợt duyệt đã bị xóa");
  try {
    const items = (await sql`select * from approval_items where round_id = ${id} order by ord`) as unknown as ApprovalItem[];
    const agency = await getAgency();
    const info = { brand: r.brand_name || String(r.name).replace(/\s*\(.*\)$/, ""), domain: r.domain, agency: agency.name || "Aegis" };
    const round = { id, title: r.title, lockedAt: r.locked_at, clientName: r.client_name, settings: readSettings(r.settings) };
    await ctx.progress("Xuất file Excel cho content");
    const xlsx = await contentXlsx(items, round, info);
    await ctx.progress("Xuất file Word cho dev");
    const docx = await devDocx(items, round, info);
    for (const [kind, bytes] of [["content_xlsx", xlsx], ["dev_docx", docx]] as const) {
      await sql`insert into approval_files (round_id, kind, bytes) values (${id}, ${kind}, ${bytes})
        on conflict (round_id, kind) do update set bytes = excluded.bytes, created_at = now()`;
    }
    await sql`update approval_rounds set export_status = 'ready', export_error = null, updated_at = now() where id = ${id}`;
    await ctx.progress("Xong");
  } catch (e) {
    await sql`update approval_rounds set export_status = 'failed', export_error = ${err(e)}, updated_at = now() where id = ${id}`;
    throw e;
  }
};

/** Nghiệm thu: quét lại các trang trong file dev và so với audit mới. */
export const approvalVerify: Handler = async (job, ctx) => {
  const id = Number(job.payload?.roundId);
  const [r] = await sql`select id from approval_rounds where id = ${id}`;
  if (!r) return ctx.progress("Đợt duyệt đã bị xóa");
  const res = await verifyRound(id, ctx.progress);
  await sql`update approval_rounds set verify = ${sql.json(res as any)}, updated_at = now() where id = ${id}`;
  await ctx.progress("Xong");
};

/** AI viết lại một chủ đề theo góp ý "Cần sửa" của khách. Nhân viên xem lại rồi bấm "Đã sửa, đưa vào file". */
export const approvalRevise: Handler = async (job, ctx) => {
  const roundId = Number(job.payload?.roundId);
  const itemId = Number(job.payload?.itemId);
  const [it] = await sql`select i.*, r.project_id, r.status as round_status from approval_items i join approval_rounds r on r.id = i.round_id where i.id = ${itemId} and i.round_id = ${roundId}`;
  if (!it || it.kind !== "topic") return ctx.progress("Không còn mục này");
  if (it.round_status !== "draft" && it.round_status !== "sent") return ctx.progress("Đợt đã chốt, không sửa");
  if (!it.comment) return ctx.progress("Khách chưa ghi góp ý");
  await ctx.progress("AI viết lại chủ đề theo góp ý");
  const r = await reviseTopic(it.project_id, { title: it.title, ...(it.body ?? {}) }, it.comment);
  if (!r) throw new Error("Chưa kết nối AI hoặc AI chưa trả lời.");
  await sql`update approval_items set title = ${r.title}, ref = ${r.body.mainKeyword}, body = ${sql.json({ ...r.body, aiRevisedFrom: it.title } as any)} where id = ${itemId}`;
  await ctx.progress("Xong");
};
