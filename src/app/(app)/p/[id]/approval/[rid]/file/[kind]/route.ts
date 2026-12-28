import { sql } from "@/lib/db";

const TYPES: Record<string, { mime: string; ext: string; name: string }> = {
  content_xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx", name: "content" },
  dev_docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx", name: "dev" },
};

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; rid: string; kind: string }> }) {
  const { id, rid, kind } = await params;
  const t = TYPES[kind];
  if (!/^\d+$/.test(id) || !/^\d+$/.test(rid) || !t) return new Response("Không tìm thấy", { status: 404 });
  const [f] = await sql`
    select f.bytes, f.created_at, p.domain from approval_files f
    join approval_rounds r on r.id = f.round_id join projects p on p.id = r.project_id
    where f.round_id = ${Number(rid)} and r.project_id = ${Number(id)} and f.kind = ${kind}`;
  if (!f) return new Response("Không tìm thấy", { status: 404 });
  const host = String(f.domain).replace(/^https?:\/\//, "").replace(/[^a-z0-9.-]+/gi, "-").replace(/-+$/, "");
  const name = `${t.name}-${host}-${new Date(f.created_at).toISOString().slice(0, 10)}.${t.ext}`;
  return new Response(new Uint8Array(f.bytes as Buffer), { headers: { "content-type": t.mime, "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store" } });
}
