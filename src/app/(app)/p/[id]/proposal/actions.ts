"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { me } from "@/lib/users";
import { SECTIONS, type PriceRow, type ProposalEdits } from "@/lib/proposal/types";

export async function createProposal(fd: FormData) {
  const pid = Number(fd.get("pid"));
  if (await hasActiveJob("proposal.build", pid)) redirect(`/p/${pid}/proposal`);
  const user = await me();
  const note = String(fd.get("note") ?? "").trim().slice(0, 1000);
  const [d] = await sql`insert into proposals (project_id, title, note, created_by) values (${pid}, 'Proposal', ${note || null}, ${user?.name ?? null}) returning id`;
  await enqueue("proposal.build", pid, { propId: d.id });
  revalidatePath(`/p/${pid}/proposal`);
  redirect(`/p/${pid}/proposal/${d.id}`);
}

export async function saveProposal(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const id = Number(fd.get("propId"));
  const text = (k: string, max: number) => String(fd.get(k) ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
  const col = (k: string) => fd.getAll(k).map((v) => String(v).trim().slice(0, 300));
  const [items, descs, times, costs] = [col("p_item"), col("p_desc"), col("p_time"), col("p_cost")];
  const pricing: PriceRow[] = items.map((item, i) => ({ item, desc: descs[i] ?? "", time: times[i] ?? "", cost: costs[i] ?? "" })).filter((r) => r.item);
  const shown = new Set(fd.getAll("show").map(String));
  const listed = new Set(fd.getAll("listed").map(String));
  const edits: ProposalEdits = {
    title: text("title", 120) || undefined,
    summary: text("summary", 4000) || undefined,
    closing: text("closing", 2000) || undefined,
    pricing,
    hidden: SECTIONS.map((s) => s.id).filter((s) => listed.has(s) && !shown.has(s)),
  };
  await sql`update proposals set edits = ${sql.json(edits as any)}, status = 'queued', error = null, updated_at = now() where id = ${id} and project_id = ${pid}`;
  await sql`delete from proposal_files where proposal_id = ${id}`;
  await enqueue("proposal.build", pid, { propId: id, renderOnly: true });
  revalidatePath(`/p/${pid}/proposal/${id}`);
  redirect(`/p/${pid}/proposal/${id}`);
}

export async function deleteProposal(fd: FormData) {
  const pid = Number(fd.get("pid"));
  await sql`delete from proposals where id = ${Number(fd.get("propId"))} and project_id = ${pid}`;
  revalidatePath(`/p/${pid}/proposal`);
  redirect(`/p/${pid}/proposal`);
}
