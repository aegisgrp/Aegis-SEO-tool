import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { getAgency } from "@/lib/settings";
import { PageHead, Card, Badge, Empty, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { createProposal } from "./actions";

export default async function ProposalList({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProject(id);
  const [run] = await sql`select finished_at, score, pages_crawled from crawl_runs where project_id = ${p.id} and status = 'done' order by id desc limit 1`;
  const [open] = await sql`select count(*)::int as n from tasks where project_id = ${p.id} and status in ('proposed','approved','in_progress')`;
  const list = await sql`select id, title, status, ai_used, created_by, created_at from proposals where project_id = ${p.id} order by id desc limit 30`;
  const agency = await getAgency();
  const working = list.some((d) => d.status === "queued");

  return (
    <>
      <PageHead title="Proposal" sub="Tài liệu Word và PDF gửi khách: hiện trạng, đề xuất chi tiết, lộ trình 30, 60, 90 ngày và bảng chi phí để bạn tự điền." />
      <AutoRefresh active={working} />
      <Card title="Tạo proposal mới" className="mb">
        {run ? (
          <form action={createProposal} className="stack">
            <input type="hidden" name="pid" value={p.id} />
            <p className="small">
              Dùng kết quả quét website ngày {fmtDate(run.finished_at, true)} ({run.pages_crawled} trang, điểm {run.score == null ? "chưa chấm" : Number(run.score)}) và {open.n} đề xuất đang mở trong <Link href={`/p/${p.id}/roadmap`}>Đề xuất và lộ trình</Link>. Việc đã bấm "Bỏ" không được đưa vào.
            </p>
            <div className="field">
              <label>Ghi chú cho AI (không bắt buộc)</label>
              <textarea name="note" placeholder="Ví dụ: khách là công ty luật, giọng trang trọng; nhấn mạnh mảng tư vấn doanh nghiệp; khách đang quan tâm tới lượt liên hệ qua form." />
            </div>
            {!features.claude && <div className="notice warn">Chưa có Claude API: proposal vẫn tạo được, phần nhận định dùng câu dựng sẵn.</div>}
            {!agency.prepared_by && !agency.address && (
              <div className="notice warn">Trang bìa chưa có thông tin agency (địa chỉ, người lập, logo). <Link href="/agency">Điền thông tin agency</Link> trước để proposal đầy đủ hơn.</div>
            )}
            <div><SubmitButton pendingText="Đang xếp hàng...">Tạo proposal</SubmitButton></div>
          </form>
        ) : (
          <p className="faint">Chưa có lần quét website nào xong. Vào <Link href={`/p/${p.id}/audit`}>Website</Link> quét trước.</p>
        )}
      </Card>
      <Card title="Các bản đã tạo">
        {list.length === 0 ? <Empty>Chưa có bản nào.</Empty> : (
          <table>
            <thead><tr><th>Bản</th><th>Trạng thái</th><th>Người tạo</th><th>Tạo lúc</th></tr></thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id}>
                  <td><Link href={`/p/${p.id}/proposal/${d.id}`}><strong>#{d.id} {d.title}</strong></Link></td>
                  <td>{d.status === "ready" ? <Badge tone="good">{d.ai_used ? "Sẵn sàng (có AI)" : "Sẵn sàng"}</Badge> : d.status === "failed" ? <Badge tone="bad">Lỗi</Badge> : <Badge tone="info">Đang soạn</Badge>}</td>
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
