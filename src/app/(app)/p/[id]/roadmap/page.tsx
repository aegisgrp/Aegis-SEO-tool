import Link from "next/link";
import { getProject } from "@/lib/projects";
import { sql } from "@/lib/db";
import { getRunPair } from "@/lib/audit-data";
import { developmentDirection } from "@/lib/roadmap";
import { currentUser } from "@/lib/session";
import { kpiSnapshot } from "@/lib/kpi";
import { features } from "@/lib/env";
import { hasActiveJob } from "@/lib/jobs";
import { loadRecommendations, PILLAR_LABEL, KIND_LABEL, type Rec } from "@/lib/recommendations";
import { OWNER_LABEL } from "@/lib/checks/guide";
import { PageHead, Card, Badge, StatusBadge, Empty, fmtDate, fmtNum } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { RecDetail, EFFORT_LABEL, impactLabel, impactTone, resultLine } from "@/components/RecDetail";
import { approveTasks, setTaskStatus, addTask, rebuildPhases, writeSteps, findOpportunities } from "./actions";

const NEXT: Record<string, { to: string; label: string; primary?: boolean }[]> = {
  approved: [{ to: "in_progress", label: "Bắt đầu làm", primary: true }, { to: "rejected", label: "Bỏ" }],
  in_progress: [{ to: "done", label: "Đã xong", primary: true }],
  done: [{ to: "in_progress", label: "Mở lại" }],
  rejected: [{ to: "proposed", label: "Khôi phục" }],
};

const PHASE_TITLE: Record<string, string> = { "30": "Tháng đầu (ngày 1 đến 30)", "60": "Tháng thứ hai (ngày 31 đến 60)", "90": "Tháng thứ ba (ngày 61 đến 90)" };

/** Các tab trạng thái của trang: mỗi việc chỉ nằm ở một tab. */
const VIEWS = [
  { key: "proposed", label: "Chờ duyệt", statuses: ["proposed"], empty: "Không còn việc nào chờ duyệt." },
  { key: "doing", label: "Đang làm", statuses: ["approved", "in_progress"], empty: "Chưa có việc nào đã duyệt. Duyệt việc ở tab Chờ duyệt trước." },
  { key: "done", label: "Đã xong", statuses: ["done"], empty: "Chưa có việc nào xong." },
  { key: "rejected", label: "Đã bỏ", statuses: ["rejected"], empty: "Chưa bỏ việc nào." },
] as const;

function Actions({ pid, rec, by }: { pid: number; rec: Rec; by: string }) {
  if (rec.status === "proposed")
    return (
      <>
        <form action={approveTasks} className="inline-form">
          <input type="hidden" name="projectId" value={pid} />
          <input type="hidden" name="task" value={rec.id} />
          <input type="hidden" name="approved_by" value={by} />
          <SubmitButton className="btn sm primary">Duyệt</SubmitButton>
        </form>
        <StatusForm pid={pid} id={rec.id} to="rejected" label="Bỏ" />
      </>
    );
  return <>{NEXT[rec.status]?.map((n) => <StatusForm key={n.to} pid={pid} id={rec.id} to={n.to} label={n.label} primary={n.primary} />)}</>;
}

function StatusForm({ pid, id, to, label, primary }: { pid: number; id: number; to: string; label: string; primary?: boolean }) {
  return (
    <form action={setTaskStatus} className="inline-form">
      <input type="hidden" name="projectId" value={pid} />
      <input type="hidden" name="taskId" value={id} />
      <input type="hidden" name="status" value={to} />
      <SubmitButton className={`btn sm ${primary ? "primary" : ""}`}>{label}</SubmitButton>
    </form>
  );
}

export default async function Roadmap({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pillar?: string; view?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const p = await getProject(id);
  const user = await currentUser();
  const by = user?.name || user?.email || "Lead";
  const { run } = await getRunPair(p.id);
  const kpi = await kpiSnapshot(p.id);
  const direction = developmentDirection(run?.group_scores ?? null, kpi.hasData ? kpi.current.top10Pct : null);
  const all = await loadRecommendations(p.id, { statuses: ["proposed", "approved", "in_progress", "done", "rejected"] });
  const pillar = sp.pillar && PILLAR_LABEL[sp.pillar] ? sp.pillar : null;
  const pillars = Object.entries(PILLAR_LABEL).filter(([k]) => all.some((t) => t.pillar === k));
  const count = (v: (typeof VIEWS)[number]) => all.filter((t) => (v.statuses as readonly string[]).includes(t.status)).length;
  // Mặc định mở tab còn việc cần xử lý: chờ duyệt trước, rồi đang làm
  const view = VIEWS.find((v) => v.key === sp.view) ?? (count(VIEWS[0]) ? VIEWS[0] : VIEWS[1]);
  const tasks = all.filter((t) => (view.statuses as readonly string[]).includes(t.status) && (!pillar || t.pillar === pillar));
  const groups = [
    ...Object.entries(PHASE_TITLE).map(([ph, title]) => ({ title, items: tasks.filter((t) => t.phase === ph) })),
    { title: "Chưa xếp lịch", items: tasks.filter((t) => !t.phase) },
  ].filter((g) => g.items.length);
  const open = all.filter((t) => t.status !== "done" && t.status !== "rejected");
  const generic = open.filter((t) => t.source === "audit" && !t.tailored).length;
  const writing = await hasActiveJob("recommend.steps", p.id);
  // Cơ hội tăng trưởng từ Search Console
  const finding = await hasActiveJob("opportunities.detect", p.id);
  const opps = open.filter((t) => t.source === "opportunity");
  const oppGain = opps.reduce((a, t) => a + (t.estGain ?? 0), 0);
  const [gscData] = await sql`select max(period_end)::text as d from gsc_pages where project_id = ${p.id}`;
  const [comp] = await sql`select count(*)::int as n from competitors where project_id = ${p.id}`;
  const canGsc = features.google && Boolean(p.gsc_property);
  const canGap = features.dataforseo && comp.n > 0;
  const base = `/p/${p.id}/roadmap`;
  const href = (o: { view?: string; pillar?: string | null }) => {
    const s = new URLSearchParams();
    s.set("view", o.view ?? view.key);
    const pl = o.pillar === undefined ? pillar : o.pillar;
    if (pl) s.set("pillar", pl);
    return `${base}?${s}`;
  };

  return (
    <>
      <PageHead
        title="Đề xuất và lộ trình"
        sub="Việc nên làm cho website, tool tự lập từ kết quả quét. Duyệt việc nào làm, bỏ việc nào không làm; bấm vào tên việc để xem lý do, các bước và cách nghiệm thu."
        actions={
          <>
            <Link className="btn" href={`/p/${p.id}/improve`}>File sửa web gửi khách</Link>
            <form action={rebuildPhases} className="inline-form">
              <input type="hidden" name="projectId" value={p.id} />
              <SubmitButton className="btn">Xếp lại lịch làm</SubmitButton>
            </form>
          </>
        }
      />
      <AutoRefresh active={writing || finding} />

      <div className={`notice ${direction.tone === "good" ? "good" : direction.tone === "bad" ? "bad" : "warn"} mb`}>
        <strong>Nên ưu tiên: {direction.title}.</strong> {direction.detail}
      </div>

      {writing ? (
        <div className="notice mb">AI đang viết các bước thực hiện cho từng việc. Trang tự cập nhật khi xong.</div>
      ) : generic > 0 && features.ai ? (
        <form action={writeSteps} className="notice mb row between">
          <input type="hidden" name="projectId" value={p.id} />
          <span>{generic} việc đang dùng hướng dẫn chung. AI có thể viết các bước cụ thể theo nền tảng website của khách.</span>
          <SubmitButton className="btn sm" pendingText="Đang xếp hàng...">Viết các bước chi tiết</SubmitButton>
        </form>
      ) : null}

      {finding ? (
        <div className="notice mb">Đang tìm cơ hội tăng trưởng từ số liệu Search Console. Trang tự cập nhật khi xong.</div>
      ) : canGsc || canGap ? (
        <form action={findOpportunities} className="notice mb row between">
          <input type="hidden" name="projectId" value={p.id} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong>Cơ hội tăng trưởng:</strong>{" "}
            {opps.length > 0
              ? <>{opps.length} cơ hội đang mở{oppGain > 0 ? <>, ước tính thêm khoảng {fmtNum(oppGain)} lượt nhấp mỗi tháng</> : null}.</>
              : gscData?.d ? "chưa thấy cơ hội nào đủ lớn trong số liệu hiện có." : "chưa tìm lần nào."}{" "}
            <span className="small faint">
              Tool tìm từ khóa sắp vào top 3, trang tụt lượt nhấp, trang đứng cao mà ít người bấm và các trang tranh nhau một từ khóa.
              {gscData?.d ? ` Số liệu Search Console đến ngày ${fmtDate(gscData.d)}.` : ""}
            </span>
          </span>
          <span className="row nowrap">
            {canGap && <label className="check small"><input type="checkbox" name="gap" /> So từ khóa với đối thủ (ước tính 0,15 USD)</label>}
            <SubmitButton className="btn sm" pendingText="Đang xếp hàng...">Tìm cơ hội</SubmitButton>
          </span>
        </form>
      ) : (
        <div className="notice mb">
          <strong>Cơ hội tăng trưởng:</strong> cần kết nối Search Console để tool tìm từ khóa sắp vào top 3, trang tụt lượt nhấp và trang ít người bấm.{" "}
          <Link href={`/p/${p.id}/google`}>Kết nối Google</Link>
        </div>
      )}

      <div className="tabs">
        {VIEWS.map((v) => (
          <Link key={v.key} href={href({ view: v.key })} className={view.key === v.key ? "active" : ""}>{v.label} ({count(v)})</Link>
        ))}
      </div>

      <div className="row between mb">
        {pillars.length > 1 ? (
          <div className="chips">
            <span className="small muted">Mảng:</span>
            <Link href={href({ pillar: null })} className={!pillar ? "active" : ""}>Tất cả</Link>
            {pillars.map(([k, v]) => <Link key={k} href={href({ pillar: k })} className={pillar === k ? "active" : ""}>{v}</Link>)}
          </div>
        ) : <span />}
        {view.key === "proposed" && tasks.length > 1 && (
          <form action={approveTasks} className="inline-form">
            <input type="hidden" name="projectId" value={p.id} />
            <input type="hidden" name="approved_by" value={by} />
            {tasks.map((t) => <input key={t.id} type="hidden" name="task" value={t.id} />)}
            <SubmitButton className="btn primary" confirm={`Duyệt cả ${tasks.length} việc đang hiện?`}>Duyệt tất cả {tasks.length} việc</SubmitButton>
          </form>
        )}
      </div>

      {tasks.length === 0 ? (
        <Card><Empty>{all.length ? view.empty : "Chưa có đề xuất. Quét website để tool tự tạo danh sách việc."}</Empty></Card>
      ) : (
        <div className="stack">
          {groups.map((g) => (
            <Card key={g.title} title={`${g.title} (${g.items.length})`}>
              <div className="rec-list">
                {g.items.map((t) => (
                  <div key={t.id} className="rec-item">
                    <details className="rec">
                      <summary>
                        <span className="rec-title">
                          <strong>{t.title}</strong>
                          <span className="rec-tags">
                            {t.kind !== "fix" && <Badge tone="info">{KIND_LABEL[t.kind] ?? t.kind}</Badge>}
                            <Badge>{PILLAR_LABEL[t.pillar] ?? t.pillar}</Badge>
                            <Badge tone={impactTone(t.impact)}>Tác động {impactLabel(t.impact).toLowerCase()}</Badge>
                            <span className="small faint">{OWNER_LABEL[t.owner]} · công sức {(EFFORT_LABEL[t.effort] ?? t.effort).toLowerCase()}</span>
                            {t.status === "in_progress" && <StatusBadge status={t.status} />}
                          </span>
                          {t.status === "done" && resultLine(t) ? <span className="small faint">{resultLine(t)}</span> : null}
                        </span>
                      </summary>
                      <RecDetail rec={t} />
                      <div className="small faint mt-s" style={{ marginLeft: 24 }}>
                        {t.approvedBy ? `Duyệt bởi ${t.approvedBy}, ${fmtDate(t.approvedAt)}` : ""}
                        {t.source === "audit" && t.ref ? <>{t.approvedBy ? " · " : ""}<Link href={`/p/${p.id}/audit/check/${t.ref}`}>Xem toàn bộ trang bị ảnh hưởng</Link></> : null}
                      </div>
                    </details>
                    <span className="rec-actions"><Actions pid={p.id} rec={t} by={by} /></span>
                  </div>
                ))}
              </div>
            </Card>
          ))}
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
