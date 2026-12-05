"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { assignPhases } from "@/lib/roadmap";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { EFFORT_VALUE, type Effort } from "@/lib/checks/types";

export async function approveTasks(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const by = String(fd.get("approved_by") || "").trim() || "Lead";
  const ids = fd.getAll("task").map(Number).filter(Boolean);
  if (ids.length) {
    await sql`update tasks set status = 'approved', approved_by = ${by}, approved_at = now(), updated_at = now() where project_id = ${projectId} and id = any(${ids}) and status = 'proposed'`;
  } else if (fd.get("all")) {
    await sql`update tasks set status = 'approved', approved_by = ${by}, approved_at = now(), updated_at = now() where project_id = ${projectId} and status = 'proposed'`;
  }
  revalidatePath(`/p/${projectId}/roadmap`);
}

export async function setTaskStatus(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const id = Number(fd.get("taskId"));
  const status = String(fd.get("status"));
  const [t] = await sql`select status from tasks where id = ${id} and project_id = ${projectId}`;
  if (!t) return;
  // Cổng duyệt: việc chưa được lead duyệt thì không được chuyển sang thực thi
  if ((status === "in_progress" || status === "done") && t.status === "proposed") {
    throw new Error("Việc chưa được lead duyệt. Duyệt trước rồi mới chuyển sang thực thi.");
  }
  await sql`update tasks set status = ${status}, done_at = ${status === "done" ? new Date() : null}, updated_at = now() where id = ${id}`;
  if (fd.get("assignee") !== null) await sql`update tasks set assignee = ${String(fd.get("assignee") || "") || null} where id = ${id}`;
  revalidatePath(`/p/${projectId}/roadmap`);
}

export async function addTask(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const effort = (String(fd.get("effort") || "M") as Effort);
  const impact = Number(fd.get("impact") || 10);
  await sql`
    insert into tasks (project_id, source, title, description, pillar, impact, effort, priority)
    values (${projectId}, 'manual', ${String(fd.get("title"))}, ${String(fd.get("description") || "") || null}, ${String(fd.get("pillar") || "technical")},
      ${impact}, ${effort}, ${Math.round((impact / EFFORT_VALUE[effort]) * 10) / 10})`;
  await assignPhases(projectId);
  revalidatePath(`/p/${projectId}/roadmap`);
}

export async function rebuildPhases(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  await assignPhases(projectId, Number(fd.get("capacity") || 12));
  revalidatePath(`/p/${projectId}/roadmap`);
}

export async function writeSteps(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  if (!(await hasActiveJob("recommend.steps", projectId))) await enqueue("recommend.steps", projectId);
  revalidatePath(`/p/${projectId}/roadmap`);
}
