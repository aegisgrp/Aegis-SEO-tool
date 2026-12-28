import Link from "next/link";
import { explainJobError } from "@/lib/job-errors";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { env } from "@/lib/env";
import { getProject } from "@/lib/projects";
import { getAgency } from "@/lib/settings";
import { PageHead, Card, Badge, fmtDate, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CopyButton } from "@/components/CopyButton";
import { loadItems } from "@/lib/approval/store";
import { clientMessage, contentRowsPreview, lockBlockers, readSettings, tagWarnings, TITLE_MAX, META_MAX, META_MIN } from "@/lib/approval/logic";
import { DECISION_LABEL, ROUND_STATUS, type ApprovalItem, type Decision, type VerifyResult } from "@/lib/approval/types";
import {
  addItem, aiReviseItem, auditAgain, deleteRound, rebuildRound, lockRound, markRevised, reexport, removeItem, revokeLink, saveRoundSettings, sendRound, staffDecide, unlockRound, updateItem, verifyRound,
} from "../actions";

const TONE: Record<Decision, "good" | "warn" | "bad"> = { approve: "good", revise: "warn", reject: "bad" };

function Hidden({ pid, rid, itemId }: { pid: number; rid: number; itemId?: number }) {
  return (
    <>
      <input type="hidden" name="pid" value={pid} />
      <input type="hidden" name="rid" value={rid} />
      {itemId != null && <input type="hidden" name="itemId" value={itemId} />}
    </>
  );
}

function DecisionBadge({ it }: { it: ApprovalItem }) {
  if (!it.decision) return <Badge>Chưa chọn</Badge>;
  return (
    <Badge tone={TONE[it.decision]}>
      {it.revised_at ? "Đã sửa theo góp ý" : DECISION_LABEL[it.decision]}
      {it.decided_by && it.decided_by !== "client" ? " (ghi thay)" : ""}
    </Badge>
  );
}

function ItemBody({ it }: { it: ApprovalItem }) {
  const b = it.body;
  return (
    <div className="small">
      {b.why && <p className="muted" style={{ margin: "4px 0" }}>{b.why}</p>}
      {b.text && <p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{b.text}</p>}
      {b.steps?.length ? <ol style={{ margin: "4px 0", paddingLeft: 18 }}>{b.steps.map((s, i) => <li key={i}>{s}</li>)}</ol> : null}
      {b.pages?.length ? <details><summary>{b.pages.length} trang</summary><ul>{b.pages.map((x) => <li key={x.url}>{shortUrl(x.url)}{x.detail ? `: ${x.detail}` : ""}</li>)}</ul></details> : null}
      {b.list?.length ? <ul style={{ margin: "4px 0" }}>{b.list.map((x) => <li key={x.title}>{x.title}</li>)}</ul> : null}
      {it.kind === "topic" && (
        <div>
          <div><span className="faint">Từ khóa chính:</span> {b.mainKeyword}{b.volume ? ` (${Number(b.volume).toLocaleString("vi-VN")}/tháng)` : ""} · <span className="faint">Phụ:</span> {b.subKeywords?.join(", ") || "–"}</div>
          <div><span className="faint">Tiêu đề SEO:</span> {b.seoTitle} <span className="faint">({b.seoTitle?.length ?? 0} ký tự)</span></div>
          <div><span className="faint">Mô tả:</span> {b.meta || "–"} <span className="faint">({b.meta?.length ?? 0} ký tự)</span></div>
          <div><span className="faint">Lĩnh vực:</span> {b.pillar || "–"} · <span className="faint">Dạng bài:</span> {b.format || "–"}{b.angle ? <> · <span className="faint">Hướng viết:</span> {b.angle}</> : null}</div>
        </div>
      )}
    </div>
  );
}

function EditForm({ pid, rid, it }: { pid: number; rid: number; it: ApprovalItem }) {
  const b = it.body;
  return (
    <form action={updateItem} className="stack mt-s">
      <Hidden pid={pid} rid={rid} itemId={it.id} />
      <div className="field"><label>{it.kind === "topic" ? "Chủ đề (tên bài)" : "Tên việc"}</label><input name="title" defaultValue={it.title} maxLength={240} /></div>
      {it.kind === "topic" ? (
        <>
          <div className="grid grid-2">
            <div className="field"><label>Từ khóa chính</label><input name="mainKeyword" defaultValue={b.mainKeyword} /></div>
            <div className="field"><label>Từ khóa phụ (cách nhau dấu phẩy)</label><input name="subKeywords" defaultValue={b.subKeywords?.join(", ")} /></div>
          </div>
          <div className="field"><label>Tiêu đề SEO (tối đa {TITLE_MAX} ký tự)</label><input name="seoTitle" defaultValue={b.seoTitle} maxLength={200} /></div>
          <div className="field"><label>Mô tả SEO ({META_MIN} đến {META_MAX} ký tự)</label><textarea name="meta" defaultValue={b.meta} style={{ minHeight: 60 }} /></div>
          <div className="grid grid-3">
            <div className="field"><label>Lĩnh vực (Content Pillar)</label><input name="pillar" defaultValue={b.pillar} /></div>
            <div className="field"><label>Dạng bài</label><input name="format" defaultValue={b.format} /></div>
            <div className="field"><label>Hướng viết</label><input name="angle" defaultValue={b.angle} /></div>
          </div>
        </>
      ) : it.kind === "custom" || it.kind === "fix" ? (
        <div className="field"><label>Mô tả thêm cho dev (không bắt buộc)</label><textarea name="text" defaultValue={b.text} style={{ minHeight: 60 }} /></div>
      ) : null}
      {it.kind === "tags" && b.rows?.length ? (
        <div className="table-wrap">
          <table className="compact">
            <thead><tr><th style={{ width: "22%" }}>Trang và câu người dùng tìm</th><th>Tiêu đề mới (tối đa {TITLE_MAX})</th><th>Mô tả mới ({META_MIN} đến {META_MAX})</th></tr></thead>
            <tbody>
              {b.rows.map((r) => {
                const w = tagWarnings(r.title, r.meta);
                return (
                  <tr key={r.url}>
                    <td className="small"><a href={r.url} target="_blank" rel="noreferrer">{shortUrl(r.url)}</a>{r.query ? <div className="faint">Tìm: {r.query}</div> : null}<div className="faint">Cũ: {r.oldTitle ?? "–"}</div>{w.length ? <div style={{ color: "var(--warn)" }}>{w.join("; ")}</div> : null}</td>
                    <td><textarea name="rowTitle" defaultValue={r.title} style={{ minHeight: 54, width: "100%" }} /></td>
                    <td><textarea name="rowMeta" defaultValue={r.meta} style={{ minHeight: 54, width: "100%" }} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <div><SubmitButton className="btn sm" pendingText="Đang lưu...">Lưu nội dung</SubmitButton></div>
    </form>
  );
}

function ItemCard({ pid, rid, it, n, editable, busy }: { pid: number; rid: number; it: ApprovalItem; n: number; editable: boolean; busy?: boolean }) {
  const warn = it.kind === "tags" ? (it.body.rows ?? []).filter((r) => tagWarnings(r.title, r.meta).length).length : it.kind === "topic" ? tagWarnings(it.body.seoTitle ?? "", it.body.meta ?? "").length : 0;
  return (
    <details className="rec" id={`item-${it.id}`} open={it.decision === "revise"}>
      <summary>
        <div style={{ flex: 1 }}>
          <strong>{n}. {it.title}</strong>
          {it.comment && <div className="small" style={{ color: "var(--warn)" }}>Khách góp ý: {it.comment}</div>}
        </div>
        <div className="row" style={{ flex: "none" }}>
          {warn ? <Badge tone="warn">{it.kind === "tags" ? `${warn} dòng cần xem` : "cần xem độ dài"}</Badge> : null}
          {it.body.severity && <Badge>{it.body.severity}</Badge>}
          <DecisionBadge it={it} />
        </div>
      </summary>
      <div style={{ padding: "6px 0 4px 24px" }}>
        <ItemBody it={it} />
        {editable && (
          <>
            {it.decision === "revise" && (
              <div className="notice warn mt-s">
                Khách cần sửa: {it.comment || "(không ghi góp ý)"}. Sửa nội dung theo góp ý (tự sửa ở "Sửa nội dung"{it.kind === "topic" ? ", hoặc bấm AI viết lại" : ""}), xem lại, rồi bấm "Đã sửa, đưa vào file". Khách không phải duyệt lại.
                {(it.body as any).aiRevisedFrom && <div className="small mt-s">AI đã viết lại từ chủ đề cũ: {(it.body as any).aiRevisedFrom}. Đọc lại tên bài, từ khóa, tiêu đề và mô tả bên trên.</div>}
                <div className="row mt-s">
                  {it.kind === "topic" && it.comment && (busy ? <span className="small">AI đang viết lại...</span> : <form action={aiReviseItem} className="inline-form"><Hidden pid={pid} rid={rid} itemId={it.id} /><SubmitButton className="btn sm">AI viết lại theo góp ý</SubmitButton></form>)}
                  <form action={markRevised} className="inline-form"><Hidden pid={pid} rid={rid} itemId={it.id} /><SubmitButton className="btn sm primary">Đã sửa, đưa vào file</SubmitButton></form>
                </div>
              </div>
            )}
            <form action={staffDecide} className="row mt-s">
              <Hidden pid={pid} rid={rid} itemId={it.id} />
              <span className="small faint">Ghi thay khách:</span>
              <select name="decision" defaultValue={it.decision ?? ""} style={{ maxWidth: 140 }}>
                <option value="">Chưa chọn</option>
                <option value="approve">Duyệt</option>
                <option value="revise">Cần sửa</option>
                <option value="reject">Bỏ</option>
              </select>
              <input name="comment" defaultValue={it.comment ?? ""} placeholder="Góp ý của khách" style={{ flex: 1, minWidth: 200 }} />
              <SubmitButton className="btn sm">Lưu</SubmitButton>
            </form>
            <details className="mt-s">
              <summary className="small">Sửa nội dung</summary>
              <EditForm pid={pid} rid={rid} it={it} />
              <form action={removeItem} className="mt-s"><Hidden pid={pid} rid={rid} itemId={it.id} /><SubmitButton className="btn sm danger" confirm="Xóa mục này khỏi đợt duyệt?">Xóa mục</SubmitButton></form>
            </details>
          </>
        )}
      </div>
    </details>
  );
}

function AddForm({ pid, rid, section }: { pid: number; rid: number; section: "web" | "content" }) {
  return (
    <details className="mt">
      <summary className="small">{section === "web" ? "Thêm việc sửa web bằng tay (ví dụ: thêm nút Zalo, đo sự kiện GA4)" : "Thêm chủ đề bằng tay"}</summary>
      <form action={addItem} className="stack mt-s">
        <Hidden pid={pid} rid={rid} />
        <input type="hidden" name="section" value={section} />
        <div className="field"><label>{section === "web" ? "Tên việc" : "Chủ đề (tên bài)"}</label><input name="title" required maxLength={240} /></div>
        {section === "web" ? (
          <div className="field"><label>Mô tả cho khách và dev</label><textarea name="text" /></div>
        ) : (
          <div className="grid grid-2">
            <div className="field"><label>Từ khóa chính</label><input name="mainKeyword" /></div>
            <div className="field"><label>Từ khóa phụ (cách nhau dấu phẩy)</label><input name="subKeywords" /></div>
            <div className="field"><label>Tiêu đề SEO</label><input name="seoTitle" maxLength={200} /></div>
            <div className="field"><label>Lĩnh vực</label><input name="pillar" /></div>
          </div>
        )}
        <div><SubmitButton className="btn sm">Thêm</SubmitButton></div>
      </form>
    </details>
  );
}

export default async function RoundPage({ params, searchParams }: { params: Promise<{ id: string; rid: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const { id, rid: ridRaw } = await params;
  const sp = await searchParams;
  const p = await getProject(id);
  if (!/^\d+$/.test(ridRaw)) notFound();
  const rid = Number(ridRaw);
  const [r] = await sql`select * from approval_rounds where id = ${rid} and project_id = ${p.id}`;
  if (!r) notFound();
  const items = await loadItems(rid);
  const s = readSettings(r.settings);
  const [job] = await sql`select type, progress from jobs where type in ('approval.build','approval.export','approval.verify') and project_id = ${p.id} and status in ('queued','running') order by id desc limit 1`;
  const [audit] = await sql`select status from jobs where type = 'audit.run' and project_id = ${p.id} and status in ('queued','running') limit 1`;
  const revising = new Set((await sql`select (payload->>'itemId')::int as id from jobs where type = 'approval.revise' and project_id = ${p.id} and status in ('queued','running') and (payload->>'roundId')::int = ${rid}`).map((j) => j.id as number));
  const files = new Set((await sql`select kind from approval_files where round_id = ${rid}`).map((f) => f.kind as string));
  const agency = await getAgency();
  const brand = p.brand_name || p.name.replace(/\s*\(.*\)$/, "");
  const web = items.filter((i) => i.section === "web");
  const content = items.filter((i) => i.section === "content");
  const editable = r.status === "draft" || r.status === "sent";
  const blockers = lockBlockers(items);
  const link = r.share_token ? `${env.appUrl.replace(/\/$/, "")}/duyet/${r.share_token}` : null;
  const verify = r.verify as VerifyResult | null;
  const base = `/p/${p.id}/approval/${rid}`;
  const st = ROUND_STATUS[r.status] ?? { label: r.status };
  const answered = items.filter((i) => i.decision).length;
  const preview = contentRowsPreview(items, s);

  return (
    <>
      <PageHead
        title={<>#{r.id} {r.title} <Badge tone={st.tone}>{st.label}</Badge></>}
        crumbs={[{ href: `/p/${p.id}/approval`, label: "Duyệt và bàn giao" }]}
        sub={`Tạo ${fmtDate(r.created_at, true)}${r.created_by ? ` bởi ${r.created_by}` : ""}. ${web.length} việc sửa web, ${content.length} chủ đề bài mới.`}
        actions={<form action={deleteRound} className="inline-form"><Hidden pid={p.id} rid={rid} /><SubmitButton className="btn" confirm="Xóa đợt duyệt này? Link gửi khách sẽ không mở được nữa.">Xóa</SubmitButton></form>}
      />
      <AutoRefresh active={Boolean(job) || revising.size > 0 || r.status === "queued" || r.export_status === "queued"} />
      {sp.err === "locked" && <div className="notice bad mb">Đợt đã chốt nên không sửa được. Bấm "Mở lại" ở mục Chốt nếu cần sửa.</div>}
      {sp.err === "blockers" && <div className="notice bad mb">Chưa chốt được: {blockers.join(" ")}</div>}
      {sp.err === "title" && <div className="notice bad mb">Nhập tên việc hoặc chủ đề.</div>}
      {sp.saved && <div className="notice good mb">Đã lưu.</div>}
      {r.status === "queued" && <div className="notice mb">Đang soạn: {job?.progress ?? "đang chờ tới lượt"}. Trang tự cập nhật khi xong, thường mất 3 đến 10 phút.</div>}
      {sp.err === "busy" && <div className="notice warn mb">Đang soạn một đợt khác, chờ xong rồi thử lại.</div>}
      {r.status === "failed" && (
        <div className="notice bad mb">
          Không soạn được: {explainJobError(r.error, `/p/${p.id}`).text}
          <form action={rebuildRound} className="mt-s"><Hidden pid={p.id} rid={rid} /><SubmitButton className="btn sm">Soạn lại</SubmitButton></form>
        </div>
      )}
      {(r.warnings ?? []).length > 0 && r.status !== "queued" && (
        <details className="notice warn mb"><summary>{r.warnings.length} lưu ý khi soạn</summary><ul className="small">{r.warnings.map((w: string, i: number) => <li key={i}>{w}</li>)}</ul></details>
      )}

      {r.status !== "queued" && r.status !== "failed" && (
        <>
          <Card title="1. Gửi khách duyệt" className="mb">
            <div id="send" />
            {!link ? (
              <form action={sendRound} className="row">
                <Hidden pid={p.id} rid={rid} />
                <p className="small muted" style={{ margin: 0, flex: 1 }}>Xem lại các mục bên dưới, sửa nếu cần, rồi tạo link. Khách mở link không cần đăng nhập.</p>
                <SubmitButton>Tạo link duyệt</SubmitButton>
              </form>
            ) : null}
            {!link && r.status === "draft" ? (
              <form action={rebuildRound} className="mt-s"><Hidden pid={p.id} rid={rid} /><SubmitButton className="btn sm" confirm="Soạn lại từ đầu theo dữ liệu mới nhất? Mọi chỉnh sửa trong đợt này sẽ mất.">Soạn lại theo dữ liệu mới</SubmitButton></form>
            ) : null}
            {link && (
              <div className="stack">
                <div className="row">
                  <code className="small" style={{ wordBreak: "break-all" }}>{link}</code>
                  <CopyButton text={link} label="Sao chép link" />
                  <a className="btn sm" href={link} target="_blank" rel="noreferrer">Mở như khách</a>
                </div>
                <div className="field">
                  <label>Tin nhắn mẫu gửi khách (Zalo, email)</label>
                  <textarea readOnly value={clientMessage(brand, link, { web: web.length, content: content.length }, agency.name || "Aegis")} style={{ minHeight: 140 }} />
                  <div className="mt-s"><CopyButton text={clientMessage(brand, link, { web: web.length, content: content.length }, agency.name || "Aegis")} label="Sao chép tin nhắn" /></div>
                </div>
                <p className="small">
                  Khách đã trả lời {answered}/{items.length} mục.
                  {r.client_submitted_at ? ` Khách bấm "Gửi phản hồi" lúc ${fmtDate(r.client_submitted_at, true)}${r.client_name ? ` (${r.client_name})` : ""}.` : " Khách chưa bấm Gửi phản hồi."}
                </p>
                {r.status !== "locked" && <form action={revokeLink}><Hidden pid={p.id} rid={rid} /><SubmitButton className="btn sm" confirm="Thu hồi link? Khách sẽ không mở được link cũ.">Thu hồi link</SubmitButton></form>}
              </div>
            )}
          </Card>

          <Card title={`2. Sửa các trang đang có (${web.length})`} className="mb">
            <p className="small muted" style={{ marginTop: -6 }}>Chỉ sửa trang đang có, không cần nội dung mới. Mục được duyệt vào file Word cho dev.</p>
            <div className="rec-list">{web.map((it, n) => <ItemCard key={it.id} pid={p.id} rid={rid} it={it} n={n + 1} editable={editable} />)}</div>
            {editable && <AddForm pid={p.id} rid={rid} section="web" />}
          </Card>

          <Card title={`3. Chủ đề bài viết mới (${content.length})`} className="mb">
            <p className="small muted" style={{ marginTop: -6 }}>Aegis đưa chủ đề và từ khóa, khách viết bài. Mục được duyệt vào file Excel cho content, xếp ngày theo {s.postsPerWeek} bài mỗi tuần từ {s.startDate ? s.startDate.split("-").reverse().join("/") : "(chưa đặt ngày)"}.</p>
            <div className="rec-list">{content.map((it, n) => <ItemCard key={it.id} pid={p.id} rid={rid} it={it} n={n + 1} editable={editable} busy={revising.has(it.id)} />)}</div>
            {editable && <AddForm pid={p.id} rid={rid} section="content" />}
            <details className="mt">
              <summary className="small">Cài đặt lịch đăng và tên đợt</summary>
              <form action={saveRoundSettings} className="stack mt-s">
                <Hidden pid={p.id} rid={rid} />
                <div className="grid grid-2">
                  <div className="field"><label>Tên đợt</label><input name="title" defaultValue={r.title} maxLength={160} /></div>
                  <div className="field"><label>Kênh đăng (cột Platform)</label><input name="platform" defaultValue={s.platform} /></div>
                </div>
                <div className="grid grid-3">
                  <div className="field"><label>Số bài mỗi tuần</label><input name="postsPerWeek" type="number" min={1} max={7} defaultValue={s.postsPerWeek} /></div>
                  <div className="field"><label>Số tuần</label><input name="weeks" type="number" min={1} max={26} defaultValue={s.weeks} /></div>
                  <div className="field"><label>Ngày đăng bài đầu tiên</label><input name="startDate" type="date" defaultValue={s.startDate} /></div>
                </div>
                <div><SubmitButton className="btn sm">Lưu cài đặt</SubmitButton>{r.status === "locked" && <span className="small faint" style={{ marginLeft: 8 }}>Đợt đã chốt: lưu xong app xuất lại file.</span>}</div>
              </form>
            </details>
          </Card>

          <Card title="4. Chốt và xuất file" className="mb">
            <div id="lock" />
            {r.status !== "locked" ? (
              <>
                {blockers.length ? <ul className="small" style={{ color: "var(--warn)" }}>{blockers.map((b) => <li key={b}>{b}</li>)}</ul> : <p className="small">Mọi mục đã có quyết định. Chốt xong không sửa được nữa (trừ khi bấm Mở lại), link khách chỉ còn để xem.</p>}
                <form action={lockRound}><Hidden pid={p.id} rid={rid} /><SubmitButton confirm="Chốt đợt duyệt và xuất file?">Chốt và xuất 2 file</SubmitButton></form>
              </>
            ) : (
              <div className="stack">
                <p className="small">Chốt ngày {fmtDate(r.locked_at, true)}{r.locked_by ? ` bởi ${r.locked_by}` : ""}. {preview.count} bài vào file content, {web.filter((i) => i.decision === "approve").length} việc vào file dev.</p>
                {r.export_status === "queued" ? <div className="notice">Đang xuất file: {job?.type === "approval.export" ? job.progress : "đang chờ tới lượt"}.</div>
                  : r.export_status === "failed" ? <div className="notice bad">Không xuất được: {explainJobError(r.export_error, `/p/${p.id}`).text}</div>
                  : (
                    <div className="row">
                      {files.has("content_xlsx") && <a className="btn primary" href={`${base}/file/content_xlsx`}>File content (Excel)</a>}
                      {files.has("dev_docx") && <a className="btn primary" href={`${base}/file/dev_docx`}>File dev (Word)</a>}
                      <span className="small faint">Gửi file Excel cho team content, file Word cho dev. Không gửi file content cho dev.</span>
                    </div>
                  )}
                {preview.count > 0 && !preview.dated && <div className="notice warn">Chưa đặt ngày đăng bài đầu tiên nên cột Date trong file content để trống. Đặt ở "Cài đặt lịch đăng" (mục 3).</div>}
                <div className="row">
                  <form action={reexport} className="inline-form"><Hidden pid={p.id} rid={rid} /><SubmitButton className="btn sm">Xuất lại file</SubmitButton></form>
                  <form action={unlockRound} className="inline-form"><Hidden pid={p.id} rid={rid} /><SubmitButton className="btn sm" confirm="Mở lại để sửa? File đã xuất sẽ bị xóa, chốt lại thì xuất file mới.">Mở lại</SubmitButton></form>
                </div>
              </div>
            )}
          </Card>

          {r.status === "locked" && (
            <Card title="5. Nghiệm thu sau khi dev báo xong">
              <div id="verify" />
              <p className="small muted" style={{ marginTop: -6 }}>App mở lại từng trang trong bảng tiêu đề và mô tả, so với file dev. Các việc khác so với lần quét website chạy sau ngày chốt.</p>
              <div className="row mb">
                <form action={verifyRound} className="inline-form"><Hidden pid={p.id} rid={rid} /><SubmitButton className="btn primary">Kiểm tra website</SubmitButton></form>
                <form action={auditAgain} className="inline-form"><Hidden pid={p.id} rid={rid} /><SubmitButton className="btn">{audit ? "Đang quét website..." : "Quét lại website"}</SubmitButton></form>
                {job?.type === "approval.verify" && <span className="small">{job.progress ?? "Đang chờ tới lượt"}</span>}
              </div>
              {verify && (
                <>
                  <p className="small">Kiểm lúc {fmtDate(verify.at, true)}. Tiêu đề và mô tả: <strong>{verify.rows.filter((x) => x.ok).length}/{verify.rows.length}</strong> trang khớp file dev.</p>
                  {verify.rows.some((x) => !x.ok) && (
                    <div className="table-wrap mb">
                      <table className="compact">
                        <thead><tr><th>Trang</th><th>Trên web</th><th>Trong file dev</th></tr></thead>
                        <tbody>
                          {verify.rows.filter((x) => !x.ok).map((x) => (
                            <tr key={x.url}>
                              <td className="small"><a href={x.url} target="_blank" rel="noreferrer">{shortUrl(x.url)}</a>{x.status !== 200 ? <div style={{ color: "var(--bad)" }}>Trả mã {x.status || "lỗi"}</div> : null}</td>
                              <td className="small">{!x.title.ok && <div><span className="faint">Tiêu đề:</span> {x.title.got ?? "–"}</div>}{!x.meta.ok && <div><span className="faint">Mô tả:</span> {x.meta.got ?? "–"}</div>}</td>
                              <td className="small">{!x.title.ok && <div>{x.title.want}</div>}{!x.meta.ok && <div>{x.meta.want}</div>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {verify.items.length > 0 && (
                    <table className="compact">
                      <thead><tr><th>Việc</th><th>Kết quả</th></tr></thead>
                      <tbody>
                        {verify.items.map((x) => (
                          <tr key={x.itemId}><td className="small">{x.title}</td><td className="small"><Badge tone={x.state === "ok" ? "good" : x.state === "open" ? "bad" : undefined}>{x.state === "ok" ? "Đạt" : x.state === "open" ? "Chưa xong" : "Cần kiểm tay"}</Badge> {x.note}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {!verify.auditRunId && <p className="small faint mt-s">Chưa có lần quét website nào sau ngày chốt. Bấm "Quét lại website", chờ xong rồi bấm "Kiểm tra website".</p>}
                </>
              )}
              <p className="small faint mt-s">Việc app không tự kiểm được (sự kiện GA4, trường bắt buộc trong trang quản trị, tốc độ trên PageSpeed) thì kiểm tay. Xem <Link href={`/p/${p.id}/google`}>Google</Link> để xem sự kiện GA4.</p>
            </Card>
          )}
        </>
      )}
    </>
  );
}
