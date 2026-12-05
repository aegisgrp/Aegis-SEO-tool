import { z } from "zod";
import { sql, num } from "../db";
import { kpiSnapshot, kpiHistory, trafficSummary, latestPositions } from "../kpi";
import { askClaude } from "../connectors/claude";
import { GROUPS } from "../checks/types";

export type ReportData = {
  period: string;
  range: { from: string; to: string; prevFrom: string; prevTo: string };
  project: { name: string; domain: string; brand_name: string | null; logo_url: string | null; market: string };
  kpi: Awaited<ReturnType<typeof kpiSnapshot>> & { prev: { top5Pct: number; top10Pct: number; tracked: number } | null };
  history: Awaited<ReturnType<typeof kpiHistory>>;
  traffic: Awaited<ReturnType<typeof trafficSummary>>;
  trafficPrev: Awaited<ReturnType<typeof trafficSummary>>;
  audit: { score: number | null; groups: Record<string, { score: number | null; label: string; partial?: boolean }>; finished_at: string | null; counts: Record<string, number> | null } | null;
  auditPrev: { score: number | null; finished_at: string | null } | null;
  movers: { improved: Mover[]; declined: Mover[] };
  tasksDone: { title: string; pillar: string }[];
  tasksPlanned: { title: string; pillar: string; status: string }[];
  /** Việc đã xong và đã đo lại sau 28 ngày (báo cáo cũ không có trường này). */
  measured?: { title: string; before: { clicks: number; position: number | null }; after: { clicks: number; position: number | null }; period_end: string }[];
  published: { title: string; keyword: string; url: string | null; date: string }[];
  links: { total: number; live: number; missing: number; nofollow: number; pending: number };
  backlinks: { referring_domains: number; backlinks: number } | null;
  generated_at: string;
};
type Mover = { keyword: string; from: number | null; to: number | null };

function monthRange(period: string) {
  const [y, m] = period.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1));
  const to = new Date(Date.UTC(y, m, 0));
  const prevFrom = new Date(Date.UTC(y, m - 2, 1));
  const prevTo = new Date(Date.UTC(y, m - 1, 0));
  const d = (x: Date) => x.toISOString().slice(0, 10);
  return { from: d(from), to: d(to), prevFrom: d(prevFrom), prevTo: d(prevTo), toEnd: new Date(Date.UTC(y, m, 0, 23, 59, 59)), prevEnd: new Date(Date.UTC(y, m - 1, 0, 23, 59, 59)) };
}

export async function gatherReport(projectId: number, period: string): Promise<ReportData> {
  const r = monthRange(period);
  const [p] = await sql`select * from projects where id = ${projectId}`;
  const kpi = await kpiSnapshot(projectId, r.toEnd);
  const kpiPrevRaw = await kpiSnapshot(projectId, r.prevEnd);
  const history = (await kpiHistory(projectId, 26)).filter((h) => h.date <= r.to);
  const traffic = await trafficSummary(projectId, r.from, r.to);
  const trafficPrev = await trafficSummary(projectId, r.prevFrom, r.prevTo);

  const [run] = await sql`select score, group_scores, finished_at, summary from crawl_runs where project_id = ${projectId} and status = 'done' and finished_at <= ${r.toEnd} order by finished_at desc limit 1`;
  const [prevRun] = await sql`select score, finished_at from crawl_runs where project_id = ${projectId} and status = 'done' and finished_at <= ${r.prevEnd} order by finished_at desc limit 1`;
  const groups: Record<string, { score: number | null; label: string; partial?: boolean }> = {};
  if (run?.group_scores) for (const [g, v] of Object.entries<any>(run.group_scores)) groups[g] = { score: v.score, label: GROUPS[g as keyof typeof GROUPS]?.label ?? g, partial: Boolean(v.partial) };

  // Từ khóa tăng, giảm hạng trong tháng
  const now = await latestPositions(projectId, r.toEnd);
  const before = new Map((await latestPositions(projectId, r.prevEnd)).map((x) => [x.keyword_id, x.position == null ? null : num(x.position)]));
  const moves = now
    .filter((x) => x.checked_at)
    .map((x) => {
      const to = x.position == null ? null : num(x.position);
      const from = before.get(x.keyword_id) ?? null;
      const delta = (from ?? 101) - (to ?? 101);
      return { keyword: x.keyword as string, from, to, delta };
    })
    .filter((x) => x.delta !== 0);
  const improved = moves.filter((m) => m.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 8).map(({ delta, ...m }) => m);
  const declined = moves.filter((m) => m.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 8).map(({ delta, ...m }) => m);

  const tasksDone = await sql`select title, pillar from tasks where project_id = ${projectId} and status = 'done' and coalesce(done_at, updated_at) between ${r.from} and ${r.toEnd} order by priority desc limit 30`;
  const measured = await sql`
    select title, details from tasks where project_id = ${projectId} and status = 'done' and details->'result'->>'period_end' between ${r.from} and ${r.to}
      and (details->'baseline'->>'clicks') is not null order by priority desc limit 12`;
  const tasksPlanned = await sql`select title, pillar, status from tasks where project_id = ${projectId} and status in ('proposed','approved','in_progress') and phase = '30' order by priority desc limit 12`;
  const published = await sql`select title, keyword, published_url, published_at from articles where project_id = ${projectId} and published_at between ${r.from} and ${r.toEnd} order by published_at`;
  const [lk] = await sql`
    select count(*)::int as total, count(*) filter (where status='live')::int as live, count(*) filter (where status='missing')::int as missing,
      count(*) filter (where status='nofollow')::int as nofollow, count(*) filter (where status in ('pending','error'))::int as pending
    from placed_links where project_id = ${projectId}`;
  const [bl] = await sql`select summary from backlink_snapshots where project_id = ${projectId} and fetched_at <= ${r.toEnd} order by fetched_at desc limit 1`;

  return {
    period,
    range: { from: r.from, to: r.to, prevFrom: r.prevFrom, prevTo: r.prevTo },
    project: { name: p.name, domain: p.domain, brand_name: p.brand_name, logo_url: p.logo_url, market: `${p.country}, ${p.language_code}, ${p.device}` },
    kpi: { ...kpi, prev: kpiPrevRaw.hasData ? { top5Pct: kpiPrevRaw.current.top5Pct, top10Pct: kpiPrevRaw.current.top10Pct, tracked: kpiPrevRaw.current.tracked } : null },
    history,
    traffic,
    trafficPrev,
    audit: run ? { score: run.score == null ? null : num(run.score), groups, finished_at: new Date(run.finished_at).toISOString(), counts: run.summary?.counts ?? null } : null,
    auditPrev: prevRun ? { score: prevRun.score == null ? null : num(prevRun.score), finished_at: new Date(prevRun.finished_at).toISOString() } : null,
    movers: { improved, declined },
    tasksDone: tasksDone.map((t) => ({ title: t.title, pillar: t.pillar })),
    tasksPlanned: tasksPlanned.map((t) => ({ title: t.title, pillar: t.pillar, status: t.status })),
    measured: measured.map((t) => ({
      title: t.title,
      before: { clicks: num(t.details.baseline.clicks), position: t.details.baseline.position == null ? null : num(t.details.baseline.position) },
      after: { clicks: num(t.details.result.clicks), position: t.details.result.position == null ? null : num(t.details.result.position) },
      period_end: t.details.result.period_end,
    })),
    published: published.map((a) => ({ title: a.title ?? a.keyword, keyword: a.keyword, url: a.published_url, date: new Date(a.published_at).toISOString().slice(0, 10) })),
    links: lk as any,
    backlinks: bl ? { referring_domains: num(bl.summary.referring_domains), backlinks: num(bl.summary.backlinks) } : null,
    generated_at: new Date().toISOString(),
  };
}

const pct = (n: number | null | undefined) => (n == null ? "chưa có" : `${n.toFixed(1)}%`);

function templateSummary(d: ReportData): { summary: string; next_steps: string } {
  const lines: string[] = [];
  const [y, m] = d.period.split("-");
  lines.push(`Báo cáo SEO tháng ${Number(m)}/${y} cho ${d.project.brand_name ?? d.project.name}.`);
  if (d.kpi.hasData) {
    const t = d.kpi.next;
    lines.push(
      `Bộ ${d.kpi.current.tracked} từ khóa theo dõi có ${pct(d.kpi.current.top5Pct)} trong Top 5 và ${pct(d.kpi.current.top10Pct)} trong Top 10` +
        (d.kpi.prev ? ` (tháng trước: ${pct(d.kpi.prev.top5Pct)} và ${pct(d.kpi.prev.top10Pct)}).` : "."),
    );
    if (t) lines.push(`Mốc cam kết tháng ${t.month_index}: ${t.top5_pct}% Top 5 và ${t.top10_pct}% Top 10.`);
  } else lines.push("Chưa có dữ liệu thứ hạng trong kỳ.");
  if (d.traffic.gsc) {
    const prev = d.trafficPrev.gsc;
    lines.push(`Google Search: ${d.traffic.gsc.clicks.toLocaleString("vi-VN")} lượt nhấp, ${d.traffic.gsc.impressions.toLocaleString("vi-VN")} lượt hiển thị` + (prev ? ` (tháng trước ${prev.clicks.toLocaleString("vi-VN")} lượt nhấp).` : "."));
  }
  if (d.traffic.ga4) lines.push(`Truy cập tự nhiên: ${d.traffic.ga4.sessions.toLocaleString("vi-VN")} phiên, ${d.traffic.ga4.conversions} chuyển đổi.`);
  if (d.audit) lines.push(`Điểm sức khỏe website: ${d.audit.score ?? "chưa chấm"}/100` + (d.auditPrev?.score != null ? ` (tháng trước ${d.auditPrev.score}).` : "."));
  if (d.tasksDone.length) lines.push(`Đã hoàn thành ${d.tasksDone.length} đầu việc, ${d.published.length} nội dung mới được đăng.`);
  const next = d.tasksPlanned.slice(0, 5).map((t) => `- ${t.title}`);
  return { summary: lines.join(" "), next_steps: next.length ? next.join("\n") : "- Tiếp tục theo roadmap đã duyệt." };
}

/** Tạo hoặc cập nhật báo cáo tháng (về trạng thái nháp). */
export async function buildReport(projectId: number, period: string, progress?: (m: string) => Promise<void>) {
  if (!/^\d{4}-\d{2}$/.test(period)) throw new Error("Kỳ báo cáo phải có dạng YYYY-MM");
  await progress?.("Tổng hợp số liệu");
  const data = await gatherReport(projectId, period);
  let text = templateSummary(data);
  try {
    await progress?.("Viết tóm tắt");
    const ai = await askClaude({
      projectId,
      operation: "report.summary",
      system: "Bạn viết báo cáo SEO tháng cho chủ doanh nghiệp Việt Nam. Ngắn gọn, dễ hiểu, trung thực; chỉ dùng số liệu được cung cấp, không suy đoán nguyên nhân khi không có dữ liệu. Không dùng dấu gạch ngang dài.",
      prompt: `Dữ liệu báo cáo (JSON):\n${JSON.stringify({ ...data, history: data.history.slice(-8) })}\n\nViết: summary (4 đến 6 câu: kết quả chính so với tháng trước và mốc KPI), next_steps (3 đến 5 gạch đầu dòng, mỗi dòng bắt đầu bằng "- ", lấy từ tasksPlanned).`,
      schema: z.object({ summary: z.string(), next_steps: z.string() }),
      effort: "low",
      maxTokens: 4000,
    });
    if (ai) text = ai;
  } catch {
    /* giữ mẫu */
  }
  const [rep] = await sql`
    insert into reports (project_id, period, data, summary, next_steps, status)
    values (${projectId}, ${period}, ${sql.json(data as any)}, ${text.summary}, ${text.next_steps}, 'draft')
    on conflict (project_id, period) do update set data = excluded.data, summary = excluded.summary, next_steps = excluded.next_steps, status = 'draft', approved_by = null
    returning id`;
  return rep.id as number;
}
