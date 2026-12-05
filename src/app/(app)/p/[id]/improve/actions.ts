"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { me } from "@/lib/users";

export async function createFixDoc(fd: FormData) {
  const pid = Number(fd.get("pid"));
  if (await hasActiveJob("content.fixdoc", pid)) redirect(`/p/${pid}/improve`);
  const user = await me();
  const note = String(fd.get("note") ?? "").trim().slice(0, 1000);
  const [d] = await sql`insert into fix_docs (project_id, note, created_by) values (${pid}, ${note || null}, ${user?.name ?? null}) returning id`;
  await enqueue("content.fixdoc", pid, { docId: d.id });
  revalidatePath(`/p/${pid}/improve`);
  redirect(`/p/${pid}/improve/${d.id}`);
}

export async function saveFixDoc(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const id = Number(fd.get("docId"));
  const content = String(fd.get("content") ?? "").replace(/\r\n/g, "\n");
  await sql`update fix_docs set content = ${content}, updated_at = now() where id = ${id} and project_id = ${pid}`;
  revalidatePath(`/p/${pid}/improve/${id}`);
  redirect(`/p/${pid}/improve/${id}?saved=1`);
}

export async function deleteFixDoc(fd: FormData) {
  const pid = Number(fd.get("pid"));
  await sql`delete from fix_docs where id = ${Number(fd.get("docId"))} and project_id = ${pid}`;
  revalidatePath(`/p/${pid}/improve`);
  redirect(`/p/${pid}/improve`);
}
