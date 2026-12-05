import { sql, num } from "@/lib/db";
import { features } from "@/lib/env";
import { serpBatch, DataForSeoDisabledError } from "@/lib/connectors/dataforseo";
import { assignPhases } from "@/lib/roadmap";
import { upsertRecommendation } from "@/lib/recommendations";
import { hostOf } from "@/lib/keywords/text";
import type { Handler } from "../types";

function sameHost(u: string, host: string) {
  const h = hostOf(u);
  return h === host || h.endsWith("." + host);
}

/** Đo thứ hạng bộ từ khóa đã duyệt (scope all | priority) qua hàng chờ thường của DataForSEO. */
export const rankCheck: Handler = async (job, ctx) => {
  if (!features.dataforseo) throw new DataForSeoDisabledError();
  const pid = job.project_id!;
  const [p] = await sql`select * from projects where id = ${pid}`;
  const scope = job.payload.scope === "priority" ? "priority" : "all";
  const kws = scope === "priority"
    ? await sql`select id, keyword, target_url from keywords where project_id = ${pid} and status = 'approved' and is_priority`
    : await sql`select id, keyword, target_url from keywords where project_id = ${pid} and status = 'approved'`;
  if (!kws.length) return ctx.progress("Chưa có từ khóa đã duyệt");
  const host = hostOf(p.domain);
  await ctx.progress(`Gửi ${kws.length} từ khóa lên hàng chờ SERP`);
  const serps = await serpBatch(kws.map((k) => k.keyword), { location_code: p.location_code, language_code: p.language_code, device: p.device }, pid, {
    // DataForSEO tính phí theo mỗi 10 kết quả: tuần lấy 50, nhóm ưu tiên đo ngày lấy 20
    depth: scope === "priority" ? 20 : 50,
    essential: true,
    onProgress: (d, t) => ctx.progress(`Đã nhận ${d}/${t} SERP`),
  });

  let found = 0;
  for (const k of kws) {
    const s = serps.get(k.keyword);
    if (!s) continue;
    const mine = s.items.find((i) => sameHost(i.url, host));
    const cited = s.aiOverviewRefs.some((u) => sameHost(u, host));
    await sql`insert into rank_checks (project_id, keyword_id, position, url, ai_overview, ai_overview_cited, features)
      values (${pid}, ${k.id}, ${mine?.rank ?? null}, ${mine?.url ?? null}, ${s.aiOverview}, ${cited}, ${s.features})`;
    await sql`insert into serp_snapshots (project_id, keyword, location_code, language_code, device, items, features)
      values (${pid}, ${k.keyword}, ${p.location_code}, ${p.language_code}, ${p.device}, ${sql.json(s.items.filter((i) => i.rank <= 10) as any)}, ${s.features})`;
    if (mine) {
      found++;
      if (!k.target_url) await sql`update keywords set target_url = ${mine.url} where id = ${k.id}`;
    }
  }

  // Cảnh báo tụt hạng → đầu việc tối ưu
  await ctx.progress("Tìm từ khóa tụt hạng");
  const rows = await sql`
    select k.id, k.keyword, r1.position as pos, r1.url, r2.position as prev
    from keywords k
    join lateral (select position, url from rank_checks where keyword_id = k.id order by checked_at desc limit 1) r1 on true
    join lateral (select position from rank_checks where keyword_id = k.id order by checked_at desc offset 1 limit 1) r2 on true
    where k.project_id = ${pid} and k.status = 'approved'`;
  let drops = 0;
  for (const r of rows) {
    const prev = r.prev == null ? null : num(r.prev);
    const pos = r.pos == null ? null : num(r.pos);
    if (prev == null) continue;
    const dropped = (pos == null && prev <= 30) || (pos != null && pos - prev >= 5) || (prev <= 10 && (pos == null || pos > 10));
    const ref = `drop:${r.id}`;
    if (dropped) {
      drops++;
      const title = `Từ khóa "${r.keyword}" tụt từ ${prev} xuống ${pos ?? "ngoài vùng đo"}`;
      await upsertRecommendation({
        projectId: pid,
        source: "rank",
        ref,
        title,
        description: `Kiểm tra trang ${r.url ?? "đích"}: nội dung đối thủ mới trong top 10, index, liên kết nội bộ, thay đổi gần đây trên trang.`,
        pillar: "content",
        impact: prev <= 10 ? 30 : 15,
        effort: "M",
        affected: 1,
        owner: "seo",
        details: {
          why: "Từ khóa đã duyệt bị tụt hạng. Xử lý sớm thì dễ lấy lại vị trí hơn là để lâu.",
          evidence: [{ label: "Vị trí lần đo trước", value: String(prev) }, { label: "Vị trí hiện tại", value: pos == null ? "ngoài vùng đo" : String(pos) }],
          steps: [
            `Mở trang ${r.url ?? "đích"} và kiểm tra trang còn được Google lập chỉ mục (Search Console, Kiểm tra URL).`,
            "Tìm từ khóa trên Google, xem trang nào mới vào top 10 và họ trả lời điều gì mà trang mình thiếu.",
            "Bổ sung nội dung còn thiếu, cập nhật số liệu và ngày cập nhật.",
            "Thêm 2 đến 3 link nội bộ từ các trang liên quan trỏ về trang này.",
          ],
          verify: "Lần đo thứ hạng sau, từ khóa trở lại bằng hoặc cao hơn vị trí cũ.",
          examples: r.url ? [{ url: r.url }] : [],
        },
      });
    } else if (pos != null && pos <= prev) {
      await sql`update tasks set status = 'done', done_at = now(), updated_at = now() where project_id = ${pid} and source = 'rank' and source_ref = ${ref} and status in ('proposed','approved')`;
    }
  }
  if (drops) await assignPhases(pid);
  await ctx.progress(`Xong: ${serps.size}/${kws.length} SERP, site có mặt ở ${found} từ khóa, ${drops} từ tụt hạng`);
};
