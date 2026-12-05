import { sql } from "@/lib/db";
import { discoverProfiles } from "@/lib/social/discover";
import { runBrandScan } from "@/lib/social/scan";
import type { Handler } from "../types";

/** Tìm kênh mạng xã hội từ website (miễn phí). */
export const brandDiscover: Handler = async (job, ctx) => {
  const r = await discoverProfiles(job.project_id!);
  await ctx.progress(`Tìm thấy ${r.found} kênh, ${r.added} kênh mới chờ xác nhận`);
};

/** Quét các kênh đã xác nhận và chấm điểm thương hiệu. Một kênh lỗi không làm hỏng cả lượt quét. */
export const brandScan: Handler = async (job, ctx) => {
  const scanId = Number(job.payload?.scanId);
  try {
    const r = await runBrandScan(job.project_id!, scanId, ctx.progress);
    await ctx.progress(`Xong: điểm ${r.score ?? "chưa chấm"}, ${r.channels} kênh${r.failed ? `, ${r.failed} kênh lỗi` : ""}, ${r.recs} đề xuất`);
  } catch (e) {
    await sql`update brand_scans set status = 'failed', error = ${String((e as Error).message).slice(0, 500)}, finished_at = now() where id = ${scanId}`;
    throw e;
  }
};
