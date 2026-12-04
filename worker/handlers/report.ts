import { buildReport } from "@/lib/content/report";
import type { Handler } from "../types";

/** payload: { period: 'YYYY-MM' } */
export const reportGenerate: Handler = async (job, ctx) => {
  await buildReport(job.project_id!, String(job.payload.period), ctx.progress);
};
