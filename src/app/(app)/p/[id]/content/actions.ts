"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { rescoreArticle } from "@/lib/content/score";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const urlsOf = (t: string) => t.split(/\s+/).map((x) => x.trim()).filter((x) => /^https?:\/\//i.test(x)).slice(0, 8);

export async function createBrief(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const picked = s(fd, "picked"); // "k:<keyword>" hoặc "c:<clusterId>|<keyword>"
  let keyword = s(fd, "keyword");
  let clusterId: number | null = null;
  if (!keyword && picked.startsWith("c:")) {
    const [cid, kw] = picked.slice(2).split("|");
    clusterId = Number(cid);
    keyword = kw;
  } else if (!keyword && picked.startsWith("k:")) keyword = picked.slice(2);
  if (!keyword) redirect(`/p/${projectId}/content?err=keyword`);
  const [b] = await sql`insert into briefs (project_id, cluster_id, keyword, status) values (${projectId}, ${clusterId}, ${keyword}, 'generating') returning id`;
  await enqueue("content.brief", projectId, { briefId: b.id, keyword, clusterId, urls: urlsOf(s(fd, "urls")) });
  revalidatePath(`/p/${projectId}/content`);
  redirect(`/p/${projectId}/content/briefs/${b.id}`);
}

export async function regenerateBrief(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const briefId = Number(fd.get("briefId"));
  const [b] = await sql`select keyword, cluster_id from briefs where id = ${briefId}`;
  await sql`update briefs set status = 'generating', approved_by = null where id = ${briefId}`;
  await enqueue("content.brief", projectId, { briefId, keyword: b.keyword, clusterId: b.cluster_id, urls: urlsOf(s(fd, "urls")) });
  revalidatePath(`/p/${projectId}/content/briefs/${briefId}`);
}

export async function approveBrief(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const briefId = Number(fd.get("briefId"));
  const name = s(fd, "approved_by");
  if (!name) redirect(`/p/${projectId}/content/briefs/${briefId}?err=name`);
  await sql`update briefs set status = 'approved', approved_by = ${name} where id = ${briefId} and status = 'draft'`;
  revalidatePath(`/p/${projectId}/content`);
  redirect(`/p/${projectId}/content/briefs/${briefId}`);
}

export async function deleteBrief(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  await sql`delete from briefs where id = ${Number(fd.get("briefId"))}`;
  revalidatePath(`/p/${projectId}/content`);
  redirect(`/p/${projectId}/content`);
}

function sourceFields(fd: FormData) {
  const type = s(fd, "source_type") || "paste";
  return type === "paste" ? { type, url: null as string | null, html: String(fd.get("html") ?? "") } : { type, url: s(fd, "source_url"), html: null as string | null };
}

export async function createArticle(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const briefId = fd.get("briefId") ? Number(fd.get("briefId")) : null;
  const src = sourceFields(fd);
  const [a] = await sql`
    insert into articles (project_id, brief_id, keyword, title, meta_description, source_type, source_url, html, writer, status)
    values (${projectId}, ${briefId}, ${s(fd, "keyword")}, ${s(fd, "title") || null}, ${s(fd, "meta_description") || null},
      ${src.type}, ${src.url}, ${src.html}, ${s(fd, "writer") || null}, 'draft')
    returning id`;
  await rescoreArticle(a.id);
  revalidatePath(`/p/${projectId}/content`);
  redirect(`/p/${projectId}/content/articles/${a.id}`);
}

export async function updateArticle(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const id = Number(fd.get("articleId"));
  const src = sourceFields(fd);
  await sql`
    update articles set title = ${s(fd, "title") || null}, meta_description = ${s(fd, "meta_description") || null},
      keyword = ${s(fd, "keyword")}, writer = ${s(fd, "writer") || null},
      source_type = ${src.type}, source_url = ${src.url}, html = coalesce(${src.html}, html), updated_at = now()
    where id = ${id}`;
  await rescoreArticle(id);
  revalidatePath(`/p/${projectId}/content/articles/${id}`);
  redirect(`/p/${projectId}/content/articles/${id}?saved=1`);
}

export async function rescore(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const id = Number(fd.get("articleId"));
  await rescoreArticle(id);
  revalidatePath(`/p/${projectId}/content/articles/${id}`);
}

/** Chuyển trạng thái bài. Bắt buộc lead duyệt rồi chuyên gia duyệt trước khi "approved". */
export async function moveArticle(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const id = Number(fd.get("articleId"));
  const to = s(fd, "to");
  const name = s(fd, "name");
  const [a] = await sql`select status, expert_name from articles where id = ${id}`;
  const back = `/p/${projectId}/content/articles/${id}`;
  const allowed: Record<string, string[]> = {
    draft: ["review"],
    review: ["expert_review", "draft"],
    expert_review: ["approved", "draft"],
    approved: ["published", "draft"],
    published: ["needs_optimization"],
    needs_optimization: ["review"],
  };
  if (!allowed[a.status]?.includes(to)) redirect(`${back}?err=transition`);
  if ((to === "expert_review" || to === "approved") && !name) redirect(`${back}?err=name`);
  if (to === "expert_review") await sql`update articles set status = ${to}, lead_name = ${name}, lead_approved_at = now(), updated_at = now() where id = ${id}`;
  else if (to === "approved") await sql`update articles set status = ${to}, expert_name = ${name}, expert_approved_at = now(), updated_at = now() where id = ${id} and status = 'expert_review'`;
  else if (to === "draft") await sql`update articles set status = 'draft', notes = ${name || null}, updated_at = now() where id = ${id}`;
  else await sql`update articles set status = ${to}, updated_at = now() where id = ${id}`;
  revalidatePath(`/p/${projectId}/content`);
  redirect(back);
}

/** Đăng bài: lưu URL, đưa từ khóa vào Rank Tracker. */
export async function publishArticle(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const id = Number(fd.get("articleId"));
  const url = s(fd, "published_url");
  const back = `/p/${projectId}/content/articles/${id}`;
  if (!/^https?:\/\//i.test(url)) redirect(`${back}?err=url`);
  const [a] = await sql`select status, keyword from articles where id = ${id}`;
  if (a.status !== "approved") redirect(`${back}?err=transition`);
  const date = s(fd, "published_at") || new Date().toISOString().slice(0, 10);
  await sql`update articles set status = 'published', published_url = ${url}, published_at = ${date}, updated_at = now() where id = ${id}`;
  await sql`
    insert into keywords (project_id, keyword, source, status, target_url)
    values (${projectId}, ${a.keyword}, 'manual', 'approved', ${url})
    on conflict (project_id, keyword) do update set status = 'approved', target_url = coalesce(keywords.target_url, excluded.target_url)`;
  revalidatePath(`/p/${projectId}/content`);
  redirect(back);
}

export async function markNeedsOptimization(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  await sql`update articles set status = 'needs_optimization', updated_at = now() where id = ${Number(fd.get("articleId"))} and status = 'published'`;
  revalidatePath(`/p/${projectId}/content`);
}

export async function deleteArticle(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  await sql`delete from articles where id = ${Number(fd.get("articleId"))}`;
  revalidatePath(`/p/${projectId}/content`);
  redirect(`/p/${projectId}/content`);
}
