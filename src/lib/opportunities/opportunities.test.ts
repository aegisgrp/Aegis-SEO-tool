import { test } from "node:test";
import assert from "node:assert/strict";
import { expectedCtr, clickGain } from "./ctr-curve";
import { striking, decay, cannibal, lowCtr, gap, isBrandQuery, brandTokens, impactOf, resolveStale, canMeasure, coolingDown, PREFIX, type PQ, type PageRow } from "./detect";
import { windows } from "./sync";

const T = brandTokens("Luật Mẫu", "https://luatmau.example");
const pq = (page: string, query: string, position: number, impressions: number, clicks = 0): PQ => ({ page: `https://luatmau.example${page}`, query, position, impressions, clicks });
const pg = (page: string, clicks: number, impressions = clicks * 20, position = 6): PageRow => ({ page: `https://luatmau.example${page}`, clicks, impressions, position });

test("đường cong tỷ lệ nhấp giảm dần theo vị trí", () => {
  assert.equal(expectedCtr(1), 27.6);
  assert.ok(expectedCtr(3) > expectedCtr(8) && expectedCtr(8) > expectedCtr(15) && expectedCtr(15) > expectedCtr(30));
  assert.equal(Math.round(clickGain(1000, 8, 3)), 77);
  assert.equal(clickGain(1000, 2, 3), 0);
});

test("nhận ra truy vấn có tên thương hiệu, kể cả viết liền không dấu", () => {
  assert.ok(isBrandQuery("luat mau tuyen dung", T));
  assert.ok(isBrandQuery("luatmau", T));
  assert.ok(!isBrandQuery("luật sư doanh nghiệp", T));
});

test("vị trí 4 đến 15: gom theo trang, bỏ truy vấn thương hiệu và truy vấn ít hiển thị", () => {
  const rows = [pq("/dich-vu", "luật sư doanh nghiệp", 8, 600, 12), pq("/dich-vu", "tư vấn hợp đồng", 12, 200, 1), pq("/dich-vu", "luật mẫu", 6, 900, 50), pq("/a", "từ khóa hiếm", 7, 5), pq("/b", "đã top 2", 2, 800, 100), pq("/c", "quá xa", 25, 800)];
  const out = striking(rows, [pg("/dich-vu", 13, 800, 9)], T, "2026-12-03");
  assert.equal(out.length, 1);
  assert.equal(out[0].ref, "striking:/dich-vu");
  assert.match(out[0].title, /luật sư doanh nghiệp.*1 truy vấn khác/);
  assert.equal(out[0].estGain, Math.round(clickGain(600, 8, 3) + clickGain(200, 12, 8)));
  assert.deepEqual(out[0].details.baseline, { page: "https://luatmau.example/dich-vu", clicks: 13, impressions: 800, position: 9, period_end: "2026-12-03" });
});

test("trang tụt lượt nhấp: cần giảm từ 30% và ít nhất 5 lượt", () => {
  const out = decay([pg("/a", 20), pg("/b", 48), pg("/c", 2)], [pg("/a", 50), pg("/b", 50), pg("/c", 6), pg("/d", 30)], "2026-12-03");
  assert.deepEqual(out.map((o) => o.ref), ["decay:/a", "decay:/d"]);
  assert.equal(out[0].estGain, 30);
  assert.match(out[0].title, /giảm 60%/);
});

test("tự cạnh tranh: hai trang cùng chia lượt hiển thị, bỏ qua hai bản ngôn ngữ của một trang", () => {
  const rows = [pq("/bai-1", "thủ tục ly hôn", 9, 300), pq("/bai-2", "thủ tục ly hôn", 14, 200), pq("/bai-3", "thủ tục ly hôn", 40, 500), pq("/about", "công ty luật uy tín", 5, 100), pq("/vi/about", "công ty luật uy tín", 6, 100), pq("/x", "một trang", 3, 400), pq("/y", "một trang", 20, 10)];
  const out = cannibal(rows, T);
  assert.deepEqual(out.map((o) => o.ref), ["cannibal:thủ tục ly hôn"]);
  assert.equal(out[0].details.examples!.length, 2);
});

test("tỷ lệ nhấp thấp: đứng top 5 nhưng dưới một nửa mức thường gặp", () => {
  const rows = [pq("/top", "luật lao động", 2, 1000, 20), pq("/ok", "luật đất đai", 2, 1000, 150), pq("/nho", "ít hiển thị", 2, 30, 0)];
  const out = lowCtr(rows, [], T, "2026-12-03");
  assert.deepEqual(out.map((o) => o.ref), ["lowctr:/top"]);
  assert.ok(out[0].estGain! > 80);
});

test("khoảng trống từ khóa: cần ít nhất 3 từ khóa, bỏ từ mình đã có", () => {
  const items = ["a", "b", "c", "d"].map((k, i) => ({ keyword: `từ khóa ${k}`, volume: 100 * (i + 1), competitor: "doithu.vn", position: 4 }));
  assert.equal(gap(items.slice(0, 2), new Set()).length, 0);
  const out = gap(items, new Set(["từ khóa d"]));
  assert.equal(out.length, 1);
  assert.equal(out[0].details.evidence!.length, 3);
  assert.equal(impactOf(out[0], 100), 24);
});

test("chưa có Search Console thì không đóng việc nào; có dữ liệu thì chỉ đóng nhóm đã kiểm lại", () => {
  const open = [
    { ref: "striking:/a", status: "proposed" },
    { ref: "striking:/b", status: "in_progress" },
    { ref: "striking:/c", status: "approved" },
    { ref: "decay:/d", status: "proposed" },
    { ref: "gap:top", status: "approved" },
    { ref: "striking:/e", status: "rejected" },
  ];
  assert.deepEqual(resolveStale(open, new Set(), []), []);
  const out = resolveStale(open, new Set(["striking:/c"]), [PREFIX.striking, PREFIX.lowctr, PREFIX.cannibal]);
  assert.deepEqual(out, [{ ref: "striking:/a", to: "remove" }, { ref: "striking:/b", to: "done" }]);
});

test("đo kết quả khi kỳ 28 ngày nằm trọn sau ngày hoàn thành; việc vừa xong chưa mở lại", () => {
  const done = new Date("2026-11-01T09:30:00Z");
  assert.equal(canMeasure(done, "2026-11-27"), false);
  assert.equal(canMeasure(done, "2026-11-28"), true);
  assert.equal(coolingDown("done", done, new Date("2026-12-05T00:00:00Z")), true);
  assert.equal(coolingDown("done", done, new Date("2027-01-05T00:00:00Z")), false);
  assert.equal(coolingDown("approved", null), false);
});

test("hai kỳ 28 ngày liền nhau, không chồng lên nhau", () => {
  assert.deepEqual(windows(new Date("2026-12-03T05:00:00Z")), [
    { from: "2026-11-06", to: "2026-12-03" },
    { from: "2026-10-09", to: "2026-11-05" },
  ]);
});
