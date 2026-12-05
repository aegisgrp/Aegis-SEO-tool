import { sql } from "@/lib/db";
import { detectProjectSiteKind, ensureSteps } from "@/lib/recommendations";
import type { Handler } from "../types";

/** AI viết các bước thực hiện cho những việc audit đang mở. */
export const recommendSteps: Handler = async (job, ctx) => {
  const pid = job.project_id!;
  const rows = await sql`select source_ref from tasks where project_id = ${pid} and source = 'audit' and source_ref is not null and status not in ('done','rejected')`;
  const kind = await detectProjectSiteKind(pid);
  await ctx.progress(`Viết các bước cho ${rows.length} việc (nền tảng: ${kind})`);
  await ensureSteps(pid, kind, rows.map((r) => r.source_ref as string));
  await ctx.progress("Xong");
};
