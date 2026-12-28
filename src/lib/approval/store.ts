// Đọc và ghi đợt duyệt. Dùng chung cho trang nhân viên (server action) và trang khách duyệt (API công khai).
import { sql } from "../db";
import { DECISIONS, type ApprovalItem, type Decision } from "./types";

export const TOKEN_RE = /^[A-Za-z0-9_-]{20,}$/;
export const COMMENT_MAX = 2000;

export async function loadItems(roundId: number): Promise<ApprovalItem[]> {
  return (await sql`select * from approval_items where round_id = ${roundId} order by section desc, ord, id`) as unknown as ApprovalItem[];
}

export async function roundByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const [r] = await sql`
    select r.*, p.name as project_name, p.brand_name, p.domain
    from approval_rounds r join projects p on p.id = r.project_id
    where r.share_token = ${token} and r.status in ('sent', 'locked')`;
  return r ?? null;
}

export const isDecision = (v: unknown): v is Decision => DECISIONS.includes(v as Decision);

/** Ghi quyết định cho một mục. Đợt đã chốt thì không ghi. Trả false nếu không ghi được. */
export async function decide(roundId: number, itemId: number, decision: Decision | null, comment: string | null, by: string): Promise<boolean> {
  const c = comment?.trim().slice(0, COMMENT_MAX) || null;
  const rows = await sql`
    update approval_items i set decision = ${decision}, comment = ${c}, decided_by = ${by}, decided_at = now(),
      revised_by = case when ${decision}::text = 'revise' then null else i.revised_by end,
      revised_at = case when ${decision}::text = 'revise' then null else i.revised_at end
    from approval_rounds r
    where i.id = ${itemId} and i.round_id = ${roundId} and r.id = i.round_id and r.status in ('draft', 'sent')
    returning i.id`;
  if (rows.length) await sql`update approval_rounds set updated_at = now() where id = ${roundId}`;
  return rows.length > 0;
}
