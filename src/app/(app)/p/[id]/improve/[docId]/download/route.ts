import { sql } from "@/lib/db";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(docId)) return new Response("Không tìm thấy", { status: 404 });
  const [d] = await sql`select f.content, f.created_at, p.domain from fix_docs f join projects p on p.id = f.project_id where f.id = ${Number(docId)} and f.project_id = ${Number(id)} and f.status = 'done'`;
  if (!d) return new Response("Không tìm thấy", { status: 404 });
  const host = String(d.domain).replace(/^https?:\/\//, "").replace(/[^a-z0-9.-]+/gi, "-").replace(/-+$/, "");
  const name = `de-xuat-seo-${host}-${new Date(d.created_at).toISOString().slice(0, 10)}.md`;
  return new Response(d.content, { headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });
}
