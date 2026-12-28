import Link from "next/link";
import { explainJobError } from "@/lib/job-errors";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { PageHead, Card, Badge, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { buildBlocks, defaultPricing, proposalTitle } from "@/lib/proposal/blocks";
import { fallbackNarrative } from "@/lib/proposal/fallback";
import type { PriceRow, ProposalData, ProposalEdits } from "@/lib/proposal/types";
import { saveProposal, deleteProposal } from "../actions";

export default async function ProposalPage({ params }: { params: Promise<{ id: string; propId: string }> }) {
  const { id, propId } = await params;
  const p = await getProject(id);
  if (!/^\d+$/.test(propId)) notFound();
  const [d] = await sql`select * from proposals where id = ${Number(propId)} and project_id = ${p.id}`;
  if (!d) notFound();
  const files = new Set((await sql`select kind from proposal_files where proposal_id = ${d.id}`).map((f) => f.kind as string));
  const [job] = await sql`select progress from jobs where type = 'proposal.build' and project_id = ${p.id} and status in ('queued','running') order by id desc limit 1`;
  const data = d.data as ProposalData | null;
  const edits = (d.edits ?? {}) as ProposalEdits;
  const base = `/p/${p.id}/proposal/${d.id}`;
  const crumbs = [{ href: `/p/${p.id}/proposal`, label: "Proposal" }];
  const working = d.status === "queued";

  if (!data) {
    return (
      <>
        <PageHead title={`Proposal #${d.id}`} crumbs={crumbs} />
        <AutoRefresh active={working} />
        {d.status === "failed" ? <div className="notice bad mb">Không soạn được: {explainJobError(d.error, `/p/${p.id}`).text}</div> : <div className="notice mb">Đang soạn proposal: {job?.progress ?? "đang chờ tới lượt"}. Trang tự cập nhật khi xong, thường mất 1 đến 3 phút.</div>}
        <form action={deleteProposal}><input type="hidden" name="pid" value={p.id} /><input type="hidden" name="propId" value={d.id} /><SubmitButton className="btn" confirm="Xóa bản này?">Xóa</SubmitButton></form>
      </>
    );
  }

  const all = buildBlocks(data, { ...edits, hidden: [] });
  const hidden = new Set(edits.hidden ?? []);
  const rows: PriceRow[] = [...(edits.pricing?.length ? edits.pricing : defaultPricing(data))];
  while (rows.length < 5) rows.push({ item: "", desc: "", time: "", cost: "" });
  rows.push({ item: "", desc: "", time: "", cost: "" });
  const summary = edits.summary ?? (data.narrative ?? fallbackNarrative(data)).overview.join("\n\n");

  return (
    <>
      <PageHead
        title={`#${d.id} ${proposalTitle(data, edits)}`}
        crumbs={crumbs}
        sub={`Tạo ${fmtDate(d.created_at, true)}${d.created_by ? ` bởi ${d.created_by}` : ""}. Số liệu chụp ngày ${data.generatedAt}.`}
        actions={
          <form action={deleteProposal} className="inline-form">
            <input type="hidden" name="pid" value={p.id} /><input type="hidden" name="propId" value={d.id} />
            <SubmitButton className="btn" confirm="Xóa bản proposal này?">Xóa</SubmitButton>
          </form>
        }
      />
      <AutoRefresh active={working} />

      <Card title="1. Tải về" className="mb">
        {d.status === "failed" ? (
          <div className="notice bad">Không xuất được file: {explainJobError(d.error, `/p/${p.id}`).text} Bấm "Lưu và xuất lại file" bên dưới để thử lại.</div>
        ) : working ? (
          <div className="notice">Đang xuất file: {job?.progress ?? "đang chờ tới lượt"}. Trang tự cập nhật khi xong.</div>
        ) : (
          <div className="row">
            {files.has("docx") && <a className="btn primary" href={`${base}/file/docx`}>Tải file Word (.docx)</a>}
            {files.has("pdf") && <a className="btn primary" href={`${base}/file/pdf`}>Tải file PDF</a>}
            <span className="small faint">Font Times New Roman 13, khổ A4. File Word sửa tiếp được trong Microsoft Word hoặc Google Docs.</span>
          </div>
        )}
        <p className="small muted mt-s">
          {d.ai_used ? <><Badge tone="info">Có AI</Badge> Phần nhận định do AI viết từ số liệu trong tool. Đọc lại trước khi gửi khách.</> : "Phần nhận định dùng câu dựng sẵn (chưa có Claude API)."}
        </p>
      </Card>

      <Card title="2. Chỉnh sửa (không bắt buộc)" className="mb">
          <form action={saveProposal} className="stack">
            <input type="hidden" name="pid" value={p.id} /><input type="hidden" name="propId" value={d.id} />
            <div className="field"><label>Tiêu đề trang bìa</label><input name="title" defaultValue={proposalTitle(data, edits)} maxLength={120} /></div>
            <div className="field">
              <label>Tóm tắt điều hành (mỗi đoạn cách nhau một dòng trống)</label>
              <textarea name="summary" defaultValue={summary} style={{ minHeight: 180 }} />
            </div>
            <div className="field">
              <label>Các mục đưa vào proposal</label>
              <div className="check-grid">
                {all.sections.filter((s) => s.n !== null).map((s) => (
                  <label key={s.id} className="check"><input type="hidden" name="listed" value={s.id} /><input type="checkbox" name="show" value={s.id} defaultChecked={!hidden.has(s.id)} /> {s.title}</label>
                ))}
              </div>
              {all.sections.some((s) => s.n === null) && <p className="small faint">Chưa có dữ liệu nên không hiện: {all.sections.filter((s) => s.n === null).map((s) => s.title).join(", ")}.</p>}
            </div>
            <div className="field">
              <label>Hạng mục và chi phí (dòng để trống tên hạng mục sẽ bị bỏ)</label>
              <table className="compact price-table">
                <thead><tr><th style={{ width: "26%" }}>Hạng mục</th><th>Nội dung</th><th style={{ width: "14%" }}>Thời gian</th><th style={{ width: "18%" }}>Chi phí</th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      <td><input name="p_item" defaultValue={r.item} /></td>
                      <td><input name="p_desc" defaultValue={r.desc} /></td>
                      <td><input name="p_time" defaultValue={r.time} placeholder="3 tháng" /></td>
                      <td><input name="p_cost" defaultValue={r.cost} placeholder="VND" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="field"><label>Ghi chú sau bảng chi phí (điều khoản thanh toán, hiệu lực báo giá...)</label><textarea name="closing" defaultValue={edits.closing ?? ""} /></div>
            <div><SubmitButton pendingText="Đang lưu...">Lưu và xuất lại file</SubmitButton></div>
          </form>
      </Card>
      <Card title="3. Xem trước" actions={<Link className="btn sm" href={`${base}/preview`} target="_blank">Mở tab mới</Link>}>
          <iframe className="doc-preview" src={`${base}/preview`} title="Xem trước proposal" />
        <p className="small faint">Bản xem trước chưa chia trang. File tải về có trang bìa, đầu trang và số trang.</p>
      </Card>
    </>
  );
}
