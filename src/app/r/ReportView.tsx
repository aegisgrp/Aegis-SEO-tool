import type { ReportData } from "@/lib/content/report";

const n = (v: unknown, d = 0) => (v == null || !Number.isFinite(Number(v)) ? "–" : Number(v).toLocaleString("vi-VN", { maximumFractionDigits: d }));
const pct = (v: unknown, d = 1) => (v == null ? "–" : `${n(v, d)}%`);
const date = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString("vi-VN") : "–");

function Change({ cur, prev, unit = "", invert = false }: { cur: number | null | undefined; prev: number | null | undefined; unit?: string; invert?: boolean }) {
  if (cur == null || prev == null) return null;
  const d = cur - prev;
  if (Math.abs(d) < 0.05) return <span className="faint small"> (không đổi)</span>;
  const good = invert ? d < 0 : d > 0;
  return <span className="small" style={{ color: good ? "var(--good)" : "var(--bad)" }}> ({d > 0 ? "+" : ""}{n(d, 1)}{unit})</span>;
}

/** Biểu đồ đường Top 5 / Top 10 theo tuần. */
function KpiChart({ history, target5, target10 }: { history: ReportData["history"]; target5?: number; target10?: number }) {
  if (history.length < 2) return <p className="faint small">Cần ít nhất 2 lần đo để vẽ xu hướng.</p>;
  const W = 640, H = 180, P = 28;
  const max = Math.max(100, ...history.map((h) => h.top10Pct));
  const x = (i: number) => P + (i * (W - P * 2)) / (history.length - 1);
  const y = (v: number) => H - P - (v / max) * (H - P * 2);
  const line = (k: "top5Pct" | "top10Pct") => history.map((h, i) => `${x(i)},${y(h[k])}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxWidth: W, height: "auto" }} role="img" aria-label="Tỷ lệ Top 5 và Top 10 theo tuần">
      {[0, 25, 50, 75, 100].map((v) => (
        <g key={v}>
          <line x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="#eee" />
          <text x={4} y={y(v) + 4} fontSize="10" fill="#8a877f">{v}%</text>
        </g>
      ))}
      {target10 != null && <line x1={P} x2={W - P} y1={y(target10)} y2={y(target10)} stroke="#2557d6" strokeDasharray="4 4" opacity="0.5" />}
      {target5 != null && <line x1={P} x2={W - P} y1={y(target5)} y2={y(target5)} stroke="#1f8a4c" strokeDasharray="4 4" opacity="0.5" />}
      <polyline points={line("top10Pct")} fill="none" stroke="#2557d6" strokeWidth="2" />
      <polyline points={line("top5Pct")} fill="none" stroke="#1f8a4c" strokeWidth="2" />
      <text x={P} y={H - 6} fontSize="10" fill="#8a877f">{history[0].date}</text>
      <text x={W - P} y={H - 6} fontSize="10" fill="#8a877f" textAnchor="end">{history[history.length - 1].date}</text>
    </svg>
  );
}

const PILLAR: Record<string, string> = { technical: "Kỹ thuật", content: "Nội dung", authority: "Uy tín", measurement: "Đo lường" };

export function ReportView({ data, summary, nextSteps, approvedBy }: { data: ReportData; summary: string | null; nextSteps: string | null; approvedBy?: string | null }) {
  const [y, m] = data.period.split("-");
  const k = data.kpi;
  const t = k.next;
  const g = data.traffic.gsc, gp = data.trafficPrev.gsc, a = data.traffic.ga4, ap = data.trafficPrev.ga4;
  return (
    <div className="stack">
      <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
        <div>
          <div className="faint small">Báo cáo SEO tháng {Number(m)}/{y}</div>
          <h1 style={{ margin: "2px 0" }}>{data.project.brand_name ?? data.project.name}</h1>
          <div className="muted small">{data.project.domain} · Thị trường đo: {data.project.market} · {date(data.range.from)} đến {date(data.range.to)}</div>
        </div>
        {data.project.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.project.logo_url} alt={data.project.brand_name ?? data.project.name} style={{ maxHeight: 56, maxWidth: 180 }} />
        )}
      </div>

      {summary && (
        <div className="card">
          <h2>Tóm tắt</h2>
          <p style={{ whiteSpace: "pre-line" }}>{summary}</p>
        </div>
      )}

      <div className="card">
        <h2>KPI thứ hạng</h2>
        {k.hasData ? (
          <>
            <div className="grid grid-4">
              <div className="stat"><div className="label">Từ khóa theo dõi</div><div className="value">{n(k.current.tracked)}</div></div>
              <div className="stat"><div className="label">Top 5</div><div className="value">{pct(k.current.top5Pct)}<Change cur={k.current.top5Pct} prev={k.prev?.top5Pct} unit=" điểm" /></div><div className="hint">{t ? `Mốc tháng ${t.month_index}: ${t.top5_pct}%` : ""}</div></div>
              <div className="stat"><div className="label">Top 10</div><div className="value">{pct(k.current.top10Pct)}<Change cur={k.current.top10Pct} prev={k.prev?.top10Pct} unit=" điểm" /></div><div className="hint">{t ? `Mốc tháng ${t.month_index}: ${t.top10_pct}%` : ""}</div></div>
              <div className="stat"><div className="label">Vị trí trung bình</div><div className="value">{n(k.current.avgPos, 1)}</div><div className="hint">trên các từ khóa có thứ hạng</div></div>
            </div>
            <div className="mt">
              <KpiChart history={data.history} target5={t?.top5_pct} target10={t?.top10_pct} />
              <div className="small faint"><span style={{ color: "#1f8a4c" }}>■</span> Top 5 &nbsp; <span style={{ color: "#2557d6" }}>■</span> Top 10 &nbsp; nét đứt: mốc KPI kế tiếp</div>
            </div>
            {k.targets.length > 0 && (
              <table className="mt">
                <thead><tr><th>Mốc cam kết</th><th>Hạn</th><th className="num">Top 5</th><th className="num">Top 10</th></tr></thead>
                <tbody>
                  {k.targets.map((x) => (
                    <tr key={x.month_index}><td>Tháng {x.month_index}</td><td className="small">{date(String(x.due))}</td><td className="num">{x.top5_pct}%</td><td className="num">{x.top10_pct}%</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        ) : (
          <p className="faint">Chưa có dữ liệu thứ hạng trong kỳ.</p>
        )}
      </div>

      <div className="card">
        <h2>Truy cập từ Google</h2>
        {g || a ? (
          <table>
            <thead><tr><th>Chỉ số</th><th className="num">Tháng này</th><th className="num">Tháng trước</th></tr></thead>
            <tbody>
              {g && (
                <>
                  <tr><td>Lượt hiển thị (Search Console)</td><td className="num">{n(g.impressions)}<Change cur={g.impressions} prev={gp?.impressions} /></td><td className="num">{n(gp?.impressions)}</td></tr>
                  <tr><td>Lượt nhấp</td><td className="num">{n(g.clicks)}<Change cur={g.clicks} prev={gp?.clicks} /></td><td className="num">{n(gp?.clicks)}</td></tr>
                  <tr><td>CTR</td><td className="num">{pct(g.ctr, 2)}</td><td className="num">{pct(gp?.ctr, 2)}</td></tr>
                  <tr><td>Vị trí trung bình</td><td className="num">{n(g.position, 1)}</td><td className="num">{n(gp?.position, 1)}</td></tr>
                </>
              )}
              {a && (
                <>
                  <tr><td>Phiên truy cập tự nhiên (GA4)</td><td className="num">{n(a.sessions)}<Change cur={a.sessions} prev={ap?.sessions} /></td><td className="num">{n(ap?.sessions)}</td></tr>
                  <tr><td>Yêu cầu tư vấn (chuyển đổi)</td><td className="num">{n(a.conversions)}<Change cur={a.conversions} prev={ap?.conversions} /></td><td className="num">{n(ap?.conversions)}</td></tr>
                </>
              )}
            </tbody>
          </table>
        ) : (
          <p className="faint">Chưa kết nối Search Console hoặc GA4.</p>
        )}
      </div>

      <div className="grid grid-2">
        <div className="card">
          <h2>Sức khỏe website</h2>
          {data.audit ? (
            <>
              <div className="row" style={{ gap: 12 }}>
                <div className="score-big" style={{ fontSize: 36 }}>{n(data.audit.score)}</div>
                <div className="small muted">/100{data.auditPrev?.score != null && <Change cur={data.audit.score} prev={data.auditPrev.score} />}<div className="faint">Quét ngày {date(data.audit.finished_at)}</div></div>
              </div>
              <table className="mt">
                <tbody>
                  {Object.entries(data.audit.groups).map(([key, v]) => (
                    <tr key={key}><td className="small">{v.label}</td><td className="num">{v.score == null ? <span className="faint small">chưa chấm</span> : <>{n(v.score)}{v.partial && <span className="faint small"> (chấm một phần)</span>}</>}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="faint">Chưa có lần audit nào.</p>
          )}
        </div>
        <div className="card">
          <h2>Từ khóa thay đổi nhiều</h2>
          {data.movers.improved.length + data.movers.declined.length === 0 ? (
            <p className="faint">Chưa có thay đổi so với tháng trước.</p>
          ) : (
            <table>
              <thead><tr><th>Từ khóa</th><th className="num">Trước</th><th className="num">Nay</th></tr></thead>
              <tbody>
                {data.movers.improved.map((x) => <tr key={"u" + x.keyword}><td className="small">{x.keyword}</td><td className="num">{x.from ?? ">100"}</td><td className="num" style={{ color: "var(--good)" }}>{x.to ?? ">100"}</td></tr>)}
                {data.movers.declined.map((x) => <tr key={"d" + x.keyword}><td className="small">{x.keyword}</td><td className="num">{x.from ?? ">100"}</td><td className="num" style={{ color: "var(--bad)" }}>{x.to ?? ">100"}</td></tr>)}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <h2>Việc đã làm trong tháng</h2>
          {data.tasksDone.length === 0 && data.published.length === 0 ? <p className="faint">Chưa ghi nhận.</p> : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {data.tasksDone.map((x, i) => <li key={i} className="small">{x.title} <span className="faint">({PILLAR[x.pillar] ?? x.pillar})</span></li>)}
              {data.published.map((x, i) => <li key={"p" + i} className="small">Đăng bài: {x.url ? <a href={x.url}>{x.title}</a> : x.title} <span className="faint">({date(x.date)})</span></li>)}
            </ul>
          )}
          {(data.measured ?? []).length > 0 && (
            <>
              <h3 className="mt" style={{ fontSize: 14 }}>Kết quả đo lại sau khi sửa</h3>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {(data.measured ?? []).map((x, i) => (
                  <li key={"m" + i} className="small">
                    {x.title}: lượt nhấp 28 ngày từ {n(x.before.clicks)} thành {n(x.after.clicks)}
                    <Change cur={x.after.clicks} prev={x.before.clicks} />
                    {x.before.position != null && x.after.position != null ? <>, vị trí trung bình từ {n(x.before.position, 1)} thành {n(x.after.position, 1)}</> : null}
                  </li>
                ))}
              </ul>
              <p className="faint small">So 28 ngày trước và sau khi hoàn thành, theo Search Console.</p>
            </>
          )}
          {data.links.total > 0 && <p className="small mt">Link offpage đang theo dõi: {data.links.total} ({data.links.live} còn link, {data.links.missing} mất link).</p>}
          {data.backlinks && <p className="small">Tên miền trỏ về: {n(data.backlinks.referring_domains)}.</p>}
        </div>
        <div className="card">
          <h2>Kế hoạch kỳ tới</h2>
          <p style={{ whiteSpace: "pre-line" }}>{nextSteps || "–"}</p>
        </div>
      </div>
      <p className="faint small">Số liệu tổng hợp ngày {date(data.generated_at)}{approvedBy ? ` · Duyệt bởi ${approvedBy}` : ""}. Thứ hạng đo tại Google {data.project.market}.</p>
    </div>
  );
}
