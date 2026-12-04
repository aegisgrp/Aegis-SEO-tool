import type { KpiPoint, KpiTarget } from "@/lib/kpi";

/** Biểu đồ đường SVG: % Top 5, % Top 10 theo tuần, kèm các mốc KPI. */
export function KpiChart({ points, targets }: { points: KpiPoint[]; targets: KpiTarget[] }) {
  const W = 760;
  const H = 240;
  const pad = { l: 40, r: 16, t: 14, b: 28 };
  if (points.length < 1) return <p className="faint small">Cần ít nhất một lần đo để vẽ biểu đồ.</p>;
  const t0 = new Date(points[0].date).getTime();
  const lastTarget = targets.length ? targets[targets.length - 1].due.getTime() : 0;
  const t1 = Math.max(new Date(points[points.length - 1].date).getTime(), lastTarget, t0 + 7 * 86400000);
  const maxY = Math.max(20, ...points.map((p) => p.top10Pct), ...targets.map((t) => t.top10_pct)) * 1.1;
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / maxY) * (H - pad.t - pad.b);
  const line = (key: "top5Pct" | "top10Pct") => points.map((p, i) => `${i ? "L" : "M"}${x(new Date(p.date).getTime()).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxY * f));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Biểu đồ tỷ lệ Top 5 và Top 10 theo tuần">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="#efede8" />
          <text x={pad.l - 6} y={y(v) + 4} fontSize="11" textAnchor="end" fill="#8a877f">{v}%</text>
        </g>
      ))}
      {targets.map((t) => {
        const tx = x(t.due.getTime());
        if (tx < pad.l || tx > W - pad.r + 1) return null;
        return (
          <g key={t.month_index}>
            <line x1={tx} x2={tx} y1={pad.t} y2={H - pad.b} stroke="#e4e1da" strokeDasharray="3 3" />
            <circle cx={tx} cy={y(t.top10_pct)} r="5" fill="none" stroke="#2557d6" strokeWidth="2" />
            <circle cx={tx} cy={y(t.top5_pct)} r="5" fill="none" stroke="#1f8a4c" strokeWidth="2" />
            <text x={tx} y={H - 10} fontSize="11" textAnchor="middle" fill="#55534e">Tháng {t.month_index}</text>
          </g>
        );
      })}
      <path d={line("top10Pct")} fill="none" stroke="#2557d6" strokeWidth="2" />
      <path d={line("top5Pct")} fill="none" stroke="#1f8a4c" strokeWidth="2" />
      {points.map((p) => (
        <g key={p.date}>
          <circle cx={x(new Date(p.date).getTime())} cy={y(p.top10Pct)} r="3" fill="#2557d6" />
          <circle cx={x(new Date(p.date).getTime())} cy={y(p.top5Pct)} r="3" fill="#1f8a4c" />
        </g>
      ))}
      <g fontSize="12">
        <rect x={pad.l + 8} y={pad.t} width="10" height="3" fill="#2557d6" />
        <text x={pad.l + 22} y={pad.t + 5} fill="#1d1d1b">% Top 10</text>
        <rect x={pad.l + 90} y={pad.t} width="10" height="3" fill="#1f8a4c" />
        <text x={pad.l + 104} y={pad.t + 5} fill="#1d1d1b">% Top 5</text>
        <text x={pad.l + 170} y={pad.t + 5} fill="#8a877f">Vòng tròn rỗng: mốc KPI cam kết</text>
      </g>
    </svg>
  );
}
