import { sql } from "@/lib/db";
import { features } from "@/lib/env";
import { getAgencyLogo } from "@/lib/settings";
import { detectProjectSiteKind, ensureSteps } from "@/lib/recommendations";
import { collectProposalData } from "@/lib/proposal/data";
import { writeNarrative } from "@/lib/proposal/narrative";
import { buildBlocks } from "@/lib/proposal/blocks";
import { renderDocx } from "@/lib/proposal/render-docx";
import { renderHtml } from "@/lib/proposal/render-html";
import { htmlToPdf } from "@/lib/proposal/pdf";
import type { ProposalData, ProposalEdits } from "@/lib/proposal/types";
import type { Handler } from "../types";

/** Soạn proposal (chụp dữ liệu, AI viết nhận định) rồi xuất Word và PDF. Với renderOnly chỉ xuất lại file. */
export const proposalBuild: Handler = async (job, ctx) => {
  const id = Number(job.payload?.propId);
  const [prop] = await sql`select * from proposals where id = ${id}`;
  if (!prop) return ctx.progress("Proposal đã bị xóa");
  const pid = prop.project_id as number;
  try {
    let data = prop.data as ProposalData | null;
    let aiUsed = Boolean(prop.ai_used);
    if (!data || !job.payload?.renderOnly) {
      if (features.claude) {
        await ctx.progress("Viết các bước thực hiện cho từng hạng mục");
        const kind = await detectProjectSiteKind(pid);
        const refs = await sql`select source_ref from tasks where project_id = ${pid} and source = 'audit' and source_ref is not null and status not in ('done','rejected')`;
        await ensureSteps(pid, kind, refs.map((r) => r.source_ref as string)).catch(() => {});
      }
      await ctx.progress("Thu thập dữ liệu");
      data = await collectProposalData(pid);
      if (!data.audit && !data.brand) throw new Error("Chưa có dữ liệu để soạn proposal. Quét website trước.");
      if (features.claude) {
        await ctx.progress("AI viết phần nhận định");
        data.narrative = await writeNarrative(pid, data, prop.note ?? "").catch(() => null);
      }
      aiUsed = Boolean(data.narrative);
      await sql`update proposals set data = ${sql.json(data as any)}, ai_used = ${aiUsed}, updated_at = now() where id = ${id}`;
    }
    await ctx.progress("Xuất file Word và PDF");
    const built = buildBlocks(data, (prop.edits ?? {}) as ProposalEdits);
    const logo = await getAgencyLogo();
    const docx = await renderDocx(built, logo);
    const pdf = await htmlToPdf(renderHtml(built, logo));
    for (const [kind, bytes] of [["docx", docx], ["pdf", pdf]] as const) {
      await sql`insert into proposal_files (proposal_id, kind, bytes) values (${id}, ${kind}, ${bytes})
        on conflict (proposal_id, kind) do update set bytes = excluded.bytes, created_at = now()`;
    }
    await sql`update proposals set status = 'ready', title = ${built.title}, error = null, updated_at = now() where id = ${id}`;
    await ctx.progress("Xong");
  } catch (e) {
    await sql`update proposals set status = 'failed', error = ${String((e as Error).message).slice(0, 500)}, updated_at = now() where id = ${id}`;
    throw e;
  }
};
