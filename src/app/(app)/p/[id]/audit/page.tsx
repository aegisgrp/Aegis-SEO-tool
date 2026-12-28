import Link from "next/link";
import { getProject } from "@/lib/projects";
import { listRuns, getRunPair, checkResults, runDiff } from "@/lib/audit-data";
import { CHECK_MAP } from "@/lib/checks/registry";
import { GROUPS, type Group } from "@/lib/checks/types";
import { scoreBand } from "@/lib/checks/engine";
import { PageHead, Card, Stat, Bar, Badge, ScoreBadge, SeverityBadge, StatusBadge, Empty, fmtDate, fmtNum } from "@/components/ui";
import { JobList } from "@/components/JobList";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SubmitButton } from "@/components/SubmitButton";
import { runAudit } from "../../../actions";

const SEV_ORDER = { error: 0, warning: 1, notice: 2 } as const;

export default async function AuditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ run?: string; group?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const p = await getProject(id);
  const runs = await listRuns(p.id);
  const { run, prev } = await getRunPair(p.id, sp.run ? Number(sp.run) : null);
  const active = runs.some((r) => r.status === "queued" || r.status === "running");
  const results = checkResults(run);
  const diff = run && prev ? await runDiff(run.id, prev.id) : [];
  const groupFilter = sp.group as Group | undefined;

  const triggered = results
    .filter((r) => r.triggered && CHECK_MAP.get(r.id))
    .map((r) => ({ r, c: CHECK_MAP.get(r.id)! }))
    .filter((x) => !groupFilter || x.c.group === groupFilter)
    .sort((a, b) => SEV_ORDER[a.c.severity] - SEV_ORDER[b.c.severity] || b.r.affectedValue - a.r.affectedValue);
  const notRun = results.filter((r) => !r.ran).map((r) => CHECK_MAP.get(r.id)!).filter(Boolean);
  const score = run?.score == null ? null : Number(run.score);
  const band = scoreBand(score);
  const s = run?.summary ?? {};

  return (
    <>
      <AutoRefresh active={active} />
      <PageHead
        title="Site Audit"
        sub={`${p.domain} · tối đa ${p.max_pages} trang · ${p.device === "desktop" ? "desktop" : "mobile"}`}
        actions={
          <>
            {run && <Link className="btn" href={`/p/${p.id}/audit/pages?run=${run.id}`}>Danh sách trang</Link>}
            {run && <a className="btn" href={`/p/${p.id}/audit/export?run=${run.id}`}>Xuất CSV</a>}
            <form action={runAudit} className="inline-form">
              <input type="hidden" name="projectId" value={p.id} />
              <SubmitButton pendingText="Đang xếp hàng...">Quét lại</SubmitButton>
            </form>
          </>
        }
      />

      {!run ? (
        <Card>
          <Empty>{active ? "Audit đang chạy, trang sẽ tự cập nhật." : "Chưa có lần quét nào. Bấm Quét lại để bắt đầu."}</Empty>
          <JobList projectId={p.id} types={["audit.run"]} />
        </Card>
      ) : (
        <div className="stack">
          {run.status === "failed" && <div className="notice bad">Lần quét lỗi: {run.error}</div>}
          {(run.blockers?.length ?? 0) > 0 && (
            <div className="notice bad">
              <strong>Lỗi chặn:</strong> {run.blockers!.map((b) => CHECK_MAP.get(b)?.title).join("; ")}. Điểm tổng bị giới hạn tối đa 60 cho tới khi sửa.
            </div>
          )}
          {s.js_shell && !run.rendered && <div className="notice warn">Site có vẻ dựng bằng JavaScript nhưng lần quét này chưa render. Cài Playwright và đặt Render JavaScript = Tự phát hiện để kết quả đầy đủ.</div>}
          {s.truncated && <div className="notice">Đã chạm giới hạn {run.pages_crawled} trang, còn trang chưa quét. Tăng "Số trang crawl tối đa" trong Cài đặt nếu cần.</div>}
          {s.psi_errors?.length > 0 && <div className="notice warn">PageSpeed Insights không chạy: {s.psi_errors[0]}. Kiểm tra kết nối Google hoặc PAGESPEED_API_KEY ở trang Kết nối dữ liệu.</div>}
          {s.title_serp?.notes?.length > 0 && <div className="notice warn">So title với kết quả tìm kiếm chưa đầy đủ ({s.title_serp.checked} trang đã so): {s.title_serp.notes[0]}</div>}

          <div className="grid grid-4">
            <div className="card stat">
              <div className="label">Điểm sức khỏe</div>
              <div className={`score-big ${band.tone}`}>{score === null ? "–" : fmtNum(score)}</div>
              <div className="hint">{band.label}{prev?.score != null && score !== null && <> · lần trước {fmtNum(prev.score)} ({score - Number(prev.score) >= 0 ? "+" : ""}{fmtNum(score - Number(prev.score), 1)})</>}</div>
            </div>
            <Stat label="Độ phủ chấm điểm" value={`${fmtNum(run.coverage)}%`} hint={notRun.length ? `${notRun.length} check thiếu nguồn dữ liệu` : "Đủ nguồn dữ liệu"} />
            <Stat label="Trang đã quét" value={fmtNum(run.pages_crawled)} hint={`${fmtNum(s.indexable)} trang indexable · sitemap ${fmtNum(s.sitemap?.urls)} URL`} />
            <Stat label="Vấn đề" value={<span>{s.counts?.error ?? 0} <span className="small faint">lỗi</span> · {s.counts?.warning ?? 0} <span className="small faint">cảnh báo</span></span>} hint={`${s.counts?.notice ?? 0} lưu ý · quét ${fmtDate(run.finished_at ?? run.started_at, true)}`} />
          </div>

          {s.ai && (
            <Card title="Tóm tắt (AI viết, dựa trên số liệu audit)">
              <p>{s.ai.summary}</p>
              <ol>{s.ai.priorities.map((x: string, i: number) => <li key={i}>{x}</li>)}</ol>
            </Card>
          )}

          <Card title="Điểm theo nhóm" actions={groupFilter && <Link className="btn sm" href={`/p/${p.id}/audit?run=${run.id}`}>Bỏ lọc</Link>}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Nhóm</th><th className="num">Trọng số</th><th style={{ width: "35%" }}>Điểm</th><th className="num">Check đã chạy</th><th></th></tr></thead>
                <tbody>
                  {(Object.keys(GROUPS) as Group[]).map((g) => {
                    const gs = run.group_scores?.[g];
                    return (
                      <tr key={g}>
                        <td><Link href={`/p/${p.id}/audit?run=${run.id}&group=${g}`}>{GROUPS[g].label}</Link></td>
                        <td className="num">{GROUPS[g].weight}</td>
                        <td>
                          <div className="row" style={{ flexWrap: "nowrap" }}>
                            <div style={{ flex: 1 }}><Bar value={gs?.score ?? null} /></div>
                            <span className="nowrap" style={{ width: 40, textAlign: "right" }}>{gs?.score == null ? "–" : fmtNum(gs.score)}</span>
                          </div>
                        </td>
                        <td className="num">{gs ? `${gs.checksRun}/${gs.checksTotal}` : "–"}</td>
                        <td>{gs?.blocker && <Badge tone="bad">Lỗi chặn</Badge>} {gs?.partial && <Badge>Chấm một phần</Badge>} {gs?.score == null && <Badge>Chưa chấm</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title={`Vấn đề phát hiện${groupFilter ? `: ${GROUPS[groupFilter].label}` : ""}`}>
            {triggered.length === 0 ? (
              <Empty>Không có vấn đề nào{groupFilter ? " trong nhóm này" : ""}.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Mức</th><th>Vấn đề</th><th>Nhóm</th><th className="num">Trang dính</th><th className="num">Tỷ lệ (theo giá trị trang)</th><th>Công sức</th></tr></thead>
                  <tbody>
                    {triggered.map(({ r, c }) => (
                      <tr key={c.id}>
                        <td><SeverityBadge severity={c.severity} /> {c.blocker && <Badge tone="bad">Chặn</Badge>}</td>
                        <td><Link href={`/p/${p.id}/audit/check/${c.id}?run=${run.id}`}>{c.title}</Link></td>
                        <td className="small muted">{GROUPS[c.group].label}</td>
                        <td className="num">{c.scope === "site" && r.affected <= 1 && r.applicable <= 1 ? "toàn site" : fmtNum(r.affected)}</td>
                        <td className="num">{fmtNum(r.ratio * 100, 1)}%</td>
                        <td>{c.effort}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {notRun.length > 0 && (
              <details className="mt small">
                <summary className="muted">{notRun.length} check chưa chạy vì thiếu nguồn dữ liệu</summary>
                <ul>{notRun.map((c) => <li key={c.id}>{c.title} <span className="faint">(cần {({ gsc: "Search Console", psi: "PageSpeed", ga4: "GA4", backlinks: "dữ liệu backlink", keywords: "bộ từ khóa đã gom cụm", serp: "DataForSEO, kèm AI hoặc từ khóa đã duyệt có trang đích" } as const)[c.needs!]})</span></li>)}</ul>
              </details>
            )}
          </Card>

          {prev && (
            <Card title={`So với lần quét #${prev.id} (${fmtDate(prev.finished_at, true)})`}>
              {diff.length === 0 ? (
                <p className="muted">Không có thay đổi về lỗi và cảnh báo.</p>
              ) : (
                <table>
                  <thead><tr><th>Vấn đề</th><th className="num">Mới xuất hiện</th><th className="num">Đã sửa</th></tr></thead>
                  <tbody>
                    {diff.map((d) => (
                      <tr key={d.check_id}>
                        <td><Link href={`/p/${p.id}/audit/check/${d.check_id}?run=${run.id}`}>{d.check!.title}</Link></td>
                        <td className="num" style={{ color: d.new ? "var(--bad)" : undefined }}>{d.new || "–"}</td>
                        <td className="num" style={{ color: d.fixed ? "var(--good)" : undefined }}>{d.fixed || "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}

          <div className="grid grid-2">
            <Card title="Các lần quét">
              <table>
                <thead><tr><th>#</th><th>Thời gian</th><th>Trạng thái</th><th className="num">Trang</th><th>Điểm</th></tr></thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id} style={r.id === run.id ? { background: "#f4f2ee" } : undefined}>
                      <td><Link href={`/p/${p.id}/audit?run=${r.id}`}>#{r.id}</Link></td>
                      <td className="small">{fmtDate(r.started_at, true)}</td>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="num">{r.pages_crawled}</td>
                      <td>{r.status === "done" ? <ScoreBadge score={r.score} /> : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card title="Job audit">
              <JobList projectId={p.id} types={["audit.run"]} limit={6} />
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
