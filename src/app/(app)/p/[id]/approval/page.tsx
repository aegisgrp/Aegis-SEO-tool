import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { PageHead, Card, Badge, Empty, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DEFAULT_SETTINGS, ROUND_STATUS as STATUS } from "@/lib/approval/types";
import { createRound } from "./actions";


/** Thứ Hai gần nhất từ hôm nay trở đi, làm ngày đăng bài đầu tiên mặc định. */
function nextMonday() {
  const d = new Date(Date.now() + 7 * 3600000);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

export default async function ApprovalList({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  const { id } = await params;
  const { err } = await searchParams;
  const p = await getProject(id);
  const rounds = await sql`
    select r.id, r.title, r.status, r.created_by, r.created_at, r.client_submitted_at, r.locked_at,
      count(i.id)::int as items, count(i.decision)::int as answered
    from approval_rounds r left join approval_items i on i.round_id = r.id
    where r.project_id = ${p.id} group by r.id order by r.id desc limit 30`;
  const [run] = await sql`select finished_at, score from crawl_runs where project_id = ${p.id} and status = 'done' order by id desc limit 1`;
  const [{ blog }] = await sql`select count(*)::int as blog from keywords where project_id = ${p.id} and usage = 'blog' and (status = 'approved' or (status = 'candidate' and fit in ('core', 'adjacent')))`;
  const working = rounds.some((r) => r.status === "queued");

  return (
    <>
      <PageHead title="Duyệt và bàn giao" sub="Khách duyệt một lần qua link. Sau khi chốt, app xuất một file Excel cho content (bài mới) và một file Word cho dev (sửa các trang đang có)." />
      <AutoRefresh active={working} />
      {err === "busy" && <div className="notice warn mb">Đang soạn một đợt khác, chờ xong rồi tạo tiếp.</div>}

      <Card title="Quy trình" className="mb">
        <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
          <li><strong>Tạo đợt duyệt.</strong> App lấy việc sửa web từ lần quét gần nhất (kèm tiêu đề và mô tả mới viết theo câu người dùng tìm) và chủ đề bài mới từ các từ khóa dùng cho blog (từ khóa đã duyệt trước, rồi tới từ khóa bộ lọc theo dịch vụ chấm là đúng mảng của khách).</li>
          <li><strong>Xem lại, sửa nếu cần, rồi gửi link cho khách.</strong> Khách bấm Duyệt, Cần sửa hoặc Bỏ cho từng mục. Khách góp ý qua Zalo thì nhân viên ghi thay.</li>
          <li><strong>Sửa các mục "Cần sửa" theo góp ý</strong>, bấm "Đã sửa, đưa vào file". Khách không phải duyệt lại.</li>
          <li><strong>Chốt.</strong> Tải file Excel gửi team content, file Word gửi dev.</li>
          <li><strong>Nghiệm thu</strong> khi dev báo xong: app quét lại và so từng trang với file dev.</li>
        </ol>
      </Card>

      <Card title="Tạo đợt duyệt mới" className="mb">
        {!run && <div className="notice warn mb">Chưa có lần quét website nào: đợt duyệt sẽ chỉ có chủ đề bài mới. <Link href={`/p/${p.id}/audit`}>Quét website</Link> trước nếu cần phần sửa web.</div>}
        {!blog && <div className="notice warn mb">Chưa có từ khóa dùng cho blog nên chưa có chủ đề bài mới. Vào <Link href={`/p/${p.id}/keywords`}>Từ khóa</Link>, bấm "Lọc theo dịch vụ", hoặc thêm chủ đề bằng tay sau khi tạo.</div>}
        {!features.ai && <div className="notice warn mb">Chưa kết nối AI: tiêu đề, mô tả và tên chủ đề sẽ phải tự viết.</div>}
        <form action={createRound} className="stack">
          <input type="hidden" name="pid" value={p.id} />
          <div className="grid grid-2">
            <div className="field"><label>Tên đợt</label><input name="title" defaultValue={`Đề xuất SEO ${new Date().toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`} maxLength={160} /></div>
            <div className="field"><label>Kênh đăng (cột Platform)</label><input name="platform" defaultValue={DEFAULT_SETTINGS.platform} maxLength={80} /></div>
          </div>
          <div className="grid grid-3">
            <div className="field"><label>Số bài mỗi tuần</label><input name="postsPerWeek" type="number" min={1} max={7} defaultValue={DEFAULT_SETTINGS.postsPerWeek} /></div>
            <div className="field"><label>Số tuần</label><input name="weeks" type="number" min={1} max={26} defaultValue={DEFAULT_SETTINGS.weeks} /></div>
            <div className="field"><label>Ngày đăng bài đầu tiên</label><input name="startDate" type="date" defaultValue={nextMonday()} /></div>
          </div>
          <div className="field">
            <label>Ghi chú cho AI (không bắt buộc)</label>
            <textarea name="note" placeholder="Ví dụ: công ty luật, giọng trang trọng; ưu tiên mảng ly hôn và tranh chấp doanh nghiệp; không viết về thuế." />
          </div>
          <div>
            <SubmitButton pendingText="Đang xếp hàng...">Tạo đợt duyệt</SubmitButton>
            <span className="small faint" style={{ marginLeft: 10 }}>Mất vài phút. Có tra kết quả Google cho tối đa 40 trang (khoảng 0,05 USD DataForSEO).</span>
          </div>
        </form>
      </Card>

      <Card title="Các đợt đã tạo">
        {rounds.length === 0 ? <Empty>Chưa có đợt nào.</Empty> : (
          <table>
            <thead><tr><th>Đợt</th><th>Trạng thái</th><th>Khách đã trả lời</th><th>Người tạo</th><th>Tạo lúc</th></tr></thead>
            <tbody>
              {rounds.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/p/${p.id}/approval/${r.id}`}><strong>#{r.id} {r.title}</strong></Link></td>
                  <td><Badge tone={STATUS[r.status]?.tone}>{STATUS[r.status]?.label ?? r.status}</Badge>{r.client_submitted_at && r.status === "sent" ? <span className="small faint"> · khách đã gửi phản hồi</span> : null}</td>
                  <td className="small">{r.items ? `${r.answered}/${r.items} mục` : "–"}</td>
                  <td className="small">{r.created_by ?? "–"}</td>
                  <td className="small faint">{fmtDate(r.created_at, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
