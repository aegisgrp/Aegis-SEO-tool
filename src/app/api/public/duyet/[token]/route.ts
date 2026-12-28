// Khách ghi quyết định từ link duyệt (không cần đăng nhập; src/proxy.ts cho qua /api/public/).
// Quyền ghi chỉ dựa trên mã trong link, và chỉ ghi được khi đợt đang ở trạng thái "đã gửi khách".
import { sql } from "@/lib/db";
import { decide, isDecision, roundByToken } from "@/lib/approval/store";

export const dynamic = "force-dynamic";

const bad = (msg: string, status = 400) => Response.json({ ok: false, error: msg }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await roundByToken(token);
  if (!r) return bad("Link không còn hiệu lực.", 404);
  if (r.status !== "sent") return bad("Đề xuất đã được chốt, không sửa được nữa.", 409);
  let body: any;
  try {
    const text = await req.text();
    if (text.length > 20000) return bad("Nội dung quá dài.");
    body = JSON.parse(text);
  } catch {
    return bad("Dữ liệu không đọc được.");
  }

  if (body?.action === "decide") {
    const itemId = Number(body.itemId);
    const decision = body.decision === null ? null : body.decision;
    if (!Number.isInteger(itemId) || (decision !== null && !isDecision(decision))) return bad("Dữ liệu không hợp lệ.");
    const ok = await decide(r.id, itemId, decision, typeof body.comment === "string" ? body.comment : null, "client");
    return ok ? Response.json({ ok: true }) : bad("Không tìm thấy mục này.", 404);
  }

  if (body?.action === "submit") {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
    await sql`update approval_rounds set client_submitted_at = now(), client_name = ${name || null}, updated_at = now() where id = ${r.id} and status = 'sent'`;
    return Response.json({ ok: true });
  }

  return bad("Thao tác không hợp lệ.");
}
