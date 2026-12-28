"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { me } from "@/lib/users";
import { lockBlockers, readSettings } from "@/lib/approval/logic";
import { decide, isDecision, loadItems } from "@/lib/approval/store";

const str = (fd: FormData, k: string, max = 2000) => String(fd.get(k) ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
const ids = (fd: FormData) => ({ pid: Number(fd.get("pid")), rid: Number(fd.get("rid")) });
const url = (pid: number, rid?: number, q = "") => `/p/${pid}/approval${rid ? `/${rid}` : ""}${q}`;
const who = async () => (await me())?.name ?? "Aegis";

async function round(pid: number, rid: number) {
  const [r] = await sql`select * from approval_rounds where id = ${rid} and project_id = ${pid}`;
  if (!r) redirect(url(pid));
  return r;
}
function done(pid: number, rid: number, q = "") {
  revalidatePath(url(pid, rid));
  redirect(url(pid, rid, q));
}
const editable = (r: { status?: unknown }) => r.status === "draft" || r.status === "sent";

function settingsFrom(fd: FormData) {
  return readSettings({ postsPerWeek: fd.get("postsPerWeek"), weeks: fd.get("weeks"), startDate: fd.get("startDate"), platform: fd.get("platform") });
}

export async function createRound(fd: FormData) {
  const pid = Number(fd.get("pid"));
  if (await hasActiveJob("approval.build", pid)) redirect(url(pid, undefined, "?err=busy"));
  const title = str(fd, "title", 160) || "Đề xuất SEO";
  const [r] = await sql`insert into approval_rounds (project_id, title, note, settings, created_by)
    values (${pid}, ${title}, ${str(fd, "note", 1000) || null}, ${sql.json(settingsFrom(fd) as any)}, ${await who()}) returning id`;
  await enqueue("approval.build", pid, { roundId: r.id });
  revalidatePath(url(pid));
  redirect(url(pid, r.id));
}

/** Soạn lại từ đầu (đợt lỗi, hoặc nháp chưa gửi khách). Mọi mục cũ và chỉnh sửa bị thay. */
export async function rebuildRound(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (r.status !== "failed" && r.status !== "draft") done(pid, rid);
  if (await hasActiveJob("approval.build", pid)) done(pid, rid, "?err=busy");
  await sql`update approval_rounds set status = 'queued', error = null, warnings = '[]', updated_at = now() where id = ${rid}`;
  await enqueue("approval.build", pid, { roundId: rid });
  done(pid, rid);
}

export async function deleteRound(fd: FormData) {
  const { pid, rid } = ids(fd);
  await sql`delete from approval_rounds where id = ${rid} and project_id = ${pid}`;
  revalidatePath(url(pid));
  redirect(url(pid));
}

export async function saveRoundSettings(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  await sql`update approval_rounds set title = ${str(fd, "title", 160) || r.title}, settings = ${sql.json(settingsFrom(fd) as any)}, updated_at = now() where id = ${rid}`;
  if (r.status === "locked") await reexportQueue(pid, rid);
  done(pid, rid, "?saved=1");
}

/** Sửa nội dung một mục (tên, nội dung, các trường của chủ đề). */
export async function updateItem(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (!editable(r)) done(pid, rid, "?err=locked");
  const itemId = Number(fd.get("itemId"));
  const [it] = await sql`select * from approval_items where id = ${itemId} and round_id = ${rid}`;
  if (!it) done(pid, rid);
  const body = { ...(it.body ?? {}) };
  if (it.kind === "topic") {
    body.pillar = str(fd, "pillar", 120);
    body.mainKeyword = str(fd, "mainKeyword", 160) || body.mainKeyword;
    body.subKeywords = str(fd, "subKeywords", 600).split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
    body.seoTitle = str(fd, "seoTitle", 200);
    body.meta = str(fd, "meta", 400);
    body.format = str(fd, "format", 60);
    body.angle = str(fd, "angle", 600) || undefined;
  } else if (fd.has("text")) body.text = str(fd, "text", 4000) || undefined;
  if (it.kind === "tags") {
    const titles = fd.getAll("rowTitle").map(String);
    const metas = fd.getAll("rowMeta").map(String);
    body.rows = (body.rows ?? []).map((row: any, i: number) => ({ ...row, title: (titles[i] ?? row.title).trim().slice(0, 200), meta: (metas[i] ?? row.meta).trim().slice(0, 400) }));
  }
  const title = str(fd, "title", 240) || it.title;
  await sql`update approval_items set title = ${title}, body = ${sql.json(body)}, ref = ${it.kind === "topic" ? body.mainKeyword : it.ref} where id = ${itemId}`;
  done(pid, rid, `?saved=1#item-${itemId}`);
}

export async function addItem(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (!editable(r)) done(pid, rid, "?err=locked");
  const section = fd.get("section") === "content" ? "content" : "web";
  const title = str(fd, "title", 240);
  if (!title) done(pid, rid, "?err=title");
  const [{ n }] = await sql`select coalesce(max(ord), 0) + 1 as n from approval_items where round_id = ${rid}`;
  const main = str(fd, "mainKeyword", 160) || title.toLowerCase();
  const body =
    section === "content"
      ? { pillar: str(fd, "pillar", 120), mainKeyword: main, subKeywords: str(fd, "subKeywords", 600).split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 8), volume: null, seoTitle: str(fd, "seoTitle", 200) || title, meta: str(fd, "meta", 400), format: str(fd, "format", 60) || "Hướng dẫn" }
      : { text: str(fd, "text", 4000) || undefined, owner: "Đội làm web" };
  const [it] = await sql`insert into approval_items (round_id, section, kind, ord, ref, title, body)
    values (${rid}, ${section}, ${section === "content" ? "topic" : "custom"}, ${n}, ${section === "content" ? main : null}, ${title}, ${sql.json(body as any)}) returning id`;
  done(pid, rid, `?saved=1#item-${it.id}`);
}

export async function removeItem(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (!editable(r)) done(pid, rid, "?err=locked");
  await sql`delete from approval_items where id = ${Number(fd.get("itemId"))} and round_id = ${rid}`;
  done(pid, rid);
}

/** Tạo link duyệt và chuyển đợt sang "đã gửi khách". */
export async function sendRound(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (r.status !== "draft" && r.status !== "sent") done(pid, rid);
  const token = r.share_token ?? randomBytes(18).toString("base64url");
  await sql`update approval_rounds set share_token = ${token}, status = 'sent', sent_at = coalesce(sent_at, now()), updated_at = now() where id = ${rid}`;
  done(pid, rid, "#send");
}

export async function revokeLink(fd: FormData) {
  const { pid, rid } = ids(fd);
  await sql`update approval_rounds set share_token = null, status = case when status = 'sent' then 'draft' else status end, updated_at = now() where id = ${rid} and project_id = ${pid}`;
  done(pid, rid, "#send");
}

/** Nhân viên ghi quyết định thay khách (khách góp ý qua Zalo, email...). */
export async function staffDecide(fd: FormData) {
  const { pid, rid } = ids(fd);
  await round(pid, rid);
  const raw = fd.get("decision");
  const decision = raw === "" ? null : isDecision(raw) ? raw : null;
  const itemId = Number(fd.get("itemId"));
  const comment = fd.has("comment") ? str(fd, "comment") : (await sql`select comment from approval_items where id = ${itemId}`)[0]?.comment ?? null;
  const ok = await decide(rid, itemId, decision, comment, await who());
  done(pid, rid, ok ? `#item-${itemId}` : "?err=locked");
}

/** Mục khách đánh "Cần sửa": Aegis đã sửa theo góp ý, đưa vào file mà khách không phải duyệt lại. */
export async function markRevised(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (!editable(r)) done(pid, rid, "?err=locked");
  const itemId = Number(fd.get("itemId"));
  await sql`update approval_items set decision = 'approve', revised_by = ${await who()}, revised_at = now() where id = ${itemId} and round_id = ${rid} and decision = 'revise'`;
  done(pid, rid, `#item-${itemId}`);
}

async function reexportQueue(pid: number, rid: number) {
  await sql`update approval_rounds set export_status = 'queued', export_error = null, updated_at = now() where id = ${rid}`;
  await enqueue("approval.export", pid, { roundId: rid });
}

/** Chốt: khóa quyết định, xuất file Excel cho content và Word cho dev. */
export async function lockRound(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (!editable(r)) done(pid, rid);
  if (lockBlockers(await loadItems(rid)).length) done(pid, rid, "?err=blockers#lock");
  await sql`update approval_rounds set status = 'locked', locked_at = now(), locked_by = ${await who()}, updated_at = now() where id = ${rid}`;
  await reexportQueue(pid, rid);
  done(pid, rid, "#lock");
}

export async function unlockRound(fd: FormData) {
  const { pid, rid } = ids(fd);
  await sql`update approval_rounds set status = case when share_token is null then 'draft' else 'sent' end, locked_at = null, locked_by = null, export_status = null, updated_at = now()
    where id = ${rid} and project_id = ${pid} and status = 'locked'`;
  await sql`delete from approval_files where round_id = ${rid}`;
  done(pid, rid, "#lock");
}

export async function reexport(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (r.status === "locked") await reexportQueue(pid, rid);
  done(pid, rid, "#lock");
}

export async function verifyRound(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (r.status === "locked" && !(await hasActiveJob("approval.verify", pid))) await enqueue("approval.verify", pid, { roundId: rid });
  done(pid, rid, "#verify");
}

export async function auditAgain(fd: FormData) {
  const { pid, rid } = ids(fd);
  if (!(await hasActiveJob("audit.run", pid))) {
    const [run] = await sql`insert into crawl_runs (project_id, status) values (${pid}, 'queued') returning id`;
    await enqueue("audit.run", pid, { runId: run.id });
  }
  done(pid, rid, "#verify");
}

/** AI viết lại chủ đề theo góp ý của khách (chạy nền). */
export async function aiReviseItem(fd: FormData) {
  const { pid, rid } = ids(fd);
  const r = await round(pid, rid);
  if (!editable(r)) done(pid, rid, "?err=locked");
  const itemId = Number(fd.get("itemId"));
  await enqueue("approval.revise", pid, { roundId: rid, itemId });
  done(pid, rid, `#item-${itemId}`);
}
