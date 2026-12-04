import { sql } from "@/lib/db";
import { refreshBacklinks, verifyPlacedLink } from "@/lib/content/authority";
import type { Handler } from "../types";

export const authorityBacklinks: Handler = async (job, ctx) => {
  await refreshBacklinks(job.project_id!, ctx.progress);
};

/** payload: { linkId? } — không có thì kiểm toàn bộ link của project. */
export const authorityVerifyLinks: Handler = async (job, ctx) => {
  const rows = job.payload.linkId
    ? await sql`select id from placed_links where id = ${job.payload.linkId}`
    : await sql`select id from placed_links where project_id = ${job.project_id} order by id`;
  const counts: Record<string, number> = {};
  let i = 0;
  for (const r of rows) {
    await ctx.progress(`Kiểm link ${++i}/${rows.length}`);
    const s = await verifyPlacedLink(r.id);
    if (s) counts[s] = (counts[s] ?? 0) + 1;
  }
  await ctx.progress(`Xong: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ") || "không có link"}`);
};
