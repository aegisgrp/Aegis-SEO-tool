// CSV từ khóa Google Ads (nhập vào Google Ads Editor): mỗi dịch vụ một nhóm quảng cáo, kèm từ khóa phủ định cấp chiến dịch.
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { negativeTerms } from "@/lib/keywords/qualify";

const cell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProject(id);
  const rows = await sql`
    select keyword, volume, service, usage, buyer from keywords
    where project_id = ${p.id} and usage is not null order by service nulls last, volume desc nulls last`;
  const campaign = `SEO keywords - ${p.name}`;
  const lines = [["Campaign", "Ad Group", "Keyword", "Criterion Type"].join(",")];
  const ads = rows.filter((r) => r.usage === "ads");
  for (const r of ads) {
    const group = r.service ?? "Khác";
    lines.push([campaign, group, r.keyword, "Phrase"].map(cell).join(","));
    if ((r.volume ?? 0) >= 1000) lines.push([campaign, group, r.keyword, "Exact"].map(cell).join(","));
  }
  const neg = negativeTerms(rows.filter((r) => r.usage === "skip" || r.buyer === "info").map((r) => r.keyword), ads.map((r) => r.keyword));
  for (const n of neg) lines.push([campaign, "", n.term, "Campaign Negative Phrase"].map(cell).join(","));
  const name = `google-ads-keywords-${p.domain.replace(/^https?:\/\//, "").replace(/[^a-z0-9.-]/gi, "")}.csv`;
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}
