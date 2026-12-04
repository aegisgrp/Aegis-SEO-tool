"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { verifyPlacedLink } from "@/lib/content/authority";

const path = (id: number) => `/p/${id}/authority`;

export async function refreshBacklinksAction(fd: FormData) {
  const id = Number(fd.get("projectId"));
  if (!(await hasActiveJob("authority.backlinks", id))) await enqueue("authority.backlinks", id);
  revalidatePath(path(id));
}

export async function addPlacedLinks(fd: FormData) {
  const id = Number(fd.get("projectId"));
  const [p] = await sql`select domain from projects where id = ${id}`;
  const rows: { source: string; target: string; anchor: string | null }[] = [];
  const single = String(fd.get("source_url") ?? "").trim();
  if (single) rows.push({ source: single, target: String(fd.get("target_url") ?? "").trim() || p.domain, anchor: String(fd.get("anchor") ?? "").trim() || null });
  for (const line of String(fd.get("bulk") ?? "").split("\n")) {
    const parts = line.split(/[,\t]/).map((x) => x.trim());
    if (/^https?:\/\//i.test(parts[0] ?? "")) rows.push({ source: parts[0], target: parts[1] && /^https?:\/\//i.test(parts[1]) ? parts[1] : p.domain, anchor: parts[2] || null });
  }
  for (const r of rows) {
    if (!/^https?:\/\//i.test(r.source)) continue;
    await sql`insert into placed_links (project_id, source_url, target_url, anchor) values (${id}, ${r.source}, ${r.target}, ${r.anchor})`;
  }
  if (rows.length) await enqueue("authority.verify_links", id);
  revalidatePath(path(id));
}

export async function verifyOne(fd: FormData) {
  const id = Number(fd.get("projectId"));
  await verifyPlacedLink(Number(fd.get("linkId")));
  revalidatePath(path(id));
}

export async function verifyAll(fd: FormData) {
  const id = Number(fd.get("projectId"));
  if (!(await hasActiveJob("authority.verify_links", id))) await enqueue("authority.verify_links", id);
  revalidatePath(path(id));
}

export async function deletePlacedLink(fd: FormData) {
  const id = Number(fd.get("projectId"));
  await sql`delete from placed_links where id = ${Number(fd.get("linkId"))} and project_id = ${id}`;
  revalidatePath(path(id));
}
