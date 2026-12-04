"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export async function generateReport(fd: FormData) {
  const id = Number(fd.get("projectId"));
  const period = s(fd, "period");
  if (!/^\d{4}-\d{2}$/.test(period)) redirect(`/p/${id}/reports?err=period`);
  if (!(await hasActiveJob("report.generate", id))) await enqueue("report.generate", id, { period });
  revalidatePath(`/p/${id}/reports`);
  redirect(`/p/${id}/reports?queued=${period}`);
}

export async function saveReportText(fd: FormData) {
  const id = Number(fd.get("projectId"));
  const rid = Number(fd.get("reportId"));
  await sql`update reports set summary = ${s(fd, "summary")}, next_steps = ${s(fd, "next_steps")}, status = 'draft', approved_by = null where id = ${rid} and project_id = ${id}`;
  revalidatePath(`/p/${id}/reports/${rid}`);
  redirect(`/p/${id}/reports/${rid}?saved=1`);
}

export async function approveReport(fd: FormData) {
  const id = Number(fd.get("projectId"));
  const rid = Number(fd.get("reportId"));
  const name = s(fd, "approved_by");
  if (!name) redirect(`/p/${id}/reports/${rid}?err=name`);
  await sql`update reports set status = 'approved', approved_by = ${name} where id = ${rid} and project_id = ${id}`;
  revalidatePath(`/p/${id}/reports`);
  redirect(`/p/${id}/reports/${rid}`);
}

export async function createShareLink(fd: FormData) {
  const id = Number(fd.get("projectId"));
  const rid = Number(fd.get("reportId"));
  const [r] = await sql`select status from reports where id = ${rid} and project_id = ${id}`;
  if (r?.status !== "approved") redirect(`/p/${id}/reports/${rid}?err=approve`);
  const token = randomBytes(18).toString("base64url");
  const days = Math.min(365, Math.max(1, Number(fd.get("days") || 90)));
  await sql`update reports set share_token = ${token}, share_expires = now() + make_interval(days => ${days}) where id = ${rid}`;
  revalidatePath(`/p/${id}/reports/${rid}`);
  redirect(`/p/${id}/reports/${rid}`);
}

export async function revokeShareLink(fd: FormData) {
  const id = Number(fd.get("projectId"));
  const rid = Number(fd.get("reportId"));
  await sql`update reports set share_token = null, share_expires = null where id = ${rid} and project_id = ${id}`;
  revalidatePath(`/p/${id}/reports/${rid}`);
}

export async function deleteReport(fd: FormData) {
  const id = Number(fd.get("projectId"));
  await sql`delete from reports where id = ${Number(fd.get("reportId"))} and project_id = ${id}`;
  revalidatePath(`/p/${id}/reports`);
  redirect(`/p/${id}/reports`);
}
