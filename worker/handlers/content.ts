import { sql } from "@/lib/db";
import { generateBrief } from "@/lib/content/brief";
import { rescoreArticle } from "@/lib/content/score";
import type { Handler } from "../types";

/** payload: { briefId?, keyword, clusterId?, urls? } */
export const contentBrief: Handler = async (job, ctx) => {
  const projectId = job.project_id!;
  let briefId: number | undefined = job.payload.briefId;
  const keyword: string = job.payload.keyword;
  if (!briefId) {
    const [b] = await sql`insert into briefs (project_id, cluster_id, keyword, status) values (${projectId}, ${job.payload.clusterId ?? null}, ${keyword}, 'generating') returning id`;
    briefId = b.id;
  } else {
    await sql`update briefs set status = 'generating', error = null where id = ${briefId}`;
  }
  try {
    const content = await generateBrief(projectId, keyword, job.payload.urls ?? [], ctx.progress);
    await sql`update briefs set content = ${sql.json(content as any)}, status = 'draft', error = null where id = ${briefId!}`;
    await ctx.progress(`Xong brief (${content.generated_by === "claude" ? "Claude" : "theo mẫu"})`);
  } catch (e: any) {
    await sql`update briefs set status = 'draft', error = ${String(e.message ?? e)} where id = ${briefId!}`;
    throw e;
  }
};

/** payload: { articleId } */
export const contentScore: Handler = async (job, ctx) => {
  const res = await rescoreArticle(Number(job.payload.articleId));
  if (res.error) throw new Error(res.error);
  await ctx.progress(`Điểm ${res.score}`);
};
