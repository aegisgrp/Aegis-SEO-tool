import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { pageOf } from "@/lib/menu";
import { explainJobError } from "@/lib/job-errors";
import { PageHead, Card, StatusBadge, Empty, fmtDate } from "@/components/ui";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SubmitButton } from "@/components/SubmitButton";
import { jobLabel, jobArea } from "@/components/JobList";
import { retryJob } from "../../../actions";

const PER = 50;
const STATUS = [
  { key: "", label: "Tất cả" },
  { key: "running", label: "Đang chạy" },
  { key: "failed", label: "Bị lỗi" },
  { key: "done", label: "Đã xong" },
];

function took(j: { started_at?: unknown; finished_at?: unknown }) {
  if (!j.started_at) return "–";
  const end = j.finished_at ? new Date(j.finished_at as string).getTime() : Date.now();
  const s = Math.max(0, Math.round((end - new Date(j.started_at as string).getTime()) / 1000));
  const t = s < 60 ? `${s} giây` : s < 3600 ? `${Math.round(s / 60)} phút` : `${(s / 3600).toFixed(1)} giờ`;
  return j.finished_at ? t : `${t}, đang chạy`;
}

export default async function LogPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; area?: string; page?: string }> }) {
  const { id } = await params;
  const q = await searchParams;
  const p = await getProject(id);
  const status = STATUS.some((s) => s.key === q.status) ? q.status ?? "" : "";
  const page = Math.max(1, Number(q.page) || 1);

  const all = await sql`select id, type, status, progress, error, created_at, started_at, finished_at from jobs where project_id = ${p.id} order by id desc limit 2000`;
  const areas = [...new Set(all.map((j) => jobArea(j.type)))].filter(Boolean);
  const area = areas.includes(q.area ?? "") ? q.area! : "";
  const rows = all.filter(
    (j) => (!area || jobArea(j.type) === area) && (!status || (status === "running" ? j.status === "running" || j.status === "queued" : j.status === status)),
  );
  const shown = rows.slice((page - 1) * PER, page * PER);
  const active = all.some((j) => j.status === "queued" || j.status === "running");
  const failedCount = all.filter((j) => j.status === "failed").length;
  const base = `/p/${p.id}/log`;
  const link = (o: { status?: string; area?: string; page?: number }) => {
    const s = new URLSearchParams();
    const st = o.status ?? status;
    const ar = o.area ?? area;
    if (st) s.set("status", st);
    if (ar) s.set("area", ar);
    if (o.page && o.page > 1) s.set("page", String(o.page));
    const qs = s.toString();
    return qs ? `${base}?${qs}` : base;
  };

  return (
    <>
      <AutoRefresh active={active} />
      <PageHead
        title="Nhật ký"
        sub={`Mọi việc tool chạy cho ${p.name}: quét web, lấy số liệu, AI soạn nội dung, tạo báo cáo. ${failedCount ? `${failedCount} việc bị lỗi.` : "Không có việc nào bị lỗi."}`}
      />
      <Card className="mb">
        <div className="chips mb">
          {STATUS.map((s) => (
            <Link key={s.key} href={link({ status: s.key, page: 1 })} className={status === s.key ? "active" : ""}>{s.label}</Link>
          ))}
        </div>
        {areas.length > 1 && (
          <div className="chips">
            <span className="small muted">Trang:</span>
            <Link href={link({ area: "", page: 1 })} className={area === "" ? "active" : ""}>Tất cả</Link>
            {areas.map((a) => (
              <Link key={a} href={link({ area: a, page: 1 })} className={area === a ? "active" : ""}>{pageOf(a)?.label ?? a}</Link>
            ))}
          </div>
        )}
      </Card>
      <Card>
        {!shown.length ? (
          <Empty>{all.length ? "Không có việc nào khớp bộ lọc." : "Tool chưa chạy việc nào cho khách này."}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Việc</th><th>Trạng thái</th><th>Kết quả</th><th>Lúc tạo</th><th>Mất bao lâu</th><th></th></tr>
              </thead>
              <tbody>
                {shown.map((j) => {
                  const a = jobArea(j.type);
                  const e = j.status === "failed" ? explainJobError(j.error, `/p/${p.id}`) : null;
                  return (
                    <tr key={j.id}>
                      <td>
                        {jobLabel(j.type)}
                        {a && <div className="small"><Link href={`/p/${p.id}${a}`}>{pageOf(a)?.label ?? a}</Link></div>}
                      </td>
                      <td><StatusBadge status={j.status} /></td>
                      <td className="small" style={{ maxWidth: 520 }}>
                        {e ? (
                          <>
                            <span style={{ color: "var(--bad)" }}>{e.text}</span> {e.fix && <Link href={e.fix.href}>{e.fix.label}</Link>}
                            {e.raw && e.raw !== e.text && (
                              <details className="faint"><summary>Chi tiết kỹ thuật</summary><code style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{e.raw}</code></details>
                            )}
                          </>
                        ) : j.status === "queued" ? "Đang chờ đến lượt" : <span className="muted">{j.progress && j.progress !== "Xong" ? j.progress : ""}</span>}
                      </td>
                      <td className="small faint nowrap">{fmtDate(j.created_at, true)}</td>
                      <td className="small nowrap">{took(j)}</td>
                      <td>
                        {j.status === "failed" && (
                          <form action={retryJob}><input type="hidden" name="jobId" value={j.id} /><SubmitButton className="btn sm">Chạy lại</SubmitButton></form>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > PER && (
          <div className="row mt">
            {page > 1 && <Link className="btn sm" href={link({ page: page - 1 })}>Mới hơn</Link>}
            <span className="small muted">Trang {page}/{Math.ceil(rows.length / PER)}</span>
            {page * PER < rows.length && <Link className="btn sm" href={link({ page: page + 1 })}>Cũ hơn</Link>}
          </div>
        )}
      </Card>
    </>
  );
}
