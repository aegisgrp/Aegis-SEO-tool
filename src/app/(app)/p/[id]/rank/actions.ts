"use server";
import { revalidatePath } from "next/cache";
import { enqueue, hasActiveJob } from "@/lib/jobs";

export async function checkNow(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  const scope = fd.get("scope") === "priority" ? "priority" : "all";
  if (!(await hasActiveJob("rank.check", pid))) await enqueue("rank.check", pid, { scope });
  revalidatePath(`/p/${pid}/rank`);
}

export async function syncGoogle(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  if (!(await hasActiveJob("google.sync", pid))) await enqueue("google.sync", pid);
  revalidatePath(`/p/${pid}/rank`);
}
