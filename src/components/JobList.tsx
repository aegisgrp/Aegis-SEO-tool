import Link from "next/link";
import { recentJobs } from "@/lib/jobs";
import { explainJobError } from "@/lib/job-errors";
import { AutoRefresh } from "./AutoRefresh";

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

/** Trang của project mà mỗi loại việc thuộc về, để nhật ký lọc theo trang và dẫn về đúng chỗ. */
const AREA: [string, string][] = [
  ["audit.", "/audit"],
  ["keywords.", "/keywords"],
  ["rank.", "/rank"],
  ["google.", "/google"],
  ["trends.", "/trends"],
  ["content.fixdoc", "/roadmap"],
  ["content.", "/content"],
  ["recommend.", "/roadmap"],
  ["roadmap.", "/roadmap"],
  ["opportunities.", "/roadmap"],
  ["proposal.", "/proposal"],
  ["approval.", "/approval"],
  ["brand.", "/brand"],
  ["authority.", "/authority"],
  ["report.", "/reports"],
];

export function jobArea(type: string): string {
  return AREA.find(([pre]) => type.startsWith(pre))?.[1] ?? "";
}

/**
 * Dòng trạng thái gọn đặt trên các trang: chỉ hiện khi có việc đang chạy, hoặc lần chạy gần nhất bị lỗi.
 * Không có gì đáng báo thì không hiện gì. Lịch sử đầy đủ nằm ở trang Nhật ký.
 */
export async function JobStatus({ projectId, types }: { projectId: number; types?: string[] }) {
  let jobs: any[] = [...(await recentJobs(projectId, 60))];
  if (types) jobs = jobs.filter((j) => types.includes(j.type));
  const running = jobs.filter((j) => j.status === "queued" || j.status === "running");
  // Lỗi chỉ báo khi sau nó chưa có lần nào cùng loại chạy xong
  const latest = new Map<string, any>();
  for (const j of jobs) if (!latest.has(j.type) && j.status !== "queued" && j.status !== "running") latest.set(j.type, j);
  const failed = [...latest.values()].filter((j) => j.status === "failed" && Date.now() - new Date(j.created_at).getTime() < 7 * 86400000);
  if (!running.length && !failed.length) return null;
  const log = `/p/${projectId}/log`;
  return (
    <div className="job-status mb">
      <AutoRefresh active={running.length > 0} />
      {running.map((j) => (
        <div key={j.id} className="notice">
          <span className="spinner" aria-hidden /> <strong>{jobLabel(j.type)}</strong>: {j.status === "queued" ? "đang chờ đến lượt" : j.progress || "đang chạy"}. Trang tự cập nhật khi xong.
        </div>
      ))}
      {failed.length === 1 &&
        failed.map((j) => {
          const e = explainJobError(j.error, `/p/${projectId}`);
          return (
            <div key={j.id} className="notice bad">
              <strong>{jobLabel(j.type)} bị lỗi:</strong> {e.text} {e.fix && <Link href={e.fix.href}>{e.fix.label}</Link>}
              {e.fix && " · "}<Link href={`${log}?status=failed`}>Xem trong nhật ký</Link>
            </div>
          );
        })}
      {failed.length > 1 && (
        <div className="notice bad">
          <strong>{failed.length} việc bị lỗi gần đây:</strong> {failed.map((j) => jobLabel(j.type)).join(", ")}. <Link href={`${log}?status=failed`}>Xem lý do và chạy lại trong nhật ký</Link>
        </div>
      )}
    </div>
  );
}
