import { sql } from "@/lib/db";
import { buildFixDoc } from "@/lib/content/fix-doc";
import type { Handler } from "../types";

/** Soạn bản đề xuất chỉnh sửa website (markdown). */
export const fixDocGenerate: Handler = async (job, ctx) => {
  const docId = Number(job.payload?.docId);
  const [doc] = await sql`select id, note from fix_docs where id = ${docId}`;
  if (!doc) return ctx.progress("Bản đề xuất đã bị xóa");
  try {
    const r = await buildFixDoc(job.project_id!, doc.note ?? "", ctx.progress);
    await sql`update fix_docs set status = 'done', run_id = ${r.runId}, content = ${r.content}, ai_used = ${r.aiUsed}, warnings = ${sql.json(r.warnings)}, error = null, updated_at = now() where id = ${docId}`;
    await ctx.progress("Xong");
  } catch (e) {
    await sql`update fix_docs set status = 'failed', error = ${String((e as Error).message).slice(0, 500)}, updated_at = now() where id = ${docId}`;
    throw e;
  }
};
