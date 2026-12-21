import { sql } from "@/lib/db";
import { features } from "@/lib/env";
import { enqueue, hasActiveJob } from "@/lib/jobs";

/** Mỗi phút: xếp lịch các việc định kỳ cho từng project. */
export async function scheduleDue() {
  // Khách tiềm năng không chạy việc định kỳ
  const projects = await sql`select * from projects where stage = 'client'`;
  for (const p of projects) {
    // Audit tuần / tháng
    if (p.audit_schedule !== "off") {
      const days = p.audit_schedule === "monthly" ? 30 : 7;
      const [last] = await sql`select max(coalesce(started_at, now())) as t from crawl_runs where project_id = ${p.id}`;
      if (last.t && Date.now() - new Date(last.t).getTime() > days * 86400000 && !(await hasActiveJob("audit.run", p.id))) {
        await enqueue("audit.run", p.id);
      }
    }
    // Đo thứ hạng
    if (features.dataforseo && p.rank_schedule !== "off") {
      const [kw] = await sql`select count(*)::int as n, count(*) filter (where is_priority)::int as pri from keywords where project_id = ${p.id} and status = 'approved'`;
      // Mốc lấy theo job đã kết thúc (kể cả lượt lỗi hoặc không ghi được thứ hạng nào, để không xếp lại mỗi phút), tách đo toàn bộ và nhóm ưu tiên
      const [last] = await sql`
        select max(finished_at) filter (where coalesce(payload->>'scope', 'all') <> 'priority') as full,
               max(finished_at) filter (where payload->>'scope' = 'priority') as pri
        from jobs where project_id = ${p.id} and type = 'rank.check' and status in ('done', 'failed')`;
      const ago = (t: Date | null) => (t ? Date.now() - new Date(t).getTime() : Infinity);
      // "daily" = đo toàn bộ mỗi ngày; "weekly" = toàn bộ mỗi tuần, nhóm ưu tiên mỗi ngày
      const fullDue = ago(last.full) > (p.rank_schedule === "daily" ? 1 : 7) * 86400000;
      const priDue = p.rank_schedule === "weekly" && kw.pri > 0 && ago(last.pri) > 86400000 && ago(last.full) > 86400000;
      if (kw.n > 0 && !(await hasActiveJob("rank.check", p.id))) {
        if (fullDue) await enqueue("rank.check", p.id, { scope: "all" });
        else if (priDue) await enqueue("rank.check", p.id, { scope: "priority" });
      }
    }
    // Đồng bộ Search Console và GA4 mỗi ngày
    if (features.google && (p.gsc_property || p.ga4_property)) {
      const [last] = await sql`select max(finished_at) as t from jobs where project_id = ${p.id} and type = 'google.sync' and status = 'done'`;
      if ((!last.t || Date.now() - new Date(last.t).getTime() > 86400000) && !(await hasActiveJob("google.sync", p.id))) {
        await enqueue("google.sync", p.id);
      }
    }
    // Trend Radar mỗi tuần
    const [lastTrend] = await sql`select max(finished_at) as t from jobs where project_id = ${p.id} and type = 'trends.scan' and status = 'done'`;
    if ((features.google && p.gsc_property) || features.dataforseo) {
      if ((!lastTrend.t || Date.now() - new Date(lastTrend.t).getTime() > 7 * 86400000) && !(await hasActiveJob("trends.scan", p.id))) {
        const [kw] = await sql`select count(*)::int as n from keywords where project_id = ${p.id}`;
        if (kw.n > 0) await enqueue("trends.scan", p.id);
      }
    }
    // Kiểm link đã đặt mỗi tuần
    const [pl] = await sql`select count(*)::int as n, min(coalesce(last_checked, 'epoch')) as t from placed_links where project_id = ${p.id}`;
    if (pl.n > 0 && Date.now() - new Date(pl.t).getTime() > 7 * 86400000 && !(await hasActiveJob("authority.verify_links", p.id))) {
      await enqueue("authority.verify_links", p.id);
    }
    // Báo cáo tháng trước, tạo nháp vào ngày đầu tháng
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const period = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
    const [rep] = await sql`select 1 from reports where project_id = ${p.id} and period = ${period}`;
    if (!rep && new Date(p.created_at) < new Date(now.getFullYear(), now.getMonth(), 1) && !(await hasActiveJob("report.generate", p.id))) {
      await enqueue("report.generate", p.id, { period });
    }
  }
}
