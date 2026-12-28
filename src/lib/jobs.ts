import { sql } from "./db";
import { currentActor } from "./ai/actor";

export type JobType =
  | "audit.run"
  | "keywords.expand"
  | "keywords.metrics"
  | "keywords.cluster"
  | "keywords.qualify"
  | "keywords.gsc_import"
  | "rank.check"
  | "google.sync"
  | "trends.scan"
  | "content.brief"
  | "content.score"
  | "content.fixdoc"
  | "recommend.steps"
  | "proposal.build"
  | "approval.build"
  | "approval.export"
  | "approval.verify"
  | "approval.revise"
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
  // Ghi lại ai bấm chạy (trống = lịch tự động). Job do job khác tạo ra thì giữ người yêu cầu ban đầu.
  const { email } = await currentActor();
  const [row] = await sql`
    insert into jobs (type, project_id, payload, run_after, requested_by)
    values (${type}, ${projectId}, ${sql.json(payload as any)}, ${runAfter ?? new Date()}, ${email})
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
