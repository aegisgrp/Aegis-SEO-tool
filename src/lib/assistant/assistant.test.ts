import { test } from "node:test";
import assert from "node:assert/strict";
import { KNOWLEDGE } from "./knowledge";
import { ASSISTANT_SYSTEM } from "./prompt";
import { pageLabel } from "./context";
import { MENU, PAGES, ADMIN_MENU, COMMON_MENU, pageOf } from "../menu";
import { REQUESTS } from "../client-requests";

test("tài liệu của trợ lý nhắc đủ mọi mục menu và mọi yêu cầu gửi khách", () => {
  for (const i of PAGES) assert.ok(KNOWLEDGE.includes(`"${i.label}" (/p/ID${i.path})`), `thiếu menu ${i.label}`);
  for (const g of MENU) for (const s of g.items) if (s.tabs.length > 1) assert.ok(KNOWLEDGE.includes(`mục "${s.label}"`), `thiếu mục ${s.label}`);
  for (const m of [...ADMIN_MENU, ...COMMON_MENU]) assert.ok(KNOWLEDGE.includes(`"${m.label}" (${m.path})`), `thiếu menu ${m.label}`);
  for (const r of REQUESTS) assert.ok(KNOWLEDGE.includes(r.title), `thiếu yêu cầu ${r.title}`);
});

test("mỗi trang trong menu project có một mục mô tả riêng trong tài liệu", () => {
  for (const i of PAGES) assert.ok(KNOWLEDGE.includes(`\n## ${i.label} (/p/ID${i.path})`), `chưa mô tả trang ${i.label}`);
});

test("system prompt đủ dài để được cache và không chứa thông tin nhạy cảm", () => {
  assert.ok(ASSISTANT_SYSTEM.length > 12000 && ASSISTANT_SYSTEM.length < 60000, `độ dài ${ASSISTANT_SYSTEM.length}`);
  assert.doesNotMatch(ASSISTANT_SYSTEM, /sk-ant-[a-z]+[0-9]{2}-|APP_PASSWORD|AUTH_SECRET|@gmail\.com|148\.113\./);
});

test("nhận ra tên trang từ đường dẫn", () => {
  assert.equal(pageLabel("/p/3/brand"), "Thương hiệu và MXH");
  assert.equal(pageLabel("/p/3"), "Tổng quan");
  assert.equal(pageLabel("/p/3/proposal/7"), "Proposal");
  assert.equal(pageLabel("/p/3/google"), "Kết nối Google");
  assert.equal(pageLabel("/p/3/log"), "Nhật ký");
  assert.equal(pageOf("/approval/5")?.label, "Duyệt và bàn giao");
  assert.equal(pageOf("/improve/2")?.label, "Đề xuất và lộ trình");
  assert.equal(pageOf("/audit/check/9")?.label, "Website");
  assert.equal(pageOf("/khong-co"), undefined);
  assert.equal(pageLabel("/setup"), "Kết nối dữ liệu");
  assert.equal(pageLabel("/"), "Tất cả project");
});
