import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { PageHead, Card, Badge, Empty, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { createFixDoc } from "./actions";

export default async function ImprovePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProject(id);
  const [run] = await sql`select id, finished_at, score from crawl_runs where project_id = ${p.id} and status = 'done' order by id desc limit 1`;
  const docs = await sql`select id, status, run_id, ai_used, created_by, created_at from fix_docs where project_id = ${p.id} order by id desc limit 30`;
  const working = docs.some((d) => d.status === "queued");

  return (
    <>
      <PageHead title="File sửa web gửi khách" crumbs={[{ href: `/p/${p.id}/roadmap`, label: "Đề xuất và lộ trình" }]} sub="Tạo tài liệu từ kết quả quét website để gửi khách và đội làm web." />
      <AutoRefresh active={working} />
      {!features.claude && <div className="notice warn mb">Chưa có Claude API: tài liệu vẫn tạo được nhưng không có tóm tắt và đề xuất title/meta mới.</div>}
      <Card title="Tạo bản đề xuất mới" className="mb">
        {run ? (
          <form action={createFixDoc} className="stack">
            <input type="hidden" name="pid" value={p.id} />
            <p className="small">Dựa trên audit ngày {fmtDate(run.finished_at, true)} (điểm {Number(run.score)}). Việc đã bấm "Bỏ" trong <Link href={`/p/${p.id}/roadmap`}>Roadmap</Link> sẽ không được đưa vào.</p>
            <div className="field">
              <label>Ghi chú cho AI (không bắt buộc)</label>
              <textarea name="note" placeholder="Ví dụ: khách là công ty luật, giọng trang trọng; giữ tên thương hiệu Integritas Vu Legal; ưu tiên mảng tranh chấp doanh nghiệp." />
            </div>
            <div><SubmitButton pendingText="Đang xếp hàng...">Tạo bản đề xuất</SubmitButton></div>
          </form>
        ) : (
          <p className="faint">Chưa có audit hoàn thành. Vào <Link href={`/p/${p.id}/audit`}>Site Audit</Link> chạy audit trước.</p>
        )}
      </Card>
      <Card title="Các bản đã tạo">
        {docs.length === 0 ? <Empty>Chưa có bản nào.</Empty> : (
          <table>
            <thead><tr><th>Bản</th><th>Trạng thái</th><th>Người tạo</th><th>Tạo lúc</th></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td><Link href={`/p/${p.id}/improve/${d.id}`}><strong>Đề xuất #{d.id}</strong></Link></td>
                  <td>{d.status === "done" ? <Badge tone="good">{d.ai_used ? "Xong (có AI)" : "Xong"}</Badge> : d.status === "failed" ? <Badge tone="bad">Lỗi</Badge> : <Badge tone="info">Đang soạn</Badge>}</td>
                  <td className="small">{d.created_by ?? "–"}</td>
                  <td className="small faint">{fmtDate(d.created_at, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
