import { sql, num } from "./db";
import { CHECK_MAP } from "./checks/registry";
import type { CheckResult, GroupScore } from "./checks/engine";
import type { Group } from "./checks/types";

export type Run = {
  id: number;
  project_id: number;
  status: string;
  started_at: Date | null;
  finished_at: Date | null;
  pages_crawled: number;
  rendered: boolean;
  score: string | null;
  group_scores: Record<Group, GroupScore> | null;
  coverage: string | null;
  blockers: string[] | null;
  summary: any;
  error: string | null;
};

export async function listRuns(projectId: number, limit = 20): Promise<Run[]> {
  return (await sql`select * from crawl_runs where project_id = ${projectId} order by id desc limit ${limit}`) as unknown as Run[];
}

/** Lần quét được chọn (hoặc lần xong gần nhất) và lần xong trước nó. */
export async function getRunPair(projectId: number, runId?: number | null): Promise<{ run: Run | null; prev: Run | null }> {
  const [run] = runId
    ? await sql`select * from crawl_runs where project_id = ${projectId} and id = ${runId}`
    : await sql`select * from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  if (!run) return { run: null, prev: null };
  const [prev] = await sql`select * from crawl_runs where project_id = ${projectId} and status = 'done' and id < ${run.id} order by id desc limit 1`;
  return { run: run as unknown as Run, prev: (prev as unknown as Run) ?? null };
}

export function checkResults(run: Run | null): CheckResult[] {
  return (run?.summary?.checks ?? []) as CheckResult[];
}

/** Thay đổi giữa hai lần quét: lỗi mới và lỗi đã sửa theo từng check. */
export async function runDiff(runId: number, prevId: number) {
  const rows = await sql`
    with a as (select distinct check_id, coalesce(page_url,'') as u from issues where run_id = ${runId}),
         b as (select distinct check_id, coalesce(page_url,'') as u from issues where run_id = ${prevId})
    select check_id, sum(case when kind = 'new' then 1 else 0 end)::int as new, sum(case when kind = 'fixed' then 1 else 0 end)::int as fixed
    from (
      select a.check_id, 'new' as kind from a left join b on a.check_id = b.check_id and a.u = b.u where b.check_id is null
      union all
      select b.check_id, 'fixed' from b left join a on a.check_id = b.check_id and a.u = b.u where a.check_id is null
    ) x group by check_id`;
  return rows
    .map((r) => ({ check_id: r.check_id as string, new: num(r.new), fixed: num(r.fixed), check: CHECK_MAP.get(r.check_id) }))
    .filter((r) => r.check && r.check.severity !== "notice")
    .sort((a, b) => b.new + b.fixed - (a.new + a.fixed));
}

export async function checkPages(runId: number, checkId: string, limit = 500) {
  return sql`
    select i.page_url, i.details, p.page_type, p.status, p.title, p.value_weight
    from issues i left join pages p on p.run_id = i.run_id and p.url = i.page_url
    where i.run_id = ${runId} and i.check_id = ${checkId}
    order by p.value_weight desc nulls last, i.page_url
    limit ${limit}`;
}

export async function pageIssueSet(runId: number, checkId: string): Promise<Set<string>> {
  const rows = await sql`select coalesce(page_url,'') as u from issues where run_id = ${runId} and check_id = ${checkId}`;
  return new Set(rows.map((r) => r.u));
}
