import Link from "next/link";
import { sql, num } from "@/lib/db";
import { features } from "@/lib/env";
import { getProject } from "@/lib/projects";
import { kpiSnapshot, kpiHistory, trafficSummary } from "@/lib/kpi";
import { PageHead, Card, Stat, Badge, Empty, NeedsSetup, fmtNum, fmtPct, fmtDate, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { JobList } from "@/components/JobList";
import { KpiChart } from "./KpiChart";
import { checkNow, syncGoogle } from "./actions";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);

function delta(cur: number | null | undefined, prev: number | null | undefined, digits = 0, invert = false) {
  if (cur == null || prev == null) return null;
  const d = cur - prev;
  if (Math.abs(d) < 10 ** -digits / 2) return <span className="faint">không đổi</span>;
  const good = invert ? d < 0 : d > 0;
  return <span style={{ color: good ? "var(--good)" : "var(--bad)" }}>{d > 0 ? "+" : ""}{fmtNum(d, digits)}</span>;
}

export default async function RankPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProject(id);
  const snap = await kpiSnapshot(p.id);
  const history = await kpiHistory(p.id, 26);
  const cur = snap.current;
  const next = snap.next;

  // Đạt/không đạt các mốc đã qua
  const targetRows = await Promise.all(
    snap.targets.map(async (t) => {
      const past = t.due.getTime() < Date.now();
      const at = past ? (await kpiSnapshot(p.id, t.due)).current : null;
      return { ...t, past, at };
    }),
  );

  const positions = await sql`
    select k.id, k.keyword, k.is_priority, c.name as cluster, r1.position, r1.url, r1.checked_at, r1.ai_overview, r1.ai_overview_cited, r2.position as prev,
      (select min(position) from rank_checks where keyword_id = k.id) as best
    from keywords k
    left join clusters c on c.id = k.cluster_id
    left join lateral (select * from rank_checks where keyword_id = k.id order by checked_at desc limit 1) r1 on true
    left join lateral (select position from rank_checks where keyword_id = k.id order by checked_at desc offset 1 limit 1) r2 on true
    where k.project_id = ${p.id} and k.status = 'approved'
    order by r1.position asc nulls last, k.keyword`;
  const alerts = positions.filter((r) => {
    if (r.prev == null || !r.checked_at) return false;
    const pos = r.position == null ? null : num(r.position);
    const prev = num(r.prev);
    return (pos == null && prev <= 30) || (pos != null && pos - prev >= 5) || (prev <= 10 && (pos == null || pos > 10));
  });
  const aio = positions.filter((r) => r.ai_overview).length;
  const aioCited = positions.filter((r) => r.ai_overview_cited).length;

  const end = daysAgo(2);
  const trafficNow = await trafficSummary(p.id, iso(daysAgo(29)), iso(end));
  const trafficPrev = await trafficSummary(p.id, iso(daysAgo(57)), iso(daysAgo(30)));
  const dfs = features.dataforseo;
  const google = features.google && Boolean(p.gsc_property || p.ga4_property);

  const tone5 = next ? (cur.top5Pct >= next.top5_pct ? "good" : "warn") : undefined;
  const tone10 = next ? (cur.top10Pct >= next.top10_pct ? "good" : "warn") : undefined;

  return (
    <>
      <PageHead
        title="Thứ hạng và KPI"
        sub={`Tháng thứ ${snap.contractMonth} của hợp đồng · ${cur.tracked} từ khóa đã duyệt · đo tại ${p.country}, ${p.language_code}, ${p.device}`}
        actions={
          <>
            <form action={syncGoogle} className="inline-form">
              <input type="hidden" name="projectId" value={p.id} />
              {google ? <SubmitButton className="btn">Đồng bộ Search Console, GA4</SubmitButton> : <button className="btn" disabled title="Cần service account và property">Đồng bộ Google</button>}
            </form>
            <form action={checkNow} className="inline-form">
              <input type="hidden" name="projectId" value={p.id} />
              {dfs && cur.tracked > 0 ? <SubmitButton>Đo ngay</SubmitButton> : <button className="btn primary" disabled>Đo ngay</button>}
            </form>
          </>
        }
      />
      {!dfs && <div className="mb"><NeedsSetup what="DataForSEO">Đo thứ hạng cần DataForSEO SERP API (khoảng 0,5 USD mỗi tháng cho 200 từ khóa đo tuần).</NeedsSetup></div>}
      {cur.tracked === 0 && (
        <div className="notice mb">
          Chưa có từ khóa đã duyệt. Duyệt bộ từ khóa ở <Link href={`/p/${p.id}/keywords`}>Nghiên cứu từ khóa</Link> hoặc nhập CSV kèm tùy chọn "Duyệt luôn" để đo baseline.
        </div>
      )}
      {snap.baselineAt ? (
        <p className="small muted mb">Baseline: lần đo đầu tiên ngày {fmtDate(snap.baselineAt)}.</p>
      ) : cur.tracked > 0 ? (
        <div className="notice warn mb">Chưa có lần đo nào. Đo sớm để có thứ hạng gốc làm mốc so sánh KPI.</div>
      ) : null}

      <div className="grid grid-4 mb">
        <Stat label="Top 3" value={fmtNum(cur.top3)} hint={`${fmtPct(cur.tracked ? (cur.top3 / cur.tracked) * 100 : 0)} bộ từ khóa`} />
        <Stat label="Top 5" value={fmtPct(cur.top5Pct, 1)} tone={tone5} hint={next ? `Mốc tháng ${next.month_index}: ${fmtPct(next.top5_pct)} (${cur.top5} từ)` : `${cur.top5} từ`} />
        <Stat label="Top 10" value={fmtPct(cur.top10Pct, 1)} tone={tone10} hint={next ? `Mốc tháng ${next.month_index}: ${fmtPct(next.top10_pct)} (${cur.top10} từ)` : `${cur.top10} từ`} />
        <Stat label="Top 20" value={fmtNum(cur.top20)} hint={cur.avgPos ? `Vị trí trung bình ${fmtNum(cur.avgPos, 1)} (từ có thứ hạng)` : "Chưa có thứ hạng"} />
      </div>

      <div className="grid grid-2 mb">
        <Card title="Xu hướng theo tuần">
          <KpiChart points={history} targets={snap.targets} />
        </Card>
        <Card title="Mốc KPI cam kết">
          {targetRows.length === 0 ? (
            <Empty>Chưa đặt mốc KPI. Thêm trong <Link href={`/p/${p.id}/settings`}>Cài đặt project</Link>.</Empty>
          ) : (
            <table>
              <thead><tr><th>Mốc</th><th>Hạn</th><th className="num">Top 5</th><th className="num">Top 10</th><th>Kết quả</th></tr></thead>
              <tbody>
                {targetRows.map((t) => {
                  const ok = t.at ? t.at.top5Pct >= t.top5_pct && t.at.top10Pct >= t.top10_pct : null;
                  return (
                    <tr key={t.month_index}>
                      <td>Tháng {t.month_index}</td>
                      <td className="small">{fmtDate(t.due)}</td>
                      <td className="num">{fmtPct(t.top5_pct)}</td>
                      <td className="num">{fmtPct(t.top10_pct)}</td>
                      <td className="small">
                        {t.past ? (
                          t.at && t.at.tracked ? (
                            <Badge tone={ok ? "good" : "bad"}>{ok ? "Đạt" : "Chưa đạt"} · {fmtPct(t.at.top5Pct)} / {fmtPct(t.at.top10Pct)}</Badge>
                          ) : <span className="faint">Không có dữ liệu</span>
                        ) : next?.month_index === t.month_index ? (
                          <Badge tone="info">Mốc kế tiếp</Badge>
                        ) : <span className="faint">Chưa tới</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {history.length > 0 && (
            <details className="mt">
              <summary className="small">Bảng số liệu theo tuần</summary>
              <table className="mt">
                <thead><tr><th>Tuần</th><th className="num">Từ khóa</th><th className="num">Top 5</th><th className="num">Top 10</th><th className="num">% Top 5</th><th className="num">% Top 10</th></tr></thead>
                <tbody>
                  {[...history].reverse().map((h) => (
                    <tr key={h.date}>
                      <td className="small">{fmtDate(h.date)}</td>
                      <td className="num">{h.tracked}</td>
                      <td className="num">{h.top5}</td>
                      <td className="num">{h.top10}</td>
                      <td className="num">{fmtPct(h.top5Pct, 1)}</td>
                      <td className="num">{fmtPct(h.top10Pct, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </Card>
      </div>

      <div className="grid grid-2 mb">
        <Card title="Search Console, GA4 (28 ngày, so với 28 ngày trước)">
          {!trafficNow.gsc && !trafficNow.ga4 ? (
            google ? <p className="faint small">Chưa có dữ liệu. Bấm "Đồng bộ Search Console, GA4".</p> : <NeedsSetup what="Google service account">Khách thêm email service account vào Search Console và GA4, rồi nhập property trong Cài đặt project.</NeedsSetup>
          ) : (
            <table>
              <thead><tr><th>Chỉ số</th><th className="num">28 ngày</th><th className="num">Thay đổi</th></tr></thead>
              <tbody>
                {trafficNow.gsc && (
                  <>
                    <tr><td>Lượt hiển thị</td><td className="num">{fmtNum(trafficNow.gsc.impressions)}</td><td className="num">{delta(trafficNow.gsc.impressions, trafficPrev.gsc?.impressions)}</td></tr>
                    <tr><td>Lượt nhấp</td><td className="num">{fmtNum(trafficNow.gsc.clicks)}</td><td className="num">{delta(trafficNow.gsc.clicks, trafficPrev.gsc?.clicks)}</td></tr>
                    <tr><td>CTR</td><td className="num">{fmtPct(trafficNow.gsc.ctr, 2)}</td><td className="num">{delta(trafficNow.gsc.ctr, trafficPrev.gsc?.ctr, 2)}</td></tr>
                    <tr><td>Vị trí trung bình</td><td className="num">{fmtNum(trafficNow.gsc.position, 1)}</td><td className="num">{delta(trafficNow.gsc.position, trafficPrev.gsc?.position, 1, true)}</td></tr>
                  </>
                )}
                {trafficNow.ga4 && (
                  <>
                    <tr><td>Truy cập tự nhiên</td><td className="num">{fmtNum(trafficNow.ga4.sessions)}</td><td className="num">{delta(trafficNow.ga4.sessions, trafficPrev.ga4?.sessions)}</td></tr>
                    <tr><td>Chuyển đổi (key event)</td><td className="num">{fmtNum(trafficNow.ga4.conversions)}</td><td className="num">{delta(trafficNow.ga4.conversions, trafficPrev.ga4?.conversions)}</td></tr>
                  </>
                )}
              </tbody>
            </table>
          )}
        </Card>
        <Card title={`Cảnh báo tụt hạng (${alerts.length})`}>
          {alerts.length === 0 ? (
            <p className="faint small">Không có từ khóa tụt từ 5 bậc trở lên hoặc rơi khỏi top 10 so với lần đo trước.</p>
          ) : (
            <table>
              <thead><tr><th>Từ khóa</th><th className="num">Trước</th><th className="num">Nay</th></tr></thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td>{a.keyword}</td>
                    <td className="num">{fmtNum(a.prev)}</td>
                    <td className="num" style={{ color: "var(--bad)" }}>{a.position == null ? "ngoài 100" : fmtNum(a.position)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {aio > 0 && <p className="small muted mt">{aio} từ khóa có AI Overview, site được trích dẫn ở {aioCited} từ.</p>}
        </Card>
      </div>

      <Card title="Vị trí từng từ khóa">
        {positions.length === 0 ? (
          <Empty>Chưa có từ khóa đã duyệt.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Từ khóa</th><th>Cụm</th><th className="num">Vị trí</th><th className="num">Thay đổi</th><th className="num">Tốt nhất</th><th>URL xếp hạng</th><th>AI Overview</th><th>Đo lúc</th></tr>
              </thead>
              <tbody>
                {positions.map((r) => (
                  <tr key={r.id}>
                    <td>{r.keyword} {r.is_priority && <Badge tone="info">hằng ngày</Badge>}</td>
                    <td className="small faint">{r.cluster ?? "–"}</td>
                    <td className="num"><strong>{r.checked_at ? (r.position == null ? "ngoài 100" : r.position) : "–"}</strong></td>
                    <td className="num">{r.prev != null && r.position != null ? delta(num(r.position), num(r.prev), 0, true) : r.prev != null && r.position == null ? <span style={{ color: "var(--bad)" }}>mất</span> : "–"}</td>
                    <td className="num faint">{fmtNum(r.best)}</td>
                    <td className="small"><span className="truncate" style={{ maxWidth: 280 }}>{r.url ? <a href={r.url} target="_blank" rel="noreferrer">{shortUrl(r.url)}</a> : "–"}</span></td>
                    <td className="small">{r.ai_overview ? (r.ai_overview_cited ? <Badge tone="good">Có, được trích</Badge> : <Badge tone="warn">Có</Badge>) : <span className="faint">Không</span>}</td>
                    <td className="small faint nowrap">{fmtDate(r.checked_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Job gần đây" className="mt">
        <JobList projectId={p.id} types={["rank.check", "google.sync"]} />
      </Card>
    </>
  );
}
