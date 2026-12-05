import { sql } from "./db";

export type JobType =
  | "audit.run"
  | "keywords.expand"
  | "keywords.metrics"
  | "keywords.cluster"
  | "keywords.gsc_import"
  | "rank.check"
  | "google.sync"
  | "trends.scan"
  | "content.brief"
  | "content.score"
  | "content.fixdoc"
  | "recommend.steps"
  | "proposal.build"
  | "brand.discover"
  | "brand.scan"
  | "opportunities.detect"
  | "authority.backlinks"
  | "authority.verify_links"
  | "report.generate"
  | "roadmap.rebuild";

export async function enqueue(
  type: JobType,
  projectId: number | null,
  payload: Record<string, unknown> = {},
  runAfter?: Date,
): Promise<number> {
  const [row] = await sql`
    insert into jobs (type, project_id, payload, run_after)
    values (${type}, ${projectId}, ${sql.json(payload as any)}, ${runAfter ?? new Date()})
    returning id`;
  return row.id;
}

export async function hasActiveJob(type: JobType, projectId: number): Promise<boolean> {
  const rows = await sql`
    select 1 from jobs where type = ${type} and project_id = ${projectId}
      and status in ('queued','running') limit 1`;
  return rows.length > 0;
}

export async function recentJobs(projectId: number, limit = 15) {
  return sql`
    select id, type, status, progress, error, created_at, started_at, finished_at
    from jobs where project_id = ${projectId} order by id desc limit ${limit}`;
}
