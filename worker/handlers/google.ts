import { sql } from "@/lib/db";
import { features } from "@/lib/env";
import { gscQuery, ga4OrganicDaily } from "@/lib/connectors/google";
import { syncGscPages } from "@/lib/opportunities/sync";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import type { Handler } from "../types";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Đồng bộ Search Console (90 ngày theo ngày, 28 ngày theo truy vấn, hai kỳ 28 ngày theo trang) và GA4 (90 ngày). */
export const googleSync: Handler = async (job, ctx) => {
  if (!features.google) throw new Error("Chưa cấu hình Google service account (GOOGLE_SERVICE_ACCOUNT_JSON hoặc _FILE).");
  const pid = job.project_id!;
  const [p] = await sql`select gsc_property, ga4_property from projects where id = ${pid}`;
  if (!p.gsc_property && !p.ga4_property) return ctx.progress("Project chưa nhập Search Console hoặc GA4");
  // Dữ liệu Search Console trễ khoảng 2 đến 3 ngày
  const end = new Date(Date.now() - 2 * 86400000);
  const start90 = new Date(end.getTime() - 89 * 86400000);
  const start28 = new Date(end.getTime() - 27 * 86400000);
  const errors: string[] = [];

  if (p.gsc_property) {
    try {
      await ctx.progress("Search Console: số liệu theo ngày");
      const daily = await gscQuery(p.gsc_property, { startDate: iso(start90), endDate: iso(end), dimensions: ["date"] }, pid);
      await sql.begin(async (tx) => {
        for (const r of daily) {
          await tx`insert into gsc_daily (project_id, date, clicks, impressions, ctr, position)
            values (${pid}, ${r.keys[0]}, ${r.clicks}, ${r.impressions}, ${r.ctr}, ${r.position})
            on conflict (project_id, date) do update set clicks = excluded.clicks, impressions = excluded.impressions, ctr = excluded.ctr, position = excluded.position`;
        }
      });
      await ctx.progress("Search Console: truy vấn 28 ngày");
      const queries = await gscQuery(p.gsc_property, { startDate: iso(start28), endDate: iso(end), dimensions: ["query"], rowLimit: 5000 }, pid);
      await sql.begin(async (tx) => {
        for (const r of queries) {
          await tx`insert into gsc_queries (project_id, period_end, query, clicks, impressions, ctr, position)
            values (${pid}, ${iso(end)}, ${r.keys[0]}, ${r.clicks}, ${r.impressions}, ${r.ctr}, ${r.position})
            on conflict (project_id, period_end, query) do update set clicks = excluded.clicks, impressions = excluded.impressions, ctr = excluded.ctr, position = excluded.position`;
        }
      });
      // Hai kỳ 28 ngày theo trang và theo cặp trang + truy vấn, để tìm cơ hội và đo kết quả sau khi sửa
      await ctx.progress("Search Console: số liệu theo trang");
      await syncGscPages(pid, p.gsc_property, end);
      if (!(await hasActiveJob("opportunities.detect", pid))) await enqueue("opportunities.detect", pid);
    } catch (e: any) {
      errors.push(`Search Console: ${e.message}`);
    }
  }
  if (p.ga4_property) {
    try {
      await ctx.progress("GA4: truy cập tự nhiên và chuyển đổi");
      const rows = await ga4OrganicDaily(p.ga4_property, iso(start90), iso(new Date(Date.now() - 86400000)), pid);
      await sql.begin(async (tx) => {
        for (const r of rows) {
          await tx`insert into ga4_daily (project_id, date, organic_sessions, conversions)
            values (${pid}, ${r.date}, ${r.sessions}, ${r.conversions})
            on conflict (project_id, date) do update set organic_sessions = excluded.organic_sessions, conversions = excluded.conversions`;
        }
      });
    } catch (e: any) {
      errors.push(`GA4: ${e.message}`);
    }
  }
  if (errors.length) throw new Error(errors.join(" | "));
  await ctx.progress("Xong");
};
