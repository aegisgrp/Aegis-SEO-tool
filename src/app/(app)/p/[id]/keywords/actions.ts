"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob, type JobType } from "@/lib/jobs";
import { upsertKeywords, parseKeywordCsv } from "@/lib/keywords/store";
import { detectLandings, syncClusterTasks } from "@/lib/keywords/cluster";
import { loadServices, parseServicesText, type Services } from "@/lib/keywords/qualify";

const path = (id: number) => `/p/${id}/keywords`;

export async function addKeywords(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  const list = String(fd.get("keywords") ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const approve = fd.get("approve") === "on";
  await upsertKeywords(pid, list.map((k) => ({ keyword: k, source: "manual", status: approve ? "approved" : "candidate" })));
  revalidatePath(path(pid));
}

export async function importCsv(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  let text = String(fd.get("csv") ?? "");
  const file = fd.get("file");
  if (file && typeof file === "object" && "text" in file && (file as File).size > 0) text += "\n" + (await (file as File).text());
  const rows = parseKeywordCsv(text);
  const approve = fd.get("approve") === "on";
  await upsertKeywords(pid, rows.map((r) => ({ ...r, status: approve ? "approved" : "candidate" })));
  revalidatePath(path(pid));
}

export async function bulkKeywords(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  // Nút trên từng dòng gửi "one" = "thao_tác:id"; nút cho nhiều dòng gửi "op" kèm các ô đã chọn
  const one = String(fd.get("one") ?? "").match(/^(approve|reject|candidate):(\d+)$/);
  const ids = one ? [Number(one[2])] : fd.getAll("ids").map(Number).filter(Number.isInteger);
  const op = one ? one[1] : String(fd.get("op"));
  if (ids.length) {
    if (op === "approve") await sql`update keywords set status = 'approved' where project_id = ${pid} and id = any(${ids}::int[])`;
    if (op === "reject") await sql`update keywords set status = 'rejected', is_priority = false where project_id = ${pid} and id = any(${ids}::int[])`;
    if (op === "candidate") await sql`update keywords set status = 'candidate' where project_id = ${pid} and id = any(${ids}::int[])`;
    if (op === "priority") await sql`update keywords set is_priority = true where project_id = ${pid} and id = any(${ids}::int[])`;
    if (op === "unpriority") await sql`update keywords set is_priority = false where project_id = ${pid} and id = any(${ids}::int[])`;
    if (op === "delete") await sql`delete from keywords where project_id = ${pid} and id = any(${ids}::int[])`;
    if (op === "approve" || op === "reject" || op === "candidate" || op === "delete") await syncClusterTasks(pid);
  }
  revalidatePath(path(pid));
}

/** Duyệt cả bộ từ khóa của một cụm. */
export async function approveCluster(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  const cid = Number(fd.get("clusterId"));
  await sql`update keywords set status = 'approved' where project_id = ${pid} and cluster_id = ${cid} and status = 'candidate'`;
  await syncClusterTasks(pid);
  revalidatePath(path(pid));
}

export async function startJob(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  const type = String(fd.get("type")) as JobType;
  const allowed: JobType[] = ["keywords.expand", "keywords.metrics", "keywords.cluster", "keywords.gsc_import", "keywords.qualify"];
  if (!allowed.includes(type)) return;
  if (!(await hasActiveJob(type, pid))) {
    const payload: Record<string, unknown> = {};
    const seeds = String(fd.get("seeds") ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (seeds.length) payload.seeds = seeds;
    if (fd.get("all")) payload.all = true;
    await enqueue(type, pid, payload);
  }
  revalidatePath(path(pid));
}

export async function updateCluster(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  const cid = Number(fd.get("clusterId"));
  const landing = String(fd.get("landing_url") ?? "").trim();
  const name = String(fd.get("name") ?? "").trim();
  await sql`
    update clusters set page_type = ${String(fd.get("page_type") || "") || null},
      name = coalesce(nullif(${name}, ''), name),
      landing_url = ${landing || null}, landing_manual = ${Boolean(landing)},
      landing_exists = case when ${landing} = '' then false else landing_exists end
    where id = ${cid} and project_id = ${pid}`;
  await detectLandings(pid);
  await syncClusterTasks(pid);
  revalidatePath(path(pid));
}

export async function detectLandingAction(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  await detectLandings(pid);
  await syncClusterTasks(pid);
  revalidatePath(path(pid));
}

/** Sửa tay danh sách dịch vụ của khách. Giữ từ khóa gốc AI đã lập cho dịch vụ trùng tên. */
export async function saveServices(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  const items = parseServicesText(String(fd.get("services") ?? ""));
  const old = await loadServices(pid);
  const seedsOf = new Map((old?.items ?? []).map((s) => [s.name, s.seeds]));
  const services: Services | null = items.length
    ? {
        business: old?.business ?? "",
        items: items.map((s) => ({ ...s, url: s.url ?? old?.items.find((o) => o.name === s.name)?.url ?? null, seeds: seedsOf.get(s.name) ?? [s.name.toLowerCase()] })),
        source: "manual",
        at: new Date().toISOString(),
      }
    : null;
  await sql`update projects set services = ${services ? sql.json(services as any) : null} where id = ${pid}`;
  if (services && fd.get("requalify") && !(await hasActiveJob("keywords.qualify", pid))) await enqueue("keywords.qualify", pid, { all: true });
  revalidatePath(path(pid));
}
