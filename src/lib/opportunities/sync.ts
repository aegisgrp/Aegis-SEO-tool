import { sql } from "../db";
import { gscQueryAll } from "../connectors/google";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Hai kỳ 28 ngày liền nhau, kết thúc ở ngày `end`. */
export function windows(end: Date) {
  const start = new Date(end.getTime() - 27 * 86400000);
  const prevEnd = new Date(start.getTime() - 86400000);
  const prevStart = new Date(prevEnd.getTime() - 27 * 86400000);
  return [
    { from: iso(start), to: iso(end) },
    { from: iso(prevStart), to: iso(prevEnd) },
  ];
}

/**
 * Đồng bộ Search Console theo trang và theo cặp trang + truy vấn cho hai kỳ 28 ngày.
 * Chỉ giữ hai kỳ mới nhất: dữ liệu cũ được thay trong cùng một giao dịch nên lỗi giữa chừng không làm mất số liệu.
 */
export async function syncGscPages(projectId: number, property: string, end = new Date(Date.now() - 2 * 86400000)) {
  const pageRows: any[] = [];
  const pqRows: any[] = [];
  for (const w of windows(end)) {
    for (const r of await gscQueryAll(property, { startDate: w.from, endDate: w.to, dimensions: ["page"] }, projectId, 25000)) {
      pageRows.push({ project_id: projectId, period_end: w.to, page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position });
    }
    for (const r of await gscQueryAll(property, { startDate: w.from, endDate: w.to, dimensions: ["page", "query"] }, projectId, 50000)) {
      pqRows.push({ project_id: projectId, period_end: w.to, page: r.keys[0], query: r.keys[1], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position });
    }
  }
  await sql.begin(async (tx) => {
    await tx`delete from gsc_pages where project_id = ${projectId}`;
    await tx`delete from gsc_page_queries where project_id = ${projectId}`;
    for (let i = 0; i < pageRows.length; i += 2000) await tx`insert into gsc_pages ${tx(pageRows.slice(i, i + 2000))} on conflict do nothing`;
    for (let i = 0; i < pqRows.length; i += 2000) await tx`insert into gsc_page_queries ${tx(pqRows.slice(i, i + 2000))} on conflict do nothing`;
  });
  return { pages: pageRows.length, pairs: pqRows.length };
}
