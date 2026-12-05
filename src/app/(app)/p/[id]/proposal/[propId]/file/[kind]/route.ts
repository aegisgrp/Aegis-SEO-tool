import { sql } from "@/lib/db";

const TYPES: Record<string, string> = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pdf: "application/pdf" };

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; propId: string; kind: string }> }) {
  const { id, propId, kind } = await params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(propId) || !TYPES[kind]) return new Response("Không tìm thấy", { status: 404 });
  const [f] = await sql`
    select f.bytes, pr.created_at, p.domain from proposal_files f
    join proposals pr on pr.id = f.proposal_id join projects p on p.id = pr.project_id
    where f.proposal_id = ${Number(propId)} and pr.project_id = ${Number(id)} and f.kind = ${kind}`;
  if (!f) return new Response("Không tìm thấy", { status: 404 });
  const host = String(f.domain).replace(/^https?:\/\//, "").replace(/[^a-z0-9.-]+/gi, "-").replace(/-+$/, "");
  const name = `proposal-${host}-${new Date(f.created_at).toISOString().slice(0, 10)}.${kind}`;
  return new Response(new Uint8Array(f.bytes as Buffer), { headers: { "content-type": TYPES[kind], "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store" } });
}
