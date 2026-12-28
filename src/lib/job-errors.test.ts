import { test } from "node:test";
import assert from "node:assert/strict";
import { explainJobError } from "./job-errors";

test("lỗi tiếng Anh của dịch vụ được đổi thành câu dễ hiểu kèm việc cần làm", () => {
  const ai = explainJobError("400 Your credit balance is too low to access the Anthropic API. (request_id: req_1)", "/p/1");
  assert.match(ai.text, /hết tiền/);
  assert.equal(ai.fix?.href, "/models");
  assert.match(ai.raw!, /credit balance/);
  assert.match(explainJobError("401 Invalid bearer token (type: authentication_error)").text, /Khóa kết nối AI/);
  assert.equal(explainJobError("Google auth lỗi: invalid_grant", "/p/4").fix?.href, "/p/4/google");
  assert.match(explainJobError("DataForSEO serp: Task In Queue").text, /DataForSEO/);
  assert.match(explainJobError("fetch failed").text, /Mất kết nối/);
  assert.match(explainJobError("Website trả về HTTP 403").text, /Website của khách/);
});

test("lỗi app đã viết bằng tiếng Việt thì giữ nguyên; lỗi trống hay lạ có câu chung", () => {
  assert.equal(explainJobError("Chưa có lần audit nào hoàn thành. Chạy audit trước.").text, "Chưa có lần audit nào hoàn thành. Chạy audit trước.");
  assert.match(explainJobError(null).text, /không ghi lại lý do/);
  assert.match(explainJobError("TypeError: x is undefined").text, /lỗi kỹ thuật/);
});
