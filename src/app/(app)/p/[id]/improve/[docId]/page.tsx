import { notFound } from "next/navigation";
import { explainJobError } from "@/lib/job-errors";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { PageHead, Card } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { CopyButton } from "@/components/CopyButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { saveFixDoc, deleteFixDoc } from "../actions";

export default async function FixDocPage({ params, searchParams }: { params: Promise<{ id: string; docId: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id, docId } = await params;
  const { saved } = await searchParams;
  const p = await getProject(id);
  if (!/^\d+$/.test(docId)) notFound();
  const [d] = await sql`select * from fix_docs where id = ${Number(docId)} and project_id = ${p.id}`;
  if (!d) notFound();
  const [job] = await sql`select progress from jobs where type = 'content.fixdoc' and (payload->>'docId')::int = ${d.id} order by id desc limit 1`;
  const warnings = (d.warnings ?? []) as string[];

  return (
    <>
      <PageHead
        title={`Đề xuất sửa web #${d.id}`}
        crumbs={[{ href: `/p/${p.id}/roadmap`, label: "Đề xuất và lộ trình" }, { href: `/p/${p.id}/improve`, label: "File sửa web" }]}
        actions={
          d.status === "done" ? (
            <>
              <CopyButton text={d.content} label="Sao chép markdown" className="btn primary" />
              <a className="btn" href={`/p/${p.id}/improve/${d.id}/download`}>Tải file .md</a>
            </>
          ) : undefined
        }
      />
      <AutoRefresh active={d.status === "queued"} />
      {d.status === "queued" && <div className="notice mb">Đang soạn{job?.progress ? `: ${job.progress}` : ""}. Thường mất 1 đến 3 phút, trang tự cập nhật.</div>}
      {d.status === "failed" && <div className="notice bad mb">Không tạo được: {explainJobError(d.error, `/p/${p.id}`).text}</div>}
      {saved && <div className="notice good mb">Đã lưu. Nút sao chép và tải file dùng bản mới nhất.</div>}
      {d.status === "done" && (
        <>
          <div className="notice warn mb">
            Đọc lại trước khi gửi khách{d.ai_used ? ", nhất là các title và meta do AI đề xuất" : ""}.
            {warnings.length > 0 && <ul className="small">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          </div>
          <Card title="Nội dung (sửa trực tiếp được; sửa xong bấm Lưu rồi mới sao chép)">
            <form action={saveFixDoc} className="stack">
              <input type="hidden" name="pid" value={p.id} />
              <input type="hidden" name="docId" value={d.id} />
              <textarea key={String(d.updated_at)} name="content" defaultValue={d.content} spellCheck={false} className="md-editor" />
              <div><SubmitButton pendingText="Đang lưu...">Lưu chỉnh sửa</SubmitButton></div>
            </form>
          </Card>
        </>
      )}
      <form action={deleteFixDoc} className="mt">
        <input type="hidden" name="pid" value={p.id} />
        <input type="hidden" name="docId" value={d.id} />
        <SubmitButton className="btn sm danger" confirm="Xóa bản đề xuất này?">Xóa bản này</SubmitButton>
      </form>
    </>
  );
}
