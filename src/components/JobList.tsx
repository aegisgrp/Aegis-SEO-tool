import { recentJobs } from "@/lib/jobs";
import { AutoRefresh } from "./AutoRefresh";
import { StatusBadge, fmtDate } from "./ui";

const LABEL: Record<string, string> = {
  "audit.run": "Audit site",
  "keywords.expand": "Mở rộng từ khóa",
  "keywords.metrics": "Lấy số liệu từ khóa",
  "keywords.cluster": "Gom cụm từ khóa",
  "keywords.qualify": "Lọc theo dịch vụ",
  "keywords.gsc_import": "Nhập truy vấn Search Console",
  "rank.check": "Đo thứ hạng",
  "google.sync": "Đồng bộ Search Console, GA4",
  "trends.scan": "Quét trend",
  "content.brief": "Tạo brief",
  "content.score": "Chấm bài",
  "content.fixdoc": "Soạn đề xuất sửa web",
  "recommend.steps": "Viết các bước thực hiện",
  "proposal.build": "Soạn proposal",
  "approval.build": "Soạn đợt duyệt",
  "approval.export": "Xuất file content và dev",
  "approval.verify": "Nghiệm thu sửa web",
  "approval.revise": "AI viết lại chủ đề theo góp ý",
  "brand.discover": "Tìm kênh mạng xã hội",
  "brand.scan": "Quét thương hiệu",
  "opportunities.detect": "Tìm cơ hội tăng trưởng",
  "authority.backlinks": "Lấy backlink",
  "authority.verify_links": "Kiểm link đã đặt",
  "report.generate": "Tạo báo cáo",
  "roadmap.rebuild": "Xếp lại roadmap",
};

export function jobLabel(t: string) {
  return LABEL[t] ?? t;
}

/** Danh sách job gần đây của project, tự làm mới khi còn job chạy. */
export async function JobList({ projectId, types, limit = 8 }: { projectId: number; types?: string[]; limit?: number }) {
  let jobs: any[] = [...(await recentJobs(projectId, 40))];
  if (types) jobs = jobs.filter((j) => types.includes(j.type));
  jobs = jobs.slice(0, limit);
  const active = jobs.some((j) => j.status === "queued" || j.status === "running");
  if (!jobs.length) return <p className="faint small">Chưa có job nào.</p>;
  return (
    <div className="table-wrap">
      <AutoRefresh active={active} />
      <table>
        <thead>
          <tr><th>Việc</th><th>Trạng thái</th><th>Tiến độ</th><th>Tạo lúc</th></tr>
        </thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.id}>
              <td>{jobLabel(j.type)}</td>
              <td><StatusBadge status={j.status} /></td>
              <td className="small muted">{j.status === "failed" ? <span style={{ color: "var(--bad)" }}>{j.error}</span> : j.progress}</td>
              <td className="small faint nowrap">{fmtDate(j.created_at, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
