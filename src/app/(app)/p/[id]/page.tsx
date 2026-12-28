import Link from "next/link";
import { sql } from "@/lib/db";
import { features } from "@/lib/env";
import { getProject, contractMonth } from "@/lib/projects";
import { getRunPair } from "@/lib/audit-data";
import { developmentDirection, taskStats } from "@/lib/roadmap";
import { kpiSnapshot, trafficSummary } from "@/lib/kpi";
import { monthSpend } from "@/lib/usage";
import { scoreBand } from "@/lib/checks/engine";
import { GROUPS, type Group } from "@/lib/checks/types";
import { PageHead, Card, Stat, Bar, fmtNum, fmtPct, fmtDate, fmtUsd } from "@/components/ui";
import { JobStatus } from "@/components/JobList";
import { SubmitButton } from "@/components/SubmitButton";
import { runAudit, convertToClient } from "../../actions";
import { nextSteps } from "@/lib/next-steps";

function isoDaysAgo(n: number) {
  return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
}

export default async function Overview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProject(id);
  const { run } = await getRunPair(p.id);
  const kpi = await kpiSnapshot(p.id);
  const direction = developmentDirection(run?.group_scores ?? null, kpi.hasData ? kpi.current.top10Pct : null);
  const stats = await taskStats(p.id);
  const traffic = await trafficSummary(p.id, isoDaysAgo(30), isoDaysAgo(2));
  const spend = await monthSpend(p.id);
  const [counts] = await sql`
    select
      (select count(*)::int from keywords where project_id = ${p.id} and status = 'approved') as kw_approved,
      (select count(*)::int from keywords where project_id = ${p.id}) as kw_total,
      (select count(*)::int from clusters where project_id = ${p.id}) as clusters,
      (select count(*)::int from articles where project_id = ${p.id} and status not in ('published')) as content_wip,
      (select count(*)::int from articles where project_id = ${p.id} and status = 'published') as content_pub,
      (select count(*)::int from trend_items where project_id = ${p.id} and status = 'new') as trends_new`;
  const score = run?.score == null ? null : Number(run.score);
  const band = scoreBand(score);
  const month = contractMonth(p);
  const steps = await nextSteps(p);
  const current = steps.find((x) => !x.done && !x.blocked);
  const prospect = p.stage === "prospect";

  return (
    <>
      <PageHead
        title={p.name}
        sub={prospect ? `${p.domain} · Khách tiềm năng, chỉ dùng dữ liệu công khai` : `${p.domain} · ${p.country}, ${p.language_code}, ${p.device} · tháng thứ ${month} của hợp đồng (bắt đầu ${fmtDate(p.start_date)})`}
        actions={
          <>
            {prospect && (
              <form action={convertToClient} className="inline-form">
                <input type="hidden" name="id" value={p.id} />
                <SubmitButton className="btn" confirm="Chuyển thành khách đang làm? Tool sẽ bắt đầu quét hằng tuần và theo dõi KPI.">Khách đã ký: chuyển thành khách đang làm</SubmitButton>
              </form>
            )}
            <form action={runAudit} className="inline-form">
              <input type="hidden" name="projectId" value={p.id} />
              <SubmitButton className="btn">Quét lại website</SubmitButton>
            </form>
          </>
        }
      />
      <JobStatus projectId={p.id} />

      <Card title={current ? `Việc tiếp theo: ${current.title}` : "Đã xong các bước thiết lập"} className="mb">
        <ol className="next-steps">
          {steps.map((x) => (
            <li key={x.id} className={x.done ? "done" : x === current ? "now" : ""}>
              <span className="tick">{x.done ? "✓" : ""}</span>
              <span>
                <span className="t">{x.title}</span>
                <span className="small muted"> · {x.blocked && !x.done ? `${x.blocked}. ` : ""}{x.detail}</span>
              </span>
              <Link className={`btn sm ${x === current ? "primary" : ""}`} href={x.blocked && !x.done ? "/setup" : x.href}>{x.blocked && !x.done ? "Xem cách kết nối" : x.cta}</Link>
            </li>
          ))}
        </ol>
      </Card>

      <div className={`notice ${direction.tone === "good" ? "good" : direction.tone === "bad" ? "bad" : "warn"} mb`}>
        <strong>Hướng đề xuất: {direction.title}.</strong> {direction.detail} <Link href={`/p/${p.id}/roadmap`}>Mở đề xuất</Link>
      </div>

      <div className="grid grid-4">
        <Link href={`/p/${p.id}/audit`} className="card stat" style={{ color: "inherit", textDecoration: "none" }}>
          <div className="label">Điểm sức khỏe SEO</div>
          <div className={`score-big ${band.tone}`}>{score === null ? "–" : fmtNum(score)}</div>
          <div className="hint">{run ? `${band.label} · độ phủ ${fmtNum(run.coverage)}% · ${fmtDate(run.finished_at)}` : "Chưa audit"}</div>
        </Link>
        {!prospect && <><Stat
          label="Top 10 hiện tại"
          value={kpi.hasData ? fmtPct(kpi.current.top10Pct) : "–"}
          hint={kpi.next ? `Mốc tháng ${kpi.next.month_index}: ${fmtPct(kpi.next.top10_pct)} Top 10` : "Chưa đặt KPI"}
          tone={kpi.hasData && kpi.next ? (kpi.current.top10Pct >= kpi.next.top10_pct ? "good" : "warn") : undefined}
        />
        <Stat
          label="Top 5 hiện tại"
          value={kpi.hasData ? fmtPct(kpi.current.top5Pct) : "–"}
          hint={kpi.next ? `Mốc tháng ${kpi.next.month_index}: ${fmtPct(kpi.next.top5_pct)} Top 5` : ""}
          tone={kpi.hasData && kpi.next ? (kpi.current.top5Pct >= kpi.next.top5_pct ? "good" : "warn") : undefined}
        />
        <Stat
          label="Lượt nhấp từ Google (28 ngày)"
          value={traffic.gsc ? fmtNum(traffic.gsc.clicks) : "–"}
          hint={traffic.gsc ? `${fmtNum(traffic.gsc.impressions)} hiển thị · CTR ${fmtPct(traffic.gsc.ctr, 1)}` : p.gsc_property ? "Chờ đồng bộ Search Console" : <Link href={`/p/${p.id}/google`}>Kết nối Search Console →</Link>}
        /></>}
      </div>

      <div className="grid grid-2 mt">
        <Card title="Điểm theo nhóm" actions={<Link className="btn sm" href={`/p/${p.id}/audit`}>Chi tiết</Link>}>
          {!run ? <p className="faint">Chưa có audit.</p> : (
            <table>
              <tbody>
                {(Object.keys(GROUPS) as Group[]).map((g) => (
                  <tr key={g}>
                    <td className="small" style={{ width: "45%" }}>{GROUPS[g].label}</td>
                    <td><Bar value={run.group_scores?.[g]?.score ?? null} /></td>
                    <td className="num" style={{ width: 50 }}>{run.group_scores?.[g]?.score == null ? "–" : fmtNum(run.group_scores[g].score)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Tình hình các mảng">
          <table>
            <tbody>
              <tr><td>Đề xuất</td><td>{stats.proposed ?? 0} chờ duyệt · {stats.approved ?? 0} đã duyệt · {stats.in_progress ?? 0} đang làm · {stats.done ?? 0} xong</td><td><Link href={`/p/${p.id}/roadmap`}>Mở</Link></td></tr>
              <tr><td>Từ khóa</td><td>{counts.kw_approved} đã duyệt / {counts.kw_total} · {counts.clusters} cụm</td><td><Link href={`/p/${p.id}/keywords`}>Mở</Link></td></tr>
              <tr><td>Thứ hạng</td><td>{kpi.hasData ? `${kpi.current.top10}/${kpi.current.tracked} từ khóa Top 10 · đo gốc ${fmtDate(kpi.baselineAt)}` : "Chưa đo"}</td><td><Link href={`/p/${p.id}/rank`}>Mở</Link></td></tr>
              <tr><td>Nội dung</td><td>{counts.content_wip} đang làm · {counts.content_pub} đã đăng</td><td><Link href={`/p/${p.id}/content`}>Mở</Link></td></tr>
              <tr><td>Trend</td><td>{counts.trends_new} truy vấn mới chờ xem</td><td><Link href={`/p/${p.id}/trends`}>Mở</Link></td></tr>
              <tr><td>Truy cập tự nhiên (GA4, 28 ngày)</td><td>{traffic.ga4 ? `${fmtNum(traffic.ga4.sessions)} phiên · ${fmtNum(traffic.ga4.conversions)} chuyển đổi` : p.ga4_property ? "Chờ đồng bộ" : "Chưa kết nối GA4"}</td><td><Link href={`/p/${p.id}/google`}>{p.ga4_property ? "Xem" : "Kết nối"}</Link></td></tr>
              <tr><td>Chi phí API tháng này</td><td>{fmtUsd(spend)} / hạn mức {fmtUsd(p.monthly_budget_usd)}</td><td><Link href="/usage">Mở</Link></td></tr>
            </tbody>
          </table>
        </Card>
      </div>

      {(!features.dataforseo || !features.google || !features.ai) && (
        <div className="notice mt">
          Đang chạy thiếu: {[!features.dataforseo && "DataForSEO (từ khóa, thứ hạng, backlink)", !features.google && "Google service account (Search Console, GA4)", !features.ai && "AI (brief, giải thích, tóm tắt), kết nối ở trang Mô hình AI"].filter(Boolean).join("; ")}.{" "}
          <Link href="/setup">Xem cách kết nối</Link>
        </div>
      )}

      <p className="small muted mt">Muốn xem tool đã chạy những gì cho khách này? Mở <Link href={`/p/${p.id}/log`}>Nhật ký</Link>.</p>
    </>
  );
}
