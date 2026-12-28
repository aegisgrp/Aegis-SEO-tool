// Xuất hai file sau khi khách duyệt: Excel cho team content (bài mới), Word cho dev (sửa các trang đang có).
import ExcelJS from "exceljs";
import type { Block } from "../proposal/types";
import type { Built } from "../proposal/blocks";
import { renderDocx } from "../proposal/render-docx";
import { included, keywordCell, scheduleDates, viDate, TITLE_MAX, META_MAX, META_MIN } from "./logic";
import type { ApprovalItem, RoundSettings } from "./types";

type RoundInfo = { id: number; title: string; lockedAt: Date | string | null; clientName: string | null; settings: RoundSettings };
type ProjectInfo = { brand: string; domain: string; agency: string };

const day = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" }) : "");
const pathOf = (u: string) => {
  try {
    const x = new URL(u);
    return decodeURI(x.pathname + x.search) || "/";
  } catch {
    return u;
  }
};

/** Các dòng của file content theo đúng cột sheet team content đang dùng, thêm Tiêu đề SEO và Mô tả SEO. */
export function contentRows(items: ApprovalItem[], s: RoundSettings) {
  const topics = included(items.filter((i) => i.kind === "topic")).sort((a, b) => a.ord - b.ord);
  const dates = scheduleDates(s.startDate, s.postsPerWeek, topics.length);
  return topics.map((t, i) => ({
    date: dates[i] ? viDate(dates[i]) : "",
    pillar: t.body.pillar ?? "",
    topic: t.title,
    keywords: keywordCell(t.body.mainKeyword ?? t.ref ?? "", t.body.subKeywords ?? []),
    seoTitle: t.body.seoTitle ?? "",
    meta: t.body.meta ?? "",
    format: t.body.format ?? "",
    pic: "",
    status: "Planned",
    platform: s.platform,
    link: "",
    notes: [t.body.angle ? `Hướng viết: ${t.body.angle}` : "", t.comment ? `Góp ý của khách: ${t.comment}` : ""].filter(Boolean).join("\n"),
  }));
}

export const CONTENT_HEAD = ["Date", "Content Pillar", "Topic", "Keyword SEO", "Tiêu đề SEO", "Mô tả SEO", "Format", "Người PIC nội dung", "Status", "Platform", "Post link", "Notes / Feedback"];

export async function contentXlsx(items: ApprovalItem[], round: RoundInfo, p: ProjectInfo): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = p.agency;
  const ws = wb.addWorksheet("Content plan", { views: [{ state: "frozen", ySplit: 3 }] });
  const rows = contentRows(items, round.settings);
  ws.addRow([`CONTENT PLAN ${p.brand.toUpperCase()}`]).font = { bold: true, size: 14 };
  ws.addRow([
    `Khách đã duyệt ngày ${day(round.lockedAt)}${round.clientName ? ` (${round.clientName})` : ""}. ${p.agency} đưa chủ đề và từ khóa; khách viết bài để đảm bảo đúng chuyên môn. Điền người phụ trách, trạng thái và link bài sau khi đăng.`,
  ]);
  ws.getRow(2).alignment = { wrapText: true, vertical: "top" };
  ws.getRow(2).height = 32;
  ws.mergeCells(2, 1, 2, CONTENT_HEAD.length);
  const head = ws.addRow(CONTENT_HEAD);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3A5F" } };
    c.alignment = { vertical: "middle", wrapText: true };
  });
  for (const r of rows) {
    const row = ws.addRow([r.date, r.pillar, r.topic, r.keywords, r.seoTitle, r.meta, r.format, r.pic, r.status, r.platform, r.link, r.notes]);
    row.alignment = { vertical: "top", wrapText: true };
  }
  [11, 18, 40, 42, 40, 50, 13, 16, 11, 16, 24, 40].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const rules = wb.addWorksheet("Nguyên tắc SEO");
  const lines = [
    "NGUYÊN TẮC SEO CHO MỖI BÀI",
    `1. Tiêu đề SEO (thẻ title): dùng đúng cột Tiêu đề SEO, tối đa ${TITLE_MAX} ký tự. Không viết hoa toàn bộ.`,
    `2. Mô tả SEO (meta description): dùng cột Mô tả SEO, ${META_MIN} đến ${META_MAX} ký tự.`,
    "3. Từ khóa chính có trong H1 (tên bài trên trang) và trong đoạn mở đầu.",
    "4. Từ khóa phụ dùng tự nhiên trong các tiêu đề mục (H2) hoặc thân bài. Không nhồi từ khóa.",
    "5. Đường dẫn bài ngắn, không dấu, chứa từ khóa chính.",
    "6. Trước khi đăng: điền đủ hai trường Tiêu đề SEO và Mô tả SEO trong trang quản trị, không để hệ thống tự lấy H1.",
    "7. Nội dung chuyên môn do khách viết và chịu trách nhiệm. Đổi chủ đề thì báo Aegis để kiểm lại từ khóa.",
  ];
  lines.forEach((l, i) => (rules.addRow([l]).font = i === 0 ? { bold: true, size: 13 } : {}));
  rules.getColumn(1).width = 110;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Dãy khối của file dev; render ra Word bằng bộ dựng của proposal. */
export function devBlocks(items: ApprovalItem[], round: RoundInfo, p: ProjectInfo): Built {
  const web = items.filter((i) => i.section === "web").sort((a, b) => a.ord - b.ord);
  const ok = included(web);
  const dropped = web.filter((i) => i.decision === "reject");
  const blocks: Block[] = [];
  const title = `Sửa website hiện tại cho SEO: ${p.domain.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  blocks.push({ t: "h1", text: title, newPage: false });
  blocks.push({
    t: "p",
    text: `Chỉ sửa các trang đang có trên website. Không đổi đường dẫn (URL), không đổi H1, không đổi nội dung bài, không đổi bố cục. Các việc dưới đây ${p.brand} đã duyệt ngày ${day(round.lockedAt)}. Bài viết mới do team content làm theo file riêng, không nằm trong file này.`,
  });
  if (ok.length) {
    blocks.push({ t: "h2", text: "Thứ tự làm" });
    blocks.push({ t: "table", head: ["#", "Việc", "Người làm", "Công sức"], rows: ok.map((i, n) => [String(n + 1), i.title, i.body.owner ?? "Đội làm web", i.body.effort ?? "–"]), widths: [6, 60, 20, 14] });
  } else blocks.push({ t: "callout", title: "Không có việc nào", text: "Khách chưa duyệt việc sửa web nào trong đợt này.", tone: "warn" });

  ok.forEach((i, n) => {
    blocks.push({ t: "h2", text: `${n + 1}. ${i.title}` });
    const b = i.body;
    if (b.why) blocks.push({ t: "p", label: "Vì sao:", text: b.why });
    if (b.text) blocks.push({ t: "p", text: b.text });
    if (b.steps?.length) {
      blocks.push({ t: "p", label: "Các bước:", text: "" });
      blocks.push({ t: "list", items: b.steps, ordered: true });
    }
    if (b.rows?.length) {
      blocks.push({ t: "p", text: `Mỗi ô tiêu đề là toàn bộ thẻ title. Tiêu đề tối đa ${TITLE_MAX} ký tự, mô tả ${META_MIN} đến ${META_MAX} ký tự.`, muted: true });
      blocks.push({ t: "table", head: ["Trang", "Tiêu đề SEO", "Mô tả SEO"], rows: b.rows.map((r) => [pathOf(r.url), r.title, r.meta]), widths: [30, 30, 40] });
    }
    if (b.pages?.length) blocks.push({ t: "table", head: ["Trang", "Chi tiết"], rows: b.pages.map((x) => [pathOf(x.url), x.detail ?? ""]), widths: [55, 45] });
    if (b.list?.length) blocks.push({ t: "list", items: b.list.map((x) => `${x.title}: ${x.fix}${x.examples.length ? ` Ví dụ: ${x.examples.map(pathOf).join(", ")}` : ""}`) });
    if (i.comment) blocks.push({ t: "callout", title: i.revised_at ? "Góp ý của khách (Aegis đã sửa theo góp ý)" : "Lưu ý từ khách", text: i.comment });
    if (b.verify) blocks.push({ t: "p", label: "Cách kiểm tra:", text: b.verify });
  });

  if (ok.length) {
    blocks.push({ t: "h2", text: "Nghiệm thu" });
    blocks.push({ t: "p", text: "Làm xong, dev gửi Aegis danh sách việc đã xong. Aegis quét lại website bằng công cụ và đối chiếu từng dòng trong file này." });
    blocks.push({ t: "table", head: ["Việc", "Đạt khi"], rows: ok.map((i) => [i.title, i.body.verify ?? "Aegis kiểm trên website"]), widths: [45, 55] });
  }
  if (dropped.length) {
    blocks.push({ t: "h2", text: "Khách không duyệt (không làm)" });
    blocks.push({ t: "list", items: dropped.map((i) => i.title + (i.comment ? ` (khách ghi: ${i.comment})` : "")) });
  }
  return { title, header: `${p.agency} · ${p.brand} · File dev`, blocks, sections: [] };
}

export const devDocx = (items: ApprovalItem[], round: RoundInfo, p: ProjectInfo) => renderDocx(devBlocks(items, round, p));
