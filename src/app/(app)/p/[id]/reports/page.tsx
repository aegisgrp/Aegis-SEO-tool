import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { PageHead, Card, StatusBadge, Empty, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { JobList } from "@/components/JobList";
import { generateReport } from "./actions";

export default async function ReportsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string; queued?: string }> }) {
  const { id } = await params;
  const { err, queued } = await searchParams;
  const p = await getProject(id);
  const reports = await sql`select id, period, status, approved_by, share_token, share_expires, created_at from reports where project_id = ${p.id} order by period desc`;
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const defPeriod = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;

  return (
    <>
      <PageHead title="Báo cáo tháng" sub="Tổng hợp KPI, truy cập, sức khỏe site và việc đã làm. Lead duyệt rồi gửi link chỉ đọc cho khách." />
      {err === "period" && <div className="notice bad mb">Chọn kỳ báo cáo.</div>}
      {queued && <div className="notice mb">Đang tạo báo cáo tháng {queued}. Xem tiến độ ở bảng Job.</div>}
      {!features.claude && <div className="notice mb">Chưa có Claude API: đoạn tóm tắt được viết theo mẫu từ số liệu, lead có thể sửa trước khi duyệt.</div>}
      <div className="grid grid-2 mb">
        <Card title="Tạo báo cáo">
          <form action={generateReport} className="row">
            <input type="hidden" name="projectId" value={p.id} />
            <input type="month" name="period" defaultValue={defPeriod} style={{ maxWidth: 180, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 7 }} />
            <SubmitButton pendingText="Đang xếp hàng...">Tạo hoặc làm mới</SubmitButton>
          </form>
          <p className="faint small mt">Báo cáo tháng trước được tạo nháp tự động vào đầu mỗi tháng. Làm mới sẽ đưa báo cáo về trạng thái nháp.</p>
        </Card>
        <Card title="Job"><JobList projectId={p.id} types={["report.generate"]} limit={5} /></Card>
      </div>
      <Card>
        {reports.length === 0 ? <Empty>Chưa có báo cáo.</Empty> : (
          <table>
            <thead><tr><th>Kỳ</th><th>Trạng thái</th><th>Người duyệt</th><th>Link chia sẻ</th><th>Tạo lúc</th></tr></thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/p/${p.id}/reports/${r.id}`}><strong>Tháng {r.period.slice(5)}/{r.period.slice(0, 4)}</strong></Link></td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="small">{r.approved_by ?? "–"}</td>
                  <td className="small">{r.share_token ? (new Date(r.share_expires) > now ? `còn hạn đến ${fmtDate(r.share_expires)}` : "đã hết hạn") : "–"}</td>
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
