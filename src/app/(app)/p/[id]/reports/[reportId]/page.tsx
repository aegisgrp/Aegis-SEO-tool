import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { env } from "@/lib/env";
import { getProject } from "@/lib/projects";
import type { ReportData } from "@/lib/content/report";
import { PageHead, Card, StatusBadge, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { ReportView } from "@/app/r/ReportView";
import { PrintButton } from "@/app/r/PrintButton";
import { saveReportText, approveReport, createShareLink, revokeShareLink, deleteReport, generateReport } from "../actions";

const ERR: Record<string, string> = { name: "Nhập tên người duyệt.", approve: "Duyệt báo cáo trước khi tạo link chia sẻ." };

export default async function ReportPage({ params, searchParams }: { params: Promise<{ id: string; reportId: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const { id, reportId } = await params;
  const { err, saved } = await searchParams;
  const p = await getProject(id);
  const [r] = await sql`select * from reports where id = ${Number(reportId)} and project_id = ${p.id}`;
  if (!r) notFound();
  const shareUrl = r.share_token ? `${env.appUrl.replace(/\/$/, "")}/r/${r.share_token}` : null;
  const expired = r.share_expires && new Date(r.share_expires) < new Date();
  const hid = (
    <>
      <input type="hidden" name="projectId" value={p.id} />
      <input type="hidden" name="reportId" value={r.id} />
    </>
  );

  return (
    <>
      <div className="no-print">
        <PageHead
          title={`Báo cáo tháng ${r.period.slice(5)}/${r.period.slice(0, 4)}`}
          crumbs={[{ href: `/p/${p.id}/reports`, label: "Báo cáo" }]}
          sub={<span className="row"><StatusBadge status={r.status} />{r.approved_by && <span className="small muted">Duyệt bởi {r.approved_by}</span>}</span>}
          actions={<PrintButton />}
        />
        {err && <div className="notice bad mb">{ERR[err] ?? err}</div>}
        {saved && <div className="notice good mb">Đã lưu. Báo cáo về trạng thái nháp, cần duyệt lại.</div>}
        <div className="grid grid-2 mb">
          <Card title="Nội dung cho khách">
            <form action={saveReportText}>
              {hid}
              <div className="field"><label>Tóm tắt</label><textarea name="summary" defaultValue={r.summary ?? ""} style={{ minHeight: 140 }} /></div>
              <div className="field"><label>Kế hoạch kỳ tới (mỗi dòng một việc)</label><textarea name="next_steps" defaultValue={r.next_steps ?? ""} style={{ minHeight: 100 }} /></div>
              <SubmitButton className="btn">Lưu</SubmitButton>
            </form>
          </Card>
          <div className="stack">
            <Card title="Duyệt">
              {r.status === "approved" ? (
                <p className="small">Đã duyệt bởi <strong>{r.approved_by}</strong>.</p>
              ) : (
                <form action={approveReport} className="row">
                  {hid}
                  <input name="approved_by" placeholder="Tên lead duyệt" required style={{ maxWidth: 220 }} />
                  <SubmitButton>Duyệt báo cáo</SubmitButton>
                </form>
              )}
            </Card>
            <Card title="Link chia sẻ cho khách">
              {shareUrl && !expired ? (
                <>
                  <input readOnly value={shareUrl} className="mono" />
                  <p className="small faint mt">Hết hạn ngày {fmtDate(r.share_expires)}. Khách mở link không cần đăng nhập, có nút Lưu PDF.</p>
                  <div className="row">
                    <a className="btn sm" href={`/r/${r.share_token}`} target="_blank" rel="noreferrer">Mở link</a>
                    <form action={revokeShareLink}>{hid}<SubmitButton className="btn sm danger" confirm="Thu hồi link? Khách sẽ không mở được nữa.">Thu hồi</SubmitButton></form>
                  </div>
                </>
              ) : (
                <form action={createShareLink} className="row">
                  {hid}
                  <input type="number" name="days" defaultValue={90} min={1} max={365} style={{ maxWidth: 90 }} />
                  <span className="small muted">ngày</span>
                  <SubmitButton>{expired ? "Tạo link mới" : "Tạo link chỉ đọc"}</SubmitButton>
                  {r.status !== "approved" && <span className="small faint">Cần duyệt trước.</span>}
                </form>
              )}
            </Card>
            <Card title="Làm mới số liệu">
              <form action={generateReport} className="row">
                <input type="hidden" name="projectId" value={p.id} />
                <input type="hidden" name="period" value={r.period} />
                <SubmitButton className="btn sm" pendingText="Đang xếp hàng...">Tổng hợp lại</SubmitButton>
                <span className="small faint">Số liệu lúc {fmtDate(r.data?.generated_at, true)}</span>
              </form>
              <hr />
              <form action={deleteReport}>{hid}<SubmitButton className="btn sm danger" confirm="Xóa báo cáo?">Xóa báo cáo</SubmitButton></form>
            </Card>
          </div>
        </div>
        <h2>Xem trước</h2>
      </div>
      <ReportView data={r.data as ReportData} summary={r.summary} nextSteps={r.next_steps} approvedBy={r.approved_by} />
    </>
  );
}
