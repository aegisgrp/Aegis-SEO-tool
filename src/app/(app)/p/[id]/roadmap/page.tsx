import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { getRunPair } from "@/lib/audit-data";
import { developmentDirection, taskStats } from "@/lib/roadmap";
import { kpiSnapshot } from "@/lib/kpi";
import { PageHead, Card, Badge, StatusBadge, Empty, fmtNum, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { approveTasks, setTaskStatus, addTask, rebuildPhases } from "./actions";

const PILLAR: Record<string, string> = { technical: "Kỹ thuật", content: "Nội dung", authority: "Uy tín", measurement: "Đo lường" };
const SOURCE: Record<string, string> = { audit: "Audit", keyword: "Từ khóa", rank: "Thứ hạng", content: "Nội dung", trend: "Trend", authority: "Authority", manual: "Thêm tay" };
const NEXT: Record<string, { to: string; label: string }[]> = {
  proposed: [{ to: "rejected", label: "Bỏ" }],
  approved: [{ to: "in_progress", label: "Bắt đầu" }, { to: "rejected", label: "Bỏ" }],
  in_progress: [{ to: "done", label: "Xong" }],
  done: [{ to: "in_progress", label: "Mở lại" }],
  rejected: [{ to: "proposed", label: "Khôi phục" }],
};

export default async function Roadmap({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pillar?: string; show?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const p = await getProject(id);
  const { run } = await getRunPair(p.id);
  const kpi = await kpiSnapshot(p.id);
  const direction = developmentDirection(run?.group_scores ?? null, kpi.hasData ? kpi.current.top10Pct : null);
  const stats = await taskStats(p.id);
  const showClosed = sp.show === "all";
  const pillar = sp.pillar || null;
  const tasks = await sql`
    select * from tasks where project_id = ${p.id}
      and (${pillar}::text is null or pillar = ${pillar})
      and (${showClosed} or status not in ('done','rejected'))
    order by phase nulls last, priority desc, id`;
  const proposed = tasks.filter((t) => t.status === "proposed");
  const phases = ["30", "60", "90"].map((ph) => ({ ph, items: tasks.filter((t) => t.phase === ph && t.status !== "done" && t.status !== "rejected") }));
  const closed = tasks.filter((t) => t.status === "done" || t.status === "rejected");

  return (
    <>
      <PageHead
        title="Roadmap"
        sub="Gom lỗi audit, khoảng trống từ khóa và trang tụt hạng thành đầu việc, xếp theo tác động chia công sức"
        actions={
          <form action={rebuildPhases} className="inline-form">
            <input type="hidden" name="projectId" value={p.id} />
            <SubmitButton className="btn">Xếp lại chặng</SubmitButton>
          </form>
        }
      />

      <div className="grid grid-2 mb">
        <div className={`notice ${direction.tone === "good" ? "good" : direction.tone === "bad" ? "bad" : "warn"}`}>
          <strong>Hướng đề xuất: {direction.title}.</strong> {direction.detail}
        </div>
        <div className="card row between">
          <span>Đề xuất <strong>{stats.proposed ?? 0}</strong></span>
          <span>Đã duyệt <strong>{stats.approved ?? 0}</strong></span>
          <span>Đang làm <strong>{stats.in_progress ?? 0}</strong></span>
          <span>Xong <strong>{stats.done ?? 0}</strong></span>
        </div>
      </div>

      {proposed.length > 0 && (
        <Card title={`Chờ lead duyệt (${proposed.length})`} className="mb">
          <p className="small muted">Việc chưa duyệt không được chuyển sang thực thi. Bỏ chọn việc không làm, rồi duyệt.</p>
          <form action={approveTasks}>
            <input type="hidden" name="projectId" value={p.id} />
            <div className="table-wrap" style={{ maxHeight: 360, overflowY: "auto" }}>
              <table>
                <tbody>
                  {proposed.map((t) => (
                    <tr key={t.id}>
                      <td style={{ width: 30 }}><input type="checkbox" name="task" value={t.id} defaultChecked /></td>
                      <td>{t.title}</td>
                      <td><Badge>{PILLAR[t.pillar]}</Badge></td>
                      <td className="small faint">chặng {t.phase ?? "–"} ngày</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row mt">
              <input name="approved_by" placeholder="Tên người duyệt" style={{ maxWidth: 220 }} required />
              <SubmitButton>Duyệt các việc đã chọn</SubmitButton>
            </div>
          </form>
        </Card>
      )}

      <div className="row mb">
        <span className="small muted">Lọc:</span>
        <Link className={`btn sm ${!pillar ? "primary" : ""}`} href={`/p/${p.id}/roadmap`}>Tất cả</Link>
        {Object.entries(PILLAR).map(([k, v]) => (
          <Link key={k} className={`btn sm ${pillar === k ? "primary" : ""}`} href={`/p/${p.id}/roadmap?pillar=${k}${showClosed ? "&show=all" : ""}`}>{v}</Link>
        ))}
        <Link className="btn sm" href={`/p/${p.id}/roadmap?${pillar ? `pillar=${pillar}&` : ""}${showClosed ? "" : "show=all"}`}>{showClosed ? "Ẩn việc đã đóng" : "Hiện việc đã đóng"}</Link>
      </div>

      {tasks.length === 0 ? (
        <Card><Empty>Chưa có đầu việc. Chạy audit hoặc gom cụm từ khóa để tạo việc tự động.</Empty></Card>
      ) : (
        <div className="stack">
          {phases.map(({ ph, items }) => (
            <Card key={ph} title={`Chặng ${ph} ngày (${items.length})`}>
              {items.length === 0 ? <p className="faint small">Không có việc.</p> : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Việc</th><th>Mảng</th><th>Nguồn</th><th className="num">Tác động</th><th>Công sức</th><th className="num">Ưu tiên</th><th>Trạng thái</th><th></th></tr></thead>
                    <tbody>
                      {items.map((t) => (
                        <tr key={t.id}>
                          <td>
                            {t.source === "audit" && t.source_ref ? <Link href={`/p/${p.id}/audit/check/${t.source_ref}`}>{t.title}</Link> : t.title}
                            {t.description && <details><summary className="small faint">Cách làm</summary><p className="small">{t.description}</p></details>}
                            {t.approved_by && <div className="small faint">Duyệt bởi {t.approved_by}, {fmtDate(t.approved_at)}</div>}
                          </td>
                          <td><Badge>{PILLAR[t.pillar] ?? t.pillar}</Badge></td>
                          <td className="small">{SOURCE[t.source] ?? t.source}</td>
                          <td className="num">{fmtNum(t.impact, 1)}</td>
                          <td>{t.effort}</td>
                          <td className="num">{fmtNum(t.priority, 1)}</td>
                          <td><StatusBadge status={t.status} /></td>
                          <td className="nowrap">
                            {NEXT[t.status]?.map((n) => (
                              <form key={n.to} action={setTaskStatus} className="inline-form">
                                <input type="hidden" name="projectId" value={p.id} />
                                <input type="hidden" name="taskId" value={t.id} />
                                <input type="hidden" name="status" value={n.to} />
                                <SubmitButton className="btn sm">{n.label}</SubmitButton>
                              </form>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ))}
          {showClosed && closed.length > 0 && (
            <Card title={`Đã đóng (${closed.length})`}>
              <table>
                <tbody>
                  {closed.map((t) => (
                    <tr key={t.id}>
                      <td>{t.title}</td><td><StatusBadge status={t.status} /></td><td className="small faint">{fmtDate(t.updated_at)}</td>
                      <td>{NEXT[t.status]?.map((n) => (
                        <form key={n.to} action={setTaskStatus} className="inline-form">
                          <input type="hidden" name="projectId" value={p.id} />
                          <input type="hidden" name="taskId" value={t.id} />
                          <input type="hidden" name="status" value={n.to} />
                          <SubmitButton className="btn sm">{n.label}</SubmitButton>
                        </form>
                      ))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}

      <Card title="Thêm việc" className="mt">
        <form action={addTask}>
          <input type="hidden" name="projectId" value={p.id} />
          <div className="grid grid-4">
            <div className="field" style={{ gridColumn: "span 2" }}><label>Tên việc</label><input name="title" required /></div>
            <div className="field"><label>Mảng</label><select name="pillar">{Object.entries(PILLAR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div className="field"><label>Công sức</label><select name="effort" defaultValue="M"><option>S</option><option>M</option><option>L</option></select></div>
          </div>
          <div className="grid grid-4">
            <div className="field" style={{ gridColumn: "span 3" }}><label>Mô tả</label><input name="description" /></div>
            <div className="field"><label>Tác động (1 đến 100)</label><input type="number" name="impact" defaultValue={20} /></div>
          </div>
          <SubmitButton>Thêm</SubmitButton>
        </form>
      </Card>
    </>
  );
}
