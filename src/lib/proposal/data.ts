// Chụp lại dữ liệu tại thời điểm tạo proposal, để file không đổi khi dữ liệu trong tool thay đổi.
import { sql, num } from "../db";
import { getProject, type Project } from "../projects";
import { getAgency } from "../settings";
import { GROUPS, type Group } from "../checks/types";
import { CHECKS } from "../checks/registry";
import { loadRecommendations } from "../recommendations";
import { kpiSnapshot, trafficSummary } from "../kpi";
import { loadRequestStates } from "../next-steps";
import { REQUESTS } from "../client-requests";
import type { BrandLite, ProposalData } from "./types";

const day = (d: Date | string) => new Date(d).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const iso = (d: Date) => d.toISOString().slice(0, 10);
const n0 = (n: number) => Math.round(n).toLocaleString("vi-VN");

async function kpis(p: Project, audit: ProposalData["audit"], errors: number): Promise<ProposalData["kpis"]> {
  const out: ProposalData["kpis"] = [];
  if (audit?.score != null) {
    out.push({ label: "Điểm sức khỏe website", current: `${audit.score.toLocaleString("vi-VN")}/100`, target: audit.score >= 90 ? "Giữ từ 90 trở lên" : "Từ 90 trở lên", how: "Quét lại website mỗi tuần bằng cùng bộ tiêu chí" });
    out.push({ label: "Số nhóm lỗi nghiêm trọng", current: String(errors), target: "0", how: "Kết quả quét lại sau mỗi đợt chỉnh sửa" });
  }
  const now = new Date();
  const t = await trafficSummary(p.id, iso(new Date(now.getTime() - 28 * 86400000)), iso(now));
  if (t.gsc) out.push({ label: "Lượt nhấp từ Google (28 ngày)", current: n0(t.gsc.clicks), target: "Tăng so với mốc hiện tại, chốt con số sau tháng đầu", how: "Google Search Console" });
  else out.push({ label: "Lượt nhấp từ Google (28 ngày)", current: "Chưa có số liệu", target: "Chốt sau khi kết nối Search Console", how: "Google Search Console" });
  if (t.ga4) out.push({ label: "Lượt liên hệ từ tìm kiếm tự nhiên (28 ngày)", current: n0(t.ga4.conversions), target: "Tăng so với mốc hiện tại", how: "Google Analytics 4 (sự kiện chính)" });
  else out.push({ label: "Lượt liên hệ từ website", current: "Chưa đo", target: "Có số đo trong 30 ngày đầu", how: "Google Analytics 4 (sự kiện chính)" });
  const k = await kpiSnapshot(p.id);
  const last = k.targets[k.targets.length - 1];
  if (k.hasData) out.push({ label: "Tỷ lệ từ khóa trong Top 10", current: `${Math.round(k.current.top10Pct)}% của ${k.current.tracked} từ khóa`, target: last ? `${last.top10_pct}% vào tháng thứ ${last.month_index}` : "Chốt cùng bộ từ khóa", how: "Đo thứ hạng hằng tuần" });
  else out.push({ label: "Tỷ lệ từ khóa trong Top 10", current: "Chưa đo", target: last && p.stage === "client" ? `${last.top10_pct}% vào tháng thứ ${last.month_index}` : "Chốt sau khi thống nhất bộ từ khóa", how: "Đo thứ hạng hằng tuần" });
  return out;
}

/** Kết quả quét thương hiệu gần nhất (có từ khi bật tính năng Thương hiệu và MXH). */
async function loadBrand(projectId: number): Promise<BrandLite | null> {
  const [t] = await sql`select to_regclass('brand_scans') as t`;
  if (!t.t) return null;
  const [s] = await sql`select data from brand_scans where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  return (s?.data?.proposal as BrandLite) ?? null;
}

export async function collectProposalData(projectId: number): Promise<ProposalData> {
  const p = await getProject(projectId);
  const host = p.domain.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const [run] = await sql`select * from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  const recsFull = await loadRecommendations(projectId, { examples: 3 });
  const recs = recsFull.map((r) => ({
    id: r.id, title: r.title, pillar: r.pillar, kind: r.kind, phase: r.phase, impact: r.impact, effort: r.effort, owner: r.owner, severity: r.severity,
    why: r.why, steps: r.steps, verify: r.verify, evidence: r.evidence, examples: r.examples.slice(0, 3), estGain: r.estGain,
  }));
  const checks = (run?.summary?.checks ?? []) as { id: string; ran: boolean }[];
  const audit: ProposalData["audit"] = run
    ? {
        runId: run.id,
        date: day(run.finished_at),
        pages: run.pages_crawled,
        score: run.score == null ? null : num(run.score),
        coverage: run.coverage == null ? null : num(run.coverage),
        siteKind: (p as any).site_kind ?? null,
        groups: (Object.keys(GROUPS) as Group[]).map((g) => ({ id: g, label: GROUPS[g].label, score: run.group_scores?.[g]?.score ?? null, partial: Boolean(run.group_scores?.[g]?.partial) })),
        counts: run.summary?.counts ?? { error: 0, warning: 0, notice: 0 },
        checksRun: checks.filter((c) => c.ran).length,
        checksTotal: CHECKS.length,
        available: run.summary?.available ?? [],
      }
    : null;
  const states = await loadRequestStates(p);
  const requests = REQUESTS.filter((r) => {
    const s = states.get(r.id)?.status;
    return s !== "received" && s !== "skipped";
  }).map((r) => ({ title: r.title, why: r.why, status: states.get(r.id)?.status ?? "todo" }));

  return {
    version: 1,
    generatedAt: day(new Date()),
    stage: p.stage === "prospect" ? "prospect" : "client",
    client: { name: p.name, brand: p.brand_name || p.name.replace(/\s*\(.*\)$/, ""), domain: p.domain, host, industry: p.industry ?? null },
    agency: await getAgency(),
    audit,
    recs,
    kpis: await kpis(p, audit, recs.filter((r) => r.severity === "error").length),
    requests,
    brand: await loadBrand(projectId),
    narrative: null,
  };
}
