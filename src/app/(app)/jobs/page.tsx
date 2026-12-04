import Link from "next/link";
import { sql } from "@/lib/db";
import { PageHead, Card, StatusBadge, fmtDate } from "@/components/ui";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SubmitButton } from "@/components/SubmitButton";
import { jobLabel } from "@/components/JobList";
import { retryJob } from "../actions";

export default async function Jobs() {
  const jobs = await sql`
    select j.*, p.name as project from jobs j left join projects p on p.id = j.project_id
    order by j.id desc limit 200`;
  const active = jobs.some((j) => j.status === "queued" || j.status === "running");
  return (
    <>
      <AutoRefresh active={active} />
      <PageHead title="Hàng đợi job" sub="Việc chạy nền: crawl, gọi API, tạo báo cáo. Worker phải đang chạy (npm run worker)." />
      <Card>
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Việc</th><th>Project</th><th>Trạng thái</th><th>Tiến độ / lỗi</th><th>Tạo</th><th>Thời gian chạy</th><th></th></tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td>{j.id}</td>
                  <td>{jobLabel(j.type)}</td>
                  <td>{j.project_id ? <Link href={`/p/${j.project_id}`}>{j.project}</Link> : "–"}</td>
                  <td><StatusBadge status={j.status} /></td>
                  <td className="small" style={{ maxWidth: 420, color: j.status === "failed" ? "var(--bad)" : undefined }}>{j.status === "failed" ? j.error : j.progress}</td>
                  <td className="small faint nowrap">{fmtDate(j.created_at, true)}</td>
                  <td className="small nowrap">{j.started_at && j.finished_at ? `${Math.round((new Date(j.finished_at).getTime() - new Date(j.started_at).getTime()) / 1000)} giây` : j.started_at ? "đang chạy" : "–"}</td>
                  <td>{j.status === "failed" && (
                    <form action={retryJob}><input type="hidden" name="jobId" value={j.id} /><SubmitButton className="btn sm">Chạy lại</SubmitButton></form>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
