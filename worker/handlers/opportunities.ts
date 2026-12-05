import { detectOpportunities } from "@/lib/opportunities/run";
import type { Handler } from "../types";

/** Tìm cơ hội tăng trưởng từ Search Console (và từ khóa đối thủ khi được yêu cầu), đo lại việc đã xong. */
export const opportunitiesDetect: Handler = async (job, ctx) => {
  const r = await detectOpportunities(job.project_id!, { gap: Boolean(job.payload?.gap), refresh: Boolean(job.payload?.refresh) }, ctx.progress);
  if (!r.hasData && !r.written) return ctx.progress("Chưa có số liệu Search Console theo trang. Kết nối Search Console rồi chạy lại.");
  await ctx.progress(`Xong: ${r.written} cơ hội, ${r.closed} mục tự đóng${r.measured ? `, ${r.measured} việc đã đo kết quả` : ""}`);
};
