import Link from "next/link";
import { getProject } from "@/lib/projects";
import { getRunPair } from "@/lib/audit-data";
import { developmentDirection, taskStats } from "@/lib/roadmap";
import { kpiSnapshot } from "@/lib/kpi";
import { features } from "@/lib/env";
import { hasActiveJob } from "@/lib/jobs";
import { loadRecommendations, PILLAR_LABEL, KIND_LABEL, type Rec } from "@/lib/recommendations";
import { OWNER_LABEL } from "@/lib/checks/guide";
import { PageHead, Card, Badge, StatusBadge, Empty, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { RecDetail, EFFORT_LABEL, impactLabel, impactTone } from "@/components/RecDetail";
import { approveTasks, setTaskStatus, addTask, rebuildPhases, writeSteps } from "./actions";

const NEXT: Record<string, { to: string; label: string }[]> = {
  proposed: [{ to: "rejected", label: "Bỏ" }],
  approved: [{ to: "in_progress", label: "Bắt đầu" }, { to: "rejected", label: "Bỏ" }],
  in_progress: [{ to: "done", label: "Xong" }],
  done: [{ to: "in_progress", label: "Mở lại" }],
  rejected: [{ to: "proposed", label: "Khôi phục" }],
};

function Actions({ pid, rec }: { pid: number; rec: Rec }) {
  return (
    <>
      {NEXT[rec.status]?.map((n) => (
        <form key={n.to} action={setTaskStatus} className="inline-form">
          <input type="hidden" name="projectId" value={pid} />
          <input type="hidden" name="taskId" value={rec.id} />
          <input type="hidden" name="status" value={n.to} />
          <SubmitButton className="btn sm">{n.label}</SubmitButton>
        </form>
      ))}
    </>
  );
}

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
  const all = await loadRecommendations(p.id, { statuses: ["proposed", "approved", "in_progress", "done", "rejected"] });
  const pillars = Object.entries(PILLAR_LABEL).filter(([k]) => all.some((t) => t.pillar === k) || ["technical", "content"].includes(k));
  const tasks = all.filter((t) => (!pillar || t.pillar === pillar) && (showClosed || (t.status !== "done" && t.status !== "rejected")));
  const proposed = tasks.filter((t) => t.status === "proposed");
  const open = tasks.filter((t) => t.status !== "done" && t.status !== "rejected");
  const phases = ["30", "60", "90"].map((ph) => ({ ph, items: open.filter((t) => t.phase === ph) }));
  const noPhase = open.filter((t) => !t.phase);
  const closed = tasks.filter((t) => t.status === "done" || t.status === "rejected");
  const generic = open.filter((t) => t.source === "audit" && !t.tailored).length;
  const writing = await hasActiveJob("recommend.steps", p.id);

  return (
    <>
      <PageHead
        title="Đề xuất và lộ trình"
        sub="Mọi việc nên làm, xếp theo mức tác động và công sức, chia thành chặng 30, 60, 90 ngày. Bấm vào một việc để xem lý do, bằng chứng, các bước và cách nghiệm thu."
        actions={
          <>
            <Link className="btn primary" href={`/p/${p.id}/improve`}>File sửa web gửi khách</Link>
            <form action={rebuildPhases} className="inline-form">
              <input type="hidden" name="projectId" value={p.id} />
              <SubmitButton className="btn">Xếp lại chặng</SubmitButton>
            </form>
          </>
        }
      />
      <AutoRefresh active={writing} />

      <div className="grid grid-2 mb">
        <div className={`notice ${direction.tone === "good" ? "good" : direction.tone === "bad" ? "bad" : "warn"}`}>
          <strong>Hướng đề xuất: {direction.title}.</strong> {direction.detail}
        </div>
        <div className="card row between">
          <span>Chờ duyệt <strong>{stats.proposed ?? 0}</strong></span>
          <span>Đã duyệt <strong>{stats.approved ?? 0}</strong></span>
          <span>Đang làm <strong>{stats.in_progress ?? 0}</strong></span>
          <span>Xong <strong>{stats.done ?? 0}</strong></span>
        </div>
      </div>

      {writing ? (
        <div className="notice mb">AI đang viết các bước thực hiện cho từng việc. Trang tự cập nhật khi xong.</div>
      ) : generic > 0 && features.claude ? (
        <form action={writeSteps} className="notice mb row between">
          <input type="hidden" name="projectId" value={p.id} />
          <span>{generic} việc đang dùng hướng dẫn chung. AI có thể viết các bước cụ thể theo nền tảng website của khách.</span>
          <SubmitButton className="btn sm" pendingText="Đang xếp hàng...">Viết các bước chi tiết</SubmitButton>
        </form>
      ) : null}

      {proposed.length > 0 && (
        <Card title={`Chờ duyệt (${proposed.length})`} className="mb">
          <p className="small muted">Việc chưa duyệt không được chuyển sang thực hiện. Bỏ chọn việc không làm, rồi duyệt.</p>
          <form action={approveTasks}>
            <input type="hidden" name="projectId" value={p.id} />
            <div className="table-wrap" style={{ maxHeight: 320, overflowY: "auto" }}>
              <table>
                <tbody>
                  {proposed.map((t) => (
                    <tr key={t.id}>
                      <td style={{ width: 30 }}><input type="checkbox" name="task" value={t.id} defaultChecked /></td>
                      <td>{t.title}</td>
                      <td><Badge>{PILLAR_LABEL[t.pillar] ?? t.pillar}</Badge></td>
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
        {pillars.map(([k, v]) => (
          <Link key={k} className={`btn sm ${pillar === k ? "primary" : ""}`} href={`/p/${p.id}/roadmap?pillar=${k}${showClosed ? "&show=all" : ""}`}>{v}</Link>
        ))}
        <Link className="btn sm" href={`/p/${p.id}/roadmap?${pillar ? `pillar=${pillar}&` : ""}${showClosed ? "" : "show=all"}`}>{showClosed ? "Ẩn việc đã đóng" : "Hiện việc đã đóng"}</Link>
      </div>

      {tasks.length === 0 ? (
        <Card><Empty>Chưa có đề xuất. Quét website để tool tự tạo danh sách việc.</Empty></Card>
      ) : (
        <div className="stack">
          {[...phases, ...(noPhase.length ? [{ ph: "", items: noPhase }] : [])].map(({ ph, items }) => (
            <Card key={ph || "none"} title={ph ? `Chặng ${ph} ngày (${items.length})` : `Chưa xếp chặng (${items.length})`}>
              {items.length === 0 ? <p className="faint small">Không có việc.</p> : (
                <div className="rec-list">
                  {items.map((t) => (
                    <details key={t.id} className="rec">
                      <summary>
                        <span className="rec-title">
                          <strong>{t.title}</strong>
                          <span className="rec-tags">
                            {t.kind !== "fix" && <Badge tone="info">{KIND_LABEL[t.kind] ?? t.kind}</Badge>}
                            <Badge>{PILLAR_LABEL[t.pillar] ?? t.pillar}</Badge>
                            <span className="small faint">{OWNER_LABEL[t.owner]} · công sức {(EFFORT_LABEL[t.effort] ?? t.effort).toLowerCase()}</span>
                          </span>
                        </span>
                        <span className="rec-side">
                          <Badge tone={impactTone(t.impact)}>Tác động {impactLabel(t.impact).toLowerCase()}</Badge>
                          <StatusBadge status={t.status} />
                        </span>
                      </summary>
                      <RecDetail rec={t} />
                      <div className="row between mt-s">
                        <span className="small faint">
                          {t.approvedBy ? `Duyệt bởi ${t.approvedBy}, ${fmtDate(t.approvedAt)}` : ""}
                          {t.source === "audit" && t.ref ? <>{t.approvedBy ? " · " : ""}<Link href={`/p/${p.id}/audit/check/${t.ref}`}>Xem toàn bộ trang bị ảnh hưởng</Link></> : null}
                        </span>
                        <span className="nowrap"><Actions pid={p.id} rec={t} /></span>
                      </div>
                    </details>
                  ))}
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
                      <td>{t.title}</td><td><StatusBadge status={t.status} /></td>
                      <td className="nowrap"><Actions pid={p.id} rec={t} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}

      <details className="card mt">
        <summary><strong>Thêm việc thủ công</strong></summary>
        <form action={addTask} className="mt-s">
          <input type="hidden" name="projectId" value={p.id} />
          <div className="grid grid-4">
            <div className="field" style={{ gridColumn: "span 2" }}><label>Tên việc</label><input name="title" required /></div>
            <div className="field"><label>Mảng</label><select name="pillar">{Object.entries(PILLAR_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div className="field"><label>Công sức</label><select name="effort" defaultValue="M"><option value="S">Nhỏ</option><option value="M">Vừa</option><option value="L">Lớn</option></select></div>
          </div>
          <div className="grid grid-4">
            <div className="field" style={{ gridColumn: "span 3" }}><label>Cách làm</label><input name="description" /></div>
            <div className="field"><label>Tác động (1 đến 100)</label><input type="number" name="impact" defaultValue={20} /></div>
          </div>
          <SubmitButton>Thêm</SubmitButton>
        </form>
      </details>
    </>
  );
}
