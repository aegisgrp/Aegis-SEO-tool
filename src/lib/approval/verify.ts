// Nghiệm thu sau khi dev báo xong: quét lại các trang trong bảng tiêu đề và mô tả, so với file dev;
// các việc khác so với lần audit chạy sau lúc chốt.
import { sql } from "../db";
import { fetchUrl } from "../connectors/http";
import { parsePage } from "../crawler/parse";
import { included, sameText } from "./logic";
import type { ApprovalItem, VerifyItem, VerifyResult, VerifyRow } from "./types";

async function pool<T, R>(list: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, list.length) }, async () => {
      while (next < list.length) {
        const i = next++;
        out[i] = await fn(list[i]);
      }
    }),
  );
  return out;
}

/** So một trang: tiêu đề và mô tả trên web có khớp file dev không. */
export function compareTags(want: { title: string; meta: string }, got: { title: string | null; meta: string | null }) {
  const title = { want: want.title, got: got.title, ok: sameText(want.title, got.title) };
  const meta = { want: want.meta, got: got.meta, ok: sameText(want.meta, got.meta) };
  return { title, meta, ok: title.ok && meta.ok };
}

export async function verifyRound(roundId: number, progress: (m: string) => Promise<void>): Promise<VerifyResult> {
  const [r] = await sql`select * from approval_rounds where id = ${roundId}`;
  const items = (await sql`select * from approval_items where round_id = ${roundId} and section = 'web' order by ord`) as unknown as ApprovalItem[];
  const ok = included(items);
  const rows = ok.flatMap((i) => i.body.rows ?? []);
  await progress(`Mở lại ${rows.length} trang để so tiêu đề và mô tả`);
  let done = 0;
  const checked: VerifyRow[] = await pool(rows, 6, async (row) => {
    const res = await fetchUrl(row.url, { timeoutMs: 30000 });
    if (++done % 10 === 0) await progress(`Đã mở ${done}/${rows.length} trang`);
    const page = res.status === 200 && res.body ? parsePage(res.body, row.url) : null;
    const c = compareTags(row, { title: page?.title ?? null, meta: page?.metaDescription ?? null });
    return { url: row.url, status: res.status, ...c, ok: c.ok && res.status === 200 };
  });

  // Việc khác: còn lỗi trong lần audit hoàn thành sau lúc chốt không
  const [audit] = r.locked_at
    ? await sql`select id, finished_at from crawl_runs where project_id = ${r.project_id} and status = 'done' and finished_at > ${r.locked_at} order by id desc limit 1`
    : [];
  const open = new Map<string, number>();
  if (audit) for (const x of await sql`select check_id, count(*)::int as n from issues where run_id = ${audit.id} group by check_id`) open.set(x.check_id, x.n);
  const others: VerifyItem[] = ok
    .filter((i) => i.kind !== "tags")
    .map((i) => {
      if (i.kind === "custom") return { itemId: i.id, title: i.title, state: "unknown", note: "Việc thêm tay: Aegis tự kiểm trên website." };
      if (!audit) return { itemId: i.id, title: i.title, state: "unknown", note: "Chạy Site Audit lại để kiểm việc này." };
      if (i.kind === "minor") {
        const left = (i.body.list ?? []).length;
        return { itemId: i.id, title: i.title, state: "unknown", note: `Xem danh sách lỗi của lần audit mới (${left} việc nhỏ).` };
      }
      const n = i.ref ? open.get(i.ref) ?? 0 : 0;
      return n ? { itemId: i.id, title: i.title, state: "open", note: `Audit mới vẫn còn ${n} mục.` } : { itemId: i.id, title: i.title, state: "ok", note: "Audit mới không còn lỗi này." };
    });
  return { at: new Date().toISOString(), rows: checked, items: others, auditRunId: audit?.id ?? null, auditAt: audit ? new Date(audit.finished_at).toISOString() : null };
}
