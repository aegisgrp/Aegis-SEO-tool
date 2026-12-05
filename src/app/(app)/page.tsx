import Link from "next/link";
import { sql } from "@/lib/db";
import { PageHead, Card, Empty, Badge, ScoreBadge, fmtDate } from "@/components/ui";

export default async function Home() {
  const rows = await sql`
    select p.*, r.score, r.finished_at as audited_at,
      (select count(*)::int from keywords k where k.project_id = p.id and k.status = 'approved') as kw,
      (select count(*)::int from tasks t where t.project_id = p.id and t.status in ('proposed','approved','in_progress')) as open_tasks
    from projects p
    left join lateral (select score, finished_at from crawl_runs where project_id = p.id and status = 'done' order by id desc limit 1) r on true
    order by (p.stage = 'prospect'), p.name`;
  return (
    <>
      <PageHead title="Danh sách project" sub="Mỗi khách hàng hoặc khách tiềm năng là một project" actions={<Link className="btn primary" href="/projects/new">Tạo project</Link>} />
      <Card>
        {rows.length === 0 ? (
          <Empty>
            Chưa có project nào. <Link href="/projects/new">Tạo project đầu tiên</Link> để chạy audit.
          </Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Project</th><th>Domain</th><th>Thị trường</th><th>Điểm sức khỏe</th><th>Audit gần nhất</th><th className="num">Từ khóa đã duyệt</th><th className="num">Việc đang mở</th></tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/p/${p.id}`}><strong>{p.name}</strong></Link>{p.stage === "prospect" && <> <Badge tone="info">Tiềm năng</Badge></>}</td>
                    <td className="small">{p.domain}</td>
                    <td className="small">{p.country} · {p.language_code} · {p.device}</td>
                    <td><ScoreBadge score={p.score} /></td>
                    <td className="small faint">{fmtDate(p.audited_at, true)}</td>
                    <td className="num">{p.kw}</td>
                    <td className="num">{p.open_tasks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
