import { test } from "node:test";
import assert from "node:assert/strict";
import { decideStatus, defaultUsage, negativeTerms, parseServicesText } from "./qualify";

test("chỉ đổi trạng thái từ khóa còn là ứng viên", () => {
  assert.equal(decideStatus("candidate", "off", "info"), "rejected");
  assert.equal(decideStatus("candidate", "core", "hire"), "approved");
  assert.equal(decideStatus("candidate", "core", "compare"), "approved");
  assert.equal(decideStatus("candidate", "core", "research"), null);
  assert.equal(decideStatus("candidate", "adjacent", "hire"), null);
  // Quyết định của người dùng giữ nguyên
  assert.equal(decideStatus("approved", "off", "info"), null);
  assert.equal(decideStatus("rejected", "core", "hire"), null);
});

test("cách dùng mặc định theo mức phù hợp và nhu cầu", () => {
  assert.equal(defaultUsage("core", "hire"), "ads");
  assert.equal(defaultUsage("core", "compare"), "page");
  assert.equal(defaultUsage("core", "research"), "blog");
  assert.equal(defaultUsage("adjacent", "hire"), "blog");
  assert.equal(defaultUsage("off", "hire"), "skip");
});

test("từ phủ định: chỉ lấy từ không xuất hiện trong từ khóa quảng cáo", () => {
  const neg = negativeTerms(
    ["mẫu hợp đồng thuê nhà", "mẫu đơn ly hôn word", "tải mẫu đơn ly hôn", "luật sư là gì", "phí luật sư miễn phí"],
    ["dịch vụ luật sư ly hôn", "luật sư tư vấn miễn phí"],
  );
  const terms = neg.map((n) => n.term);
  assert.deepEqual(neg[0], { term: "mẫu", count: 3 });
  assert.ok(terms.includes("word") && terms.includes("tải") && terms.includes("là gì"));
  assert.ok(!terms.includes("miễn phí"), "từ có trong từ khóa quảng cáo thì không được phủ định");
  // Không khớp nửa chữ: "mẫu" không khớp "mẫuu"
  assert.deepEqual(negativeTerms(["mẫuu abc"], []), []);
});

test("đọc danh sách dịch vụ nhập tay", () => {
  assert.deepEqual(parseServicesText("Thành lập công ty | https://a.vn/tlct\n\n Luật sư ly hôn \nX | không-phải-url"), [
    { name: "Thành lập công ty", url: "https://a.vn/tlct", seeds: [] },
    { name: "Luật sư ly hôn", url: null, seeds: [] },
    { name: "X", url: null, seeds: [] },
  ]);
});
