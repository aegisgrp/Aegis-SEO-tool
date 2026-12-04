"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { upsertKeywords } from "@/lib/keywords/store";

const path = (id: number) => `/p/${id}/trends`;

export async function scanNow(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  if (!(await hasActiveJob("trends.scan", pid))) await enqueue("trends.scan", pid);
  revalidatePath(path(pid));
}

async function keep(pid: number, ids: number[]) {
  const items = await sql`select query from trend_items where project_id = ${pid} and id = any(${ids}::int[])`;
  await upsertKeywords(pid, items.map((i) => ({ keyword: i.query, source: "trend" })));
  await sql`update trend_items set status = 'kept' where project_id = ${pid} and id = any(${ids}::int[])`;
  return items.map((i) => i.query as string);
}

export async function trendAction(fd: FormData) {
  const pid = Number(fd.get("projectId"));
  const ids = fd.getAll("ids").map(Number).filter(Number.isInteger);
  const op = String(fd.get("op"));
  if (ids.length) {
    if (op === "keep") await keep(pid, ids);
    if (op === "drop") await sql`update trend_items set status = 'dropped' where project_id = ${pid} and id = any(${ids}::int[])`;
    if (op === "reset") await sql`update trend_items set status = 'new' where project_id = ${pid} and id = any(${ids}::int[])`;
    if (op === "brief") {
      // Truy vấn nóng: giữ vào bộ từ khóa và tạo brief ngay
      const queries = await keep(pid, ids);
      for (const q of queries) await enqueue("content.brief", pid, { keyword: q, source: "trend" });
    }
  }
  revalidatePath(path(pid));
}
