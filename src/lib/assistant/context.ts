// Ngữ cảnh động gửi kèm mỗi câu hỏi: người dùng đang ở trang nào, project đang ra sao, nguồn dữ liệu nào đã kết nối.
// Nhờ đó trợ lý trả lời theo đúng tình trạng thật thay vì hướng dẫn chung chung.
import { sql, num } from "../db";
import { features } from "../env";
import { MENU, COMMON_MENU, ADMIN_MENU } from "../menu";
import { nextSteps } from "../next-steps";
import type { Project } from "../projects";

const day = (d: unknown) => (d ? new Date(d as string).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "chưa có");
const one = (s: unknown, max = 160) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Tên trang ứng với đường dẫn hiện tại, để trợ lý biết người dùng đang nhìn gì. */
export function pageLabel(path: string): string {
  const m = path.match(/^\/p\/\d+(\/[a-z-]+)?/);
  if (m) {
    const sub = m[1] ?? "";
    if (sub === "/google") return "Kết nối Google";
    if (sub === "/improve") return "File sửa web gửi khách";
    for (const g of MENU) for (const i of g.items) if (i.path === sub) return i.label;
    return "một trang của project";
  }
  if (path.startsWith("/projects/new")) return "Tạo project";
  const flat = [...ADMIN_MENU, ...COMMON_MENU].sort((a, b) => b.path.length - a.path.length);
  return flat.find((x) => (x.path === "/" ? path === "/" : path.startsWith(x.path)))?.label ?? "không rõ";
}

export async function buildContext(path: string, user: { name: string; role: string | null } | null): Promise<string> {
  const safePath = /^\/[\w\-/[\]]*$/.test(path) ? path.slice(0, 120) : "/";
  const lines: string[] = [];
  lines.push(`Người hỏi: ${user ? `${one(user.name, 60)} (${user.role === "admin" ? "quản trị viên" : "thành viên"})` : "chưa rõ"}`);
  lines.push(`Đang mở trang: "${pageLabel(safePath)}" (${safePath})`);
  lines.push(
    `Nguồn dữ liệu đã kết nối trên máy chủ: DataForSEO ${features.dataforseo ? "có" : "CHƯA"}; ScrapeCreators ${features.scrapecreators ? "có" : "CHƯA"}; Google (Search Console, GA4, PageSpeed) ${features.google ? "có" : "CHƯA"}; AI (Claude hoặc GPT) ${features.ai ? "có" : "CHƯA"}.`,
  );

  const pid = Number(safePath.match(/^\/p\/(\d+)/)?.[1]);
  if (!pid) {
    const ps = await sql`select id, name, stage from projects order by name limit 30`;
    lines.push(ps.length ? `Chưa chọn project. Các project hiện có: ${ps.map((p) => `${one(p.name, 50)} (ID ${p.id}, ${p.stage === "prospect" ? "khách tiềm năng" : "khách đang làm"})`).join("; ")}.` : "Chưa có project nào.");
    return lines.join("\n");
  }
  const [p] = await sql`select * from projects where id = ${pid}`;
  if (!p) return [...lines, "Project trong đường dẫn không tồn tại."].join("\n");

  lines.push(`Project đang mở: ${one(p.name, 80)} (ID ${p.id}), website ${one(p.domain, 80)}, loại: ${p.stage === "prospect" ? "khách tiềm năng" : "khách đang làm"}.`);
  lines.push(`Ngành: ${one(p.industry, 80) || "chưa điền"}. Khu vực: ${one(p.region, 80) || "chưa điền"}. Search Console: ${p.gsc_property ? "đã kết nối" : "chưa kết nối"}. GA4: ${p.ga4_property ? "đã kết nối" : "chưa kết nối"}. Hạn mức API tháng: ${num(p.monthly_budget_usd)} USD.`);

  const [c] = await sql`
    select
      (select score from crawl_runs where project_id = ${pid} and status = 'done' order by id desc limit 1) as audit_score,
      (select finished_at from crawl_runs where project_id = ${pid} and status = 'done' order by id desc limit 1) as audit_at,
      (select count(*)::int from tasks where project_id = ${pid} and status = 'proposed') as proposed,
      (select count(*)::int from tasks where project_id = ${pid} and status = 'approved') as approved,
      (select count(*)::int from tasks where project_id = ${pid} and status = 'in_progress') as doing,
      (select count(*)::int from tasks where project_id = ${pid} and status = 'done') as done,
      (select count(*)::int from tasks where project_id = ${pid} and source = 'opportunity' and status in ('proposed','approved','in_progress')) as opps,
      (select count(*)::int from keywords where project_id = ${pid}) as kw,
      (select count(*)::int from keywords where project_id = ${pid} and status = 'approved') as kw_ok,
      (select count(*)::int from competitors where project_id = ${pid}) as comps,
      (select count(*)::int from social_profiles where project_id = ${pid} and status = 'confirmed' and not is_competitor) as channels,
      (select count(*)::int from social_profiles where project_id = ${pid} and status = 'suggested' and not is_competitor) as suggested,
      (select count(*)::int from social_profiles where project_id = ${pid} and status = 'confirmed' and is_competitor) as peer_channels,
      (select count(*)::int from proposals where project_id = ${pid}) as proposals,
      (select count(*)::int from reports where project_id = ${pid}) as reports,
      (select coalesce(sum(cost_usd), 0) from api_usage where project_id = ${pid} and created_at >= date_trunc('month', now())) as spent,
      (select max(period_end)::text from gsc_pages where project_id = ${pid}) as gsc_to`;
  const [brand] = await sql`select status, score, coverage, finished_at from brand_scans where project_id = ${pid} order by id desc limit 1`;
  lines.push(`Quét website: ${c.audit_at ? `lần gần nhất ${day(c.audit_at)}, điểm ${c.audit_score == null ? "chưa chấm" : num(c.audit_score)}/100` : "chưa quét lần nào"}.`);
  lines.push(`Thương hiệu và MXH: ${c.channels} kênh đã xác nhận, ${c.suggested} kênh chờ xác nhận, ${c.comps} đối thủ với ${c.peer_channels} kênh trong nhóm so sánh. ${brand ? (brand.status === "done" ? `Quét gần nhất ${day(brand.finished_at)}, điểm ${brand.score == null ? "chưa chấm" : num(brand.score)}/100, độ phủ dữ liệu ${Math.round(num(brand.coverage))}%.` : `Lượt quét gần nhất đang ở trạng thái ${brand.status}.`) : "Chưa quét thương hiệu."}`);
  lines.push(`Đề xuất: ${c.proposed} chờ duyệt, ${c.approved} đã duyệt, ${c.doing} đang làm, ${c.done} xong; trong đó ${c.opps} cơ hội tăng trưởng đang mở. Số liệu Search Console theo trang: ${c.gsc_to ? `đến ${day(c.gsc_to)}` : "chưa có"}.`);
  lines.push(`Từ khóa: ${c.kw} từ, ${c.kw_ok} đã duyệt. Proposal đã tạo: ${c.proposals}. Báo cáo tháng: ${c.reports}. Chi phí API tháng này: ${num(c.spent).toFixed(2)} USD.`);

  const steps = await nextSteps(p as unknown as Project).catch(() => []);
  if (steps.length) lines.push(`Việc tiếp theo (theo trang Tổng quan): ${steps.map((s) => `${s.done ? "[xong]" : "[chưa]"} ${s.title} (${s.href})`).join("; ")}.`);

  const running = await sql`select type, status, progress from jobs where project_id = ${pid} and status in ('queued','running') order by id limit 6`;
  if (running.length) lines.push(`Việc đang chạy nền: ${running.map((j) => `${j.type} (${j.status === "running" ? "đang chạy" : "đang chờ"}${j.progress ? `: ${one(j.progress, 80)}` : ""})`).join("; ")}.`);
  const failed = await sql`select type, error, finished_at from jobs where project_id = ${pid} and status = 'failed' and finished_at > now() - interval '7 days' order by id desc limit 3`;
  if (failed.length) lines.push(`Việc lỗi trong 7 ngày qua: ${failed.map((j) => `${j.type} ngày ${day(j.finished_at)}: ${one(j.error, 200)}`).join(" | ")}.`);
  return lines.join("\n");
}
