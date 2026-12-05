// "Việc tiếp theo" của một project: danh sách bước theo thứ tự, bước nào xong thì đánh dấu.
import { sql } from "./db";
import { features } from "./env";
import type { Project } from "./projects";
import { REQUESTS } from "./client-requests";

export type Step = { id: string; title: string; detail: string; done: boolean; href: string; cta: string; blocked?: string };
export type RequestState = { status: "todo" | "sent" | "received" | "skipped"; auto: boolean; updated_at: Date | null };

/** Trạng thái từng yêu cầu gửi khách (có tính phần tool tự nhận biết). */
export async function loadRequestStates(p: Project): Promise<Map<string, RequestState>> {
  const rows = await sql`select kind, status, updated_at from client_requests where project_id = ${p.id}`;
  const saved = new Map(rows.map((r) => [r.kind as string, r]));
  return new Map(
    REQUESTS.map((r) => {
      const auto = r.detect?.(p) ?? false;
      const s = saved.get(r.id);
      return [r.id, { status: auto ? "received" : ((s?.status as RequestState["status"]) ?? "todo"), auto, updated_at: s?.updated_at ?? null }];
    }),
  );
}

const table = async (name: string) => (await sql`select to_regclass(${name}) as t`)[0].t !== null;

export async function nextSteps(p: Project): Promise<Step[]> {
  const base = `/p/${p.id}`;
  const [c] = await sql`
    select
      (select score from crawl_runs where project_id = ${p.id} and status = 'done' order by id desc limit 1) as score,
      (select count(*)::int from crawl_runs where project_id = ${p.id} and status = 'done') as runs,
      (select count(*)::int from tasks where project_id = ${p.id} and status = 'proposed') as proposed,
      (select count(*)::int from tasks where project_id = ${p.id} and status in ('approved','in_progress','done')) as accepted,
      (select count(*)::int from keywords where project_id = ${p.id} and status = 'approved') as kw,
      (select count(*)::int from rank_checks where project_id = ${p.id}) as ranks,
      (select count(*)::int from reports where project_id = ${p.id}) as reports`;
  const brand = (await table("brand_scans")) ? (await sql`select status, score from brand_scans where project_id = ${p.id} order by id desc limit 1`)[0] : undefined;
  const proposal = (await table("proposals")) ? (await sql`select status from proposals where project_id = ${p.id} order by id desc limit 1`)[0] : undefined;
  const hasBrand = await table("brand_scans");
  const hasProposal = await table("proposals");

  const steps: Step[] = [
    {
      id: "audit",
      title: "Quét website",
      detail: c.runs ? `Đã quét, điểm sức khỏe ${Number(c.score)}/100.` : "Tool đọc toàn bộ website, tìm lỗi và chấm điểm. Mất vài phút.",
      done: c.runs > 0,
      href: `${base}/audit`,
      cta: c.runs ? "Xem kết quả" : "Mở trang quét",
    },
  ];
  if (hasBrand) {
    steps.push({
      id: "brand",
      title: "Quét thương hiệu và mạng xã hội",
      detail: brand?.status === "done" ? `Đã quét${brand.score != null ? `, điểm thương hiệu ${Number(brand.score)}/100` : ""}.` : "Tìm các kênh mạng xã hội, bạn xác nhận, rồi tool chấm điểm thương hiệu.",
      done: brand?.status === "done",
      href: `${base}/brand`,
      cta: brand ? "Xem kết quả" : "Bắt đầu",
    });
  }
  if (p.stage === "client") {
    const states = await loadRequestStates(p);
    const todo = [...states.values()].filter((s) => s.status === "todo").length;
    steps.push(
      {
        id: "google",
        title: "Kết nối Search Console và GA4",
        detail: p.gsc_property && p.ga4_property ? "Đã kết nối cả hai." : `Còn thiếu ${[!p.gsc_property && "Search Console", !p.ga4_property && "GA4"].filter(Boolean).join(" và ")}. Trang kết nối có sẵn tin nhắn gửi khách.`,
        done: Boolean(p.gsc_property && p.ga4_property),
        href: `${base}/google`,
        cta: "Mở trang kết nối",
      },
      {
        id: "requests",
        title: "Gửi yêu cầu cho khách",
        detail: todo ? `Còn ${todo} mục chưa gửi. Có sẵn một tin nhắn gộp để sao chép.` : "Đã gửi hết các yêu cầu.",
        done: todo === 0,
        href: `${base}/requests`,
        cta: "Mở danh sách",
      },
    );
  }
  steps.push({
    id: "roadmap",
    title: "Duyệt các đề xuất",
    detail: !c.runs ? "Có sau khi quét website." : c.proposed ? `${c.proposed} đề xuất đang chờ bạn duyệt.` : `Đã duyệt ${c.accepted} việc.`,
    done: c.runs > 0 && c.proposed === 0,
    href: `${base}/roadmap`,
    cta: "Mở đề xuất",
  });
  if (hasProposal) {
    steps.push({
      id: "proposal",
      title: p.stage === "prospect" ? "Tạo proposal chào khách" : "Tạo proposal cải thiện",
      detail: proposal ? "Đã có proposal. Tải Word hoặc PDF để gửi." : "Gộp kết quả đánh giá và lộ trình thành file Word và PDF.",
      done: proposal?.status === "ready",
      href: `${base}/proposal`,
      cta: proposal ? "Mở proposal" : "Tạo proposal",
    });
  }
  if (p.stage === "client") {
    const off = features.dataforseo ? undefined : "Cần kết nối DataForSEO";
    steps.push(
      { id: "keywords", title: "Chọn từ khóa mục tiêu", detail: c.kw ? `${c.kw} từ khóa đã duyệt.` : "Nghiên cứu và chọn bộ từ khóa sẽ theo dõi.", done: c.kw > 0, href: `${base}/keywords`, cta: "Mở từ khóa", blocked: c.kw ? undefined : off },
      { id: "rank", title: "Đo thứ hạng gốc", detail: c.ranks ? "Đã có số đo, tool tự đo lại theo lịch." : "Đo vị trí hiện tại để sau này chứng minh tiến bộ.", done: c.ranks > 0, href: `${base}/rank`, cta: "Mở thứ hạng", blocked: c.ranks ? undefined : off },
      { id: "report", title: "Báo cáo tháng", detail: c.reports ? "Đã có báo cáo. Bản nháp tự tạo vào đầu mỗi tháng." : "Bản nháp tự tạo vào đầu tháng, bạn duyệt rồi gửi link cho khách.", done: c.reports > 0, href: `${base}/reports`, cta: "Mở báo cáo" },
    );
  }
  return steps;
}
