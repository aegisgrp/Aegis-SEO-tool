import { sql } from "@/lib/db";
import { CHECK_MAP } from "@/lib/checks/registry";
import { GROUPS } from "@/lib/checks/types";

function csv(rows: (string | number | null | undefined)[][]) {
  return "\ufeff" + rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const runId = Number(url.searchParams.get("run"));
  const kind = url.searchParams.get("kind") ?? "issues";
  const [run] = await sql`select id from crawl_runs where id = ${runId} and project_id = ${Number(id)}`;
  if (!run) return new Response("Không tìm thấy", { status: 404 });
  let body: string;
  if (kind === "pages") {
    const rows = await sql`select url, final_url, status, page_type, depth, inlinks, word_count, load_ms, title, meta_description, canonical, robots_meta from pages where run_id = ${runId} order by url`;
    body = csv([["url", "final_url", "status", "page_type", "depth", "inlinks", "word_count", "load_ms", "title", "meta_description", "canonical", "robots"], ...rows.map((r) => [r.url, r.final_url, r.status, r.page_type, r.depth, r.inlinks, r.word_count, r.load_ms, r.title, r.meta_description, r.canonical, r.robots_meta])]);
  } else {
    const rows = await sql`select check_id, page_url, details from issues where run_id = ${runId} order by check_id, page_url`;
    body = csv([
      ["muc", "nhom", "van_de", "url", "chi_tiet", "cach_sua"],
      ...rows.map((r) => {
        const c = CHECK_MAP.get(r.check_id);
        return [c?.severity, c ? GROUPS[c.group].label : "", c?.title ?? r.check_id, r.page_url ?? "(cấp site)", JSON.stringify(r.details), c?.fix];
      }),
    ]);
  }
  return new Response(body, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="audit-${runId}-${kind}.csv"` },
  });
}
