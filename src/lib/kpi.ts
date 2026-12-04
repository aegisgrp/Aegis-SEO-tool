import { sql, num } from "./db";

export type KpiPoint = { date: string; tracked: number; top3: number; top5: number; top10: number; top20: number; top5Pct: number; top10Pct: number; avgPos: number | null };
export type KpiTarget = { month_index: number; top5_pct: number; top10_pct: number; due: Date };

/** Lần đo gần nhất của mỗi từ khóa đã duyệt, tại thời điểm `at`. */
export async function latestPositions(projectId: number, at: Date = new Date()) {
  return sql`
    select distinct on (k.id) k.id as keyword_id, k.keyword, k.is_priority, k.cluster_id, rc.position, rc.url, rc.checked_at, rc.ai_overview, rc.ai_overview_cited
    from keywords k
    left join rank_checks rc on rc.keyword_id = k.id and rc.checked_at <= ${at}
    where k.project_id = ${projectId} and k.status = 'approved'
    order by k.id, rc.checked_at desc nulls last`;
}

function summarize(rows: { position: number | null }[], date: string): KpiPoint {
  const tracked = rows.length;
  const pos = rows.map((r) => (r.position == null ? null : num(r.position)));
  const cnt = (n: number) => pos.filter((p) => p !== null && p <= n).length;
  const ranked = pos.filter((p): p is number => p !== null);
  return {
    date,
    tracked,
    top3: cnt(3),
    top5: cnt(5),
    top10: cnt(10),
    top20: cnt(20),
    top5Pct: tracked ? (cnt(5) / tracked) * 100 : 0,
    top10Pct: tracked ? (cnt(10) / tracked) * 100 : 0,
    avgPos: ranked.length ? ranked.reduce((a, b) => a + b, 0) / ranked.length : null,
  };
}

/** Tỷ lệ Top 5, Top 10 hiện tại so với mốc KPI. */
export async function kpiSnapshot(projectId: number, at: Date = new Date()) {
  const [p] = await sql`select start_date from projects where id = ${projectId}`;
  const rows = await latestPositions(projectId, at);
  const current = summarize(rows as any, at.toISOString().slice(0, 10));
  const targetsRaw = await sql`select month_index, top5_pct, top10_pct from kpi_targets where project_id = ${projectId} order by month_index`;
  const start = new Date(p.start_date);
  const targets: KpiTarget[] = targetsRaw.map((t) => ({
    month_index: t.month_index,
    top5_pct: num(t.top5_pct),
    top10_pct: num(t.top10_pct),
    due: new Date(start.getFullYear(), start.getMonth() + t.month_index, 0),
  }));
  const contractMonth = (at.getFullYear() - start.getFullYear()) * 12 + (at.getMonth() - start.getMonth()) + 1;
  const next = targets.find((t) => t.month_index >= contractMonth) ?? targets[targets.length - 1] ?? null;
  const [baseline] = await sql`select min(checked_at) as t from rank_checks where project_id = ${projectId}`;
  return { current, targets, next, contractMonth, baselineAt: baseline?.t ?? null, hasData: rows.some((r) => r.checked_at) };
}

/** Chuỗi KPI theo tuần để vẽ xu hướng. */
export async function kpiHistory(projectId: number, weeks = 26): Promise<KpiPoint[]> {
  const out: KpiPoint[] = [];
  const now = new Date();
  for (let i = weeks - 1; i >= 0; i--) {
    const at = new Date(now.getTime() - i * 7 * 86400000);
    const rows = await latestPositions(projectId, at);
    if (!rows.some((r) => r.checked_at)) continue;
    out.push(summarize(rows as any, at.toISOString().slice(0, 10)));
  }
  return out;
}

/** Tổng hợp Search Console và GA4 trong một khoảng ngày. */
export async function trafficSummary(projectId: number, from: string, to: string) {
  const [g] = await sql`
    select coalesce(sum(clicks),0)::int as clicks, coalesce(sum(impressions),0)::int as impressions,
      case when sum(impressions) > 0 then sum(clicks)::numeric / sum(impressions) else null end as ctr,
      avg(position) as position, count(*)::int as days
    from gsc_daily where project_id = ${projectId} and date between ${from} and ${to}`;
  const [a] = await sql`
    select coalesce(sum(organic_sessions),0)::int as sessions, coalesce(sum(conversions),0) as conversions, count(*)::int as days
    from ga4_daily where project_id = ${projectId} and date between ${from} and ${to}`;
  return {
    gsc: g.days ? { clicks: g.clicks, impressions: g.impressions, ctr: g.ctr == null ? null : num(g.ctr) * 100, position: g.position == null ? null : num(g.position) } : null,
    ga4: a.days ? { sessions: a.sessions, conversions: num(a.conversions) } : null,
  };
}
