import { sql } from "@/lib/db";
import { getAgencyLogo } from "@/lib/settings";
import { buildBlocks } from "@/lib/proposal/blocks";
import { renderHtml } from "@/lib/proposal/render-html";
import type { ProposalData, ProposalEdits } from "@/lib/proposal/types";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; propId: string }> }) {
  const { id, propId } = await params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(propId)) return new Response("Không tìm thấy", { status: 404 });
  const [d] = await sql`select data, edits from proposals where id = ${Number(propId)} and project_id = ${Number(id)}`;
  if (!d?.data) return new Response("Chưa có nội dung", { status: 404 });
  const html = renderHtml(buildBlocks(d.data as ProposalData, (d.edits ?? {}) as ProposalEdits), await getAgencyLogo());
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:" } });
}
