import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { clientMessage, keywordCell, lockBlockers, readSettings, sameText, scheduleDates, tagWarnings, viDate } from "./logic";
import { contentRows, contentXlsx, devBlocks, devDocx, CONTENT_HEAD } from "./export";
import { groupKeywords, sameIntent } from "./topics";
import { compareTags } from "./verify";
import type { ApprovalItem } from "./types";

const item = (o: Partial<ApprovalItem>): ApprovalItem => ({
  id: 1, round_id: 1, section: "web", kind: "fix", ord: 0, ref: null, title: "Việc", body: {}, decision: null, comment: null,
  decided_by: null, decided_at: null, revised_by: null, revised_at: null, ...o,
});

test("lịch đăng: 3 bài mỗi tuần rơi vào thứ Hai, Tư, Sáu như sheet của team content", () => {
  // 04/01/2027 là thứ Hai
  assert.deepEqual(scheduleDates("2027-01-04", 3, 4), ["2027-01-04", "2027-01-06", "2027-01-08", "2027-01-11"]);
  // Bắt đầu giữa tuần thì lấy ngày đăng kế tiếp
  assert.deepEqual(scheduleDates("2027-01-05", 3, 2), ["2027-01-06", "2027-01-08"]);
  assert.deepEqual(scheduleDates("", 3, 2), []);
  assert.equal(viDate("2027-01-04"), "4/1/2027");
});

test("cài đặt đợt: giá trị lạ trở về mặc định, có giới hạn", () => {
  assert.deepEqual(readSettings({ postsPerWeek: "99", weeks: "0", startDate: "04/01/2027", platform: " " }), { postsPerWeek: 7, weeks: 8, startDate: "", platform: "Website" });
});

test("chốt: chặn khi còn mục chưa chọn hoặc mục Cần sửa chưa sửa theo góp ý", () => {
  assert.equal(lockBlockers([item({ decision: "approve" }), item({ decision: "reject" })]).length, 0);
  const b = lockBlockers([item({ decision: null }), item({ decision: "revise" })]);
  assert.equal(b.length, 2);
  assert.match(b[1], /Đã sửa, đưa vào file/);
});

test("so tiêu đề trên web với file dev: bỏ qua dấu nháy cong, khoảng trắng và mã HTML", () => {
  assert.ok(sameText("Luật sư doanh nghiệp’s  guide &amp; more", "Luật sư doanh nghiệp's guide & more"));
  assert.ok(!sameText("Tiêu đề A", "Tiêu đề B"));
  const c = compareTags({ title: "A", meta: "B" }, { title: "A", meta: null });
  assert.equal(c.ok, false);
  assert.equal(c.title.ok, true);
});

test("cảnh báo độ dài và viết hoa toàn bộ", () => {
  const meta = "x".repeat(150);
  assert.deepEqual(tagWarnings("Cách chứng minh tài sản riêng khi ly hôn", meta), []);
  assert.ok(tagWarnings("TÀI SẢN CHUNG HAY TÀI SẢN RIÊNG KHI LY HÔN", meta).some((w) => w.includes("viết hoa")));
  assert.ok(tagWarnings("a".repeat(61), "ngắn").length === 2);
});

test("gom từ khóa thành chủ đề: cùng cụm một chủ đề, từ khóa gần trùng chữ thì gộp", () => {
  const g = groupKeywords(
    [
      { keyword: "thủ tục ly hôn thuận tình", volume: 900, priority_score: "5", cluster_id: 1, service: "Ly hôn" },
      { keyword: "đơn ly hôn thuận tình", volume: 300, priority_score: "4", cluster_id: 1, service: "Ly hôn" },
      { keyword: "thủ tục ly hôn thuận tình 2027", volume: 100, priority_score: "3", cluster_id: 2, service: "Ly hôn" },
      { keyword: "trợ cấp thôi việc", volume: 2000, priority_score: "4", cluster_id: 3, service: "Lao động" },
    ],
    10,
  );
  assert.equal(g.length, 2);
  const divorce = g.find((x) => x.main.keyword === "thủ tục ly hôn thuận tình")!;
  assert.deepEqual(divorce.subs.map((s) => s.keyword).sort(), ["thủ tục ly hôn thuận tình 2027", "đơn ly hôn thuận tình"].sort());
});

test("cùng ý tìm kiếm thì gộp, khác ý thì giữ; kế hoạch rải đều theo dịch vụ", () => {
  assert.ok(sameIntent("cách làm đơn ly hôn thuận tình", "mẫu đơn xin ly hôn thuận tình viết tay"));
  assert.ok(!sameIntent("mua đơn ly hôn ở đâu", "cách làm đơn ly hôn thuận tình"));
  assert.ok(!sameIntent("ly hôn", "ly hôn đơn phương"));
  const kw = (keyword: string, service: string, volume: number, cluster_id: number, status = "candidate") => ({ keyword, volume, priority_score: "5", cluster_id, service, status });
  const g = groupKeywords([kw("a1 x y", "A", 900, 1), kw("a2 p q", "A", 800, 2), kw("a3 m n", "A", 700, 3), kw("b1 u v", "B", 10, 4), kw("c1 r s", "C", 5, 5, "approved")], 3);
  assert.deepEqual(g.map((x) => x.main.keyword), ["c1 r s", "a1 x y", "b1 u v"]);
});

const round = { id: 1, title: "Đề xuất", lockedAt: "2027-01-02T03:00:00Z", clientName: "Anh Vũ", settings: { postsPerWeek: 3, weeks: 8, startDate: "2027-01-04", platform: "FB, LinkedIn, Website" } };
const info = { brand: "Luật Mẫu", domain: "https://luatmau.example", agency: "Aegis" };
const items: ApprovalItem[] = [
  item({ id: 1, kind: "tags", title: "Viết lại tiêu đề và mô tả cho 2 trang", decision: "approve", body: { why: "Vì sao", steps: ["Dán"], verify: "Xem mã nguồn", rows: [{ url: "https://luatmau.example/vi/a", oldTitle: "CŨ", oldMeta: null, title: "Tiêu đề mới A", meta: "Mô tả A" }, { url: "https://luatmau.example/b", oldTitle: null, oldMeta: null, title: "Title B", meta: "Meta B" }] } }),
  item({ id: 2, kind: "custom", title: "Thêm nút Zalo", decision: "approve", comment: "Dùng số hotline", revised_at: "2027-01-01", body: { text: "Gắn link Zalo" } }),
  item({ id: 3, kind: "fix", title: "Ảnh thiếu alt", decision: "reject", comment: "Để sau" }),
  item({ id: 4, section: "content", kind: "topic", ord: 1, title: "Trợ cấp thôi việc: điều kiện và cách tính", decision: "approve", body: { pillar: "Lao động", mainKeyword: "trợ cấp thôi việc", subKeywords: ["cách tính trợ cấp thôi việc"], volume: 2000, seoTitle: "Trợ cấp thôi việc: điều kiện và cách tính", meta: "Mô tả", format: "Hướng dẫn" } }),
  item({ id: 5, section: "content", kind: "topic", ord: 0, title: "Cách làm đơn ly hôn thuận tình", decision: "approve", comment: "Kèm mẫu đơn", body: { pillar: "Ly hôn", mainKeyword: "đơn ly hôn thuận tình", subKeywords: [], volume: 300, seoTitle: "Cách làm đơn ly hôn thuận tình", meta: "M", format: "Mẫu văn bản" } }),
  item({ id: 6, section: "content", kind: "topic", ord: 2, title: "Bị bỏ", decision: "reject", body: { mainKeyword: "x", subKeywords: [] } }),
];

test("file content: chỉ chủ đề đã duyệt, đúng thứ tự, có ngày, ô từ khóa và góp ý của khách", () => {
  const rows = contentRows(items, round.settings);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].topic, "Cách làm đơn ly hôn thuận tình");
  assert.equal(rows[0].date, "4/1/2027");
  assert.equal(rows[1].date, "6/1/2027");
  assert.equal(rows[1].keywords, keywordCell("trợ cấp thôi việc", ["cách tính trợ cấp thôi việc"]));
  assert.match(rows[0].notes, /Góp ý của khách: Kèm mẫu đơn/);
  assert.equal(rows[0].platform, "FB, LinkedIn, Website");
});

test("file content Excel mở được và có đủ cột", async () => {
  const buf = await contentXlsx(items, round, info);
  const files = unzipSync(new Uint8Array(buf));
  const shared = strFromU8(files["xl/sharedStrings.xml"]);
  for (const h of CONTENT_HEAD) assert.ok(shared.includes(h.replace(/&/g, "&amp;")), h);
  assert.ok(shared.includes("Cách làm đơn ly hôn thuận tình"));
  assert.ok(!shared.includes("Bị bỏ"));
});

test("file dev: chỉ việc sửa web đã duyệt, có bảng tiêu đề, việc bị bỏ ghi riêng, không có chủ đề bài mới", async () => {
  const b = devBlocks(items, round, info);
  const text = JSON.stringify(b.blocks);
  assert.ok(text.includes("Tiêu đề mới A"));
  assert.ok(text.includes("/vi/a"));
  assert.ok(text.includes("Aegis đã sửa theo góp ý"));
  assert.ok(text.includes("Khách không duyệt"));
  assert.ok(text.includes("Ảnh thiếu alt"));
  assert.ok(!text.includes("Trợ cấp thôi việc"));
  const order = b.blocks.find((x) => x.t === "table");
  assert.ok(order && order.t === "table" && order.rows.length === 2);
  const docx = await devDocx(items, round, info);
  const xml = strFromU8(unzipSync(new Uint8Array(docx))["word/document.xml"]);
  assert.ok(xml.includes("Thêm nút Zalo"));
});

test("tin nhắn mẫu gửi khách có link và nói rõ không phải duyệt lại", () => {
  const m = clientMessage("Luật Mẫu", "https://app/duyet/abc", { web: 3, content: 24 }, "Aegis");
  assert.ok(m.includes("https://app/duyet/abc"));
  assert.ok(m.includes("24 chủ đề"));
  assert.ok(m.includes("không cần duyệt lại"));
});
