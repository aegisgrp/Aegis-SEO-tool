import type { CrawledPage } from "../crawler/crawl";
import { CHECKS, isHtml, isIndexable } from "./registry";
import {
  GROUPS, SEVERITY_WEIGHT, EFFORT_VALUE,
  type AuditContext, type CheckDef, type Group, type IssueRow,
} from "./types";

export type CheckResult = {
  id: string;
  ran: boolean;
  triggered: boolean;
  affected: number;       // số trang dính lỗi (hoặc 1 nếu cấp site)
  applicable: number;     // số trang trong mẫu số
  ratio: number;          // tỷ lệ theo giá trị trang, 0..1
  affectedValue: number;  // tổng giá trị trang dính lỗi
};

export type GroupScore = { score: number | null; weight: number; checksRun: number; checksTotal: number; blocker: boolean; partial: boolean };

export type ScoreResult = {
  score: number | null;
  coverage: number;
  groups: Record<Group, GroupScore>;
  blockers: string[];
  counts: { error: number; warning: number; notice: number };
};

function applicableSet(pages: CrawledPage[], applies: "all" | "html" | "indexable" | undefined) {
  if (applies === "all") return pages;
  if (applies === "html") return pages.filter(isHtml);
  return pages.filter(isIndexable);
}

/** Chạy toàn bộ check trên dữ liệu crawl. Check thiếu nguồn dữ liệu được ghi là chưa chạy. */
export function runChecks(ctx: AuditContext, checks: CheckDef[] = CHECKS): { issues: IssueRow[]; results: CheckResult[] } {
  const pages = [...ctx.crawl.pages.values()];
  const issues: IssueRow[] = [];
  const results: CheckResult[] = [];
  const valueOf = (url: string) => {
    const p = ctx.crawl.pages.get(url);
    const base = p?.value ?? 1;
    return ctx.priorityUrls.has(url) || (p && ctx.priorityUrls.has(p.finalUrl)) ? Math.max(base, 3) : base;
  };

  for (const c of checks) {
    if (c.needs && !ctx.available.has(c.needs)) {
      results.push({ id: c.id, ran: false, triggered: false, affected: 0, applicable: 0, ratio: 0, affectedValue: 0 });
      continue;
    }
    const pool = applicableSet(pages, c.applies);
    const poolValue = pool.reduce((s, p) => s + valueOf(p.url), 0) || 1;

    if (c.scope === "page") {
      let affected = 0;
      let affectedValue = 0;
      for (const p of pool) {
        let d: Record<string, unknown> | null | false = null;
        try {
          d = c.test(p, ctx);
        } catch {
          d = null;
        }
        if (d) {
          affected++;
          affectedValue += valueOf(p.url);
          issues.push({ check_id: c.id, page_url: p.url, details: d });
        }
      }
      results.push({ id: c.id, ran: true, triggered: affected > 0, affected, applicable: pool.length, ratio: affectedValue / poolValue, affectedValue });
    } else {
      let r: ReturnType<typeof c.test> = null;
      try {
        r = c.test(ctx);
      } catch {
        r = null;
      }
      if (!r) {
        results.push({ id: c.id, ran: true, triggered: false, affected: 0, applicable: pool.length, ratio: 0, affectedValue: 0 });
        continue;
      }
      if (r.pages?.length) {
        const seen = new Set<string>();
        let affectedValue = 0;
        for (const h of r.pages) {
          issues.push({ check_id: c.id, page_url: h.url, details: h.details ?? {} });
          if (!seen.has(h.url)) {
            seen.add(h.url);
            affectedValue += valueOf(h.url);
          }
        }
        const ratio = r.ratio ?? Math.min(1, affectedValue / poolValue);
        results.push({ id: c.id, ran: true, triggered: true, affected: seen.size, applicable: pool.length, ratio, affectedValue });
      } else {
        issues.push({ check_id: c.id, page_url: null, details: r.details ?? {} });
        results.push({ id: c.id, ran: true, triggered: true, affected: 1, applicable: 1, ratio: r.ratio ?? 1, affectedValue: 3 });
      }
    }
  }
  return { issues, results };
}

/**
 * Điểm nhóm = 100 × (1 − Σ(hệ số × tỷ lệ theo giá trị trang) ÷ Σ hệ số các check đã chạy).
 * Blocker: điểm nhóm tối đa 40, điểm tổng tối đa 60. Nhóm không có check nào chạy được: chưa chấm.
 */
export function computeScores(results: CheckResult[], checks: CheckDef[] = CHECKS): ScoreResult {
  const byId = new Map(checks.map((c) => [c.id, c]));
  const groups = {} as Record<Group, GroupScore>;
  const blockers: string[] = [];
  const counts = { error: 0, warning: 0, notice: 0 };

  for (const g of Object.keys(GROUPS) as Group[]) {
    const inGroup = results.filter((r) => byId.get(r.id)?.group === g);
    const ran = inGroup.filter((r) => r.ran && SEVERITY_WEIGHT[byId.get(r.id)!.severity] > 0);
    let wSum = 0;
    let penalty = 0;
    let blocker = false;
    for (const r of ran) {
      const c = byId.get(r.id)!;
      const w = SEVERITY_WEIGHT[c.severity];
      wSum += w;
      penalty += w * Math.min(1, r.ratio);
      if (r.triggered && c.blocker) {
        blocker = true;
        blockers.push(c.id);
      }
    }
    let score: number | null = wSum ? 100 * (1 - penalty / wSum) : null;
    if (score !== null && blocker) score = Math.min(score, 40);
    groups[g] = {
      score: score === null ? null : Math.round(score * 10) / 10,
      weight: GROUPS[g].weight,
      checksRun: inGroup.filter((r) => r.ran).length,
      checksTotal: inGroup.length,
      blocker,
      partial: inGroup.some((r) => !r.ran),
    };
  }
  for (const r of results) if (r.triggered) counts[byId.get(r.id)!.severity]++;

  // Độ phủ: trọng số nhóm × tỷ lệ check chạy được (nhóm thiếu nguồn dữ liệu chỉ được tính một phần)
  let wTotal = 0;
  let acc = 0;
  let coverage = 0;
  for (const g of Object.values(groups)) {
    if (g.score === null) continue;
    wTotal += g.weight;
    acc += g.weight * g.score;
    coverage += g.checksTotal ? (g.weight * g.checksRun) / g.checksTotal : 0;
  }
  let score = wTotal ? acc / wTotal : null;
  if (score !== null && blockers.length) score = Math.min(score, 60);
  return { score: score === null ? null : Math.round(score * 10) / 10, coverage: Math.round(coverage), groups, blockers, counts };
}

export function scoreBand(score: number | null): { label: string; tone: "good" | "warn" | "bad" | "none" } {
  if (score === null) return { label: "Chưa chấm", tone: "none" };
  if (score >= 85) return { label: "Tốt", tone: "good" };
  if (score >= 65) return { label: "Cần cải thiện", tone: "warn" };
  return { label: "Yếu", tone: "bad" };
}

/** Tác động của một lỗi để xếp việc: hệ số mức × tổng giá trị trang dính lỗi (có trần). */
export function issueImpact(c: CheckDef, r: CheckResult): number {
  const sev = c.severity === "error" ? 3 : c.severity === "warning" ? 2 : 0.5;
  const reach = c.scope === "site" && r.affected <= 1 ? 10 * r.ratio : r.affectedValue;
  const base = sev * Math.min(60, Math.max(1, reach)) * (c.blocker ? 5 : 1);
  return Math.round(base * 10) / 10;
}

export function priorityOf(impact: number, effort: keyof typeof EFFORT_VALUE) {
  return Math.round((impact / EFFORT_VALUE[effort]) * 10) / 10;
}
