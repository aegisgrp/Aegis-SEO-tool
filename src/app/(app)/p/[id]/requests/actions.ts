"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { me } from "@/lib/users";
import { REQUEST_MAP } from "@/lib/client-requests";

const STATUSES = ["todo", "sent", "received", "skipped"];

export async function setRequestStatus(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const kinds = fd.getAll("kind").map(String).filter((k) => REQUEST_MAP.has(k));
  const status = String(fd.get("status"));
  if (!STATUSES.includes(status) || !kinds.length) return;
  const user = await me();
  for (const kind of kinds) {
    await sql`insert into client_requests (project_id, kind, status, updated_by) values (${pid}, ${kind}, ${status}, ${user?.name ?? null})
      on conflict (project_id, kind) do update set status = excluded.status, updated_by = excluded.updated_by, updated_at = now()`;
  }
  revalidatePath(`/p/${pid}`, "layout");
}
