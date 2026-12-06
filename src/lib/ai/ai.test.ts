import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { AI_TASKS, CONNECTIONS, MODELS, PRICES, parseRoute, routeValue, type ConnId } from "./catalog";
import { jsonSchemaOf, parseLoose, strictify, parseJsonText } from "./schema";
import { planRoutes, type AiConfig, type ConnStatus } from "./config";
import { seal, unseal, maskSecret } from "../secrets";

const cfg = (over: Partial<AiConfig> = {}): AiConfig => ({ keys: {}, owner: {}, ownerOnly: false, defaultRoute: null, routes: {}, fallback: true, tests: {}, ...over });
const st = (on: ConnId[]): Record<ConnId, ConnStatus> =>
  Object.fromEntries((Object.keys(CONNECTIONS) as ConnId[]).map((id) => [id, { id, connected: on.includes(id), source: on.includes(id) ? "app" : null, hint: null, owner: null }])) as Record<ConnId, ConnStatus>;
const OWNER = { email: "chu@aegis.test" };
const STAFF = { email: "nhanvien@aegis.test" };
const SYSTEM = { email: null };

test("mọi model API đều có giá, mọi tác vụ có tên và nơi dùng", () => {
  for (const id of ["claude-api", "gpt-api"] as ConnId[]) for (const m of MODELS[id]) assert.ok(PRICES[m.id], `thiếu giá ${m.id}`);
  for (const t of AI_TASKS) assert.ok(t.label && t.where, t.id);
  assert.equal(new Set(AI_TASKS.map((t) => t.id)).size, AI_TASKS.length);
});

test("đọc và ghi lựa chọn kết nối|model", () => {
  assert.deepEqual(parseRoute(routeValue({ conn: "claude-sub", model: "claude-opus-5-5" })), { conn: "claude-sub", model: "claude-opus-5-5" });
  assert.deepEqual(parseRoute("gpt-sub|"), { conn: "gpt-sub", model: "" });
  assert.equal(parseRoute("claude-api|"), null);
  assert.equal(parseRoute("la|gpt"), null);
  assert.equal(parseRoute("gpt-api|a b; rm"), null);
});

test("chưa chọn gì thì dùng API key Claude như trước đây", () => {
  const p = planRoutes(cfg(), st(["claude-api", "claude-sub"]), "content.brief", STAFF);
  assert.equal(p.attempts[0].conn, "claude-api");
});

test("mặc định mọi tài khoản đăng nhập đều dùng được gói đăng ký", () => {
  const c = cfg({ defaultRoute: { conn: "claude-sub", model: "claude-opus-5-5" }, owner: { "claude-sub": "chu@aegis.test" } });
  for (const who of [OWNER, STAFF, SYSTEM]) assert.equal(planRoutes(c, st(["claude-sub"]), "content.brief", who).attempts[0].conn, "claude-sub");
});

test("bật chỉ chủ tài khoản: gói đăng ký chỉ chạy cho chủ tài khoản và lịch tự động", () => {
  const c = cfg({ ownerOnly: true, defaultRoute: { conn: "claude-sub", model: "claude-opus-5-5" }, owner: { "claude-sub": "chu@aegis.test" } });
  const on = st(["claude-sub", "claude-api"]);
  assert.equal(planRoutes(c, on, "content.brief", OWNER).attempts[0].conn, "claude-sub");
  assert.equal(planRoutes(c, on, "content.brief", SYSTEM).attempts[0].conn, "claude-sub");
  // Nhân viên bấm: chạy bằng API key, cùng model
  assert.deepEqual(planRoutes(c, on, "content.brief", STAFF).attempts, [{ conn: "claude-api", model: "claude-opus-5-5" }]);
  // Không có API key: bị chặn, có lý do
  const blocked = planRoutes(c, st(["claude-sub"]), "content.brief", STAFF);
  assert.equal(blocked.attempts.length, 0);
  assert.match(blocked.blocked ?? "", /chủ tài khoản/);
});

test("trợ lý luôn chạy bằng API key, kể cả với chủ tài khoản", () => {
  const c = cfg({ defaultRoute: { conn: "gpt-sub", model: "" }, owner: { "gpt-sub": "chu@aegis.test" } });
  const p = planRoutes(c, st(["gpt-sub", "gpt-api", "claude-api"]), "assistant.chat", OWNER);
  assert.deepEqual(p.attempts.map((r) => r.conn), ["gpt-api", "claude-api"]);
  assert.equal(p.attempts[0].model, "gpt-6.2-sol");
  assert.equal(planRoutes(c, st(["gpt-sub"]), "assistant.chat", OWNER).attempts.length, 0);
});

test("tự chuyển sang API key chỉ khi bật, và chỉ khi lựa chọn là gói đăng ký", () => {
  const sub = { conn: "claude-sub" as const, model: "claude-sonnet-5-5" };
  const on = st(["claude-sub", "claude-api", "gpt-api"]);
  assert.deepEqual(planRoutes(cfg({ defaultRoute: sub }), on, "report.summary", OWNER).attempts.map((r) => r.conn), ["claude-sub", "claude-api", "gpt-api"]);
  assert.deepEqual(planRoutes(cfg({ defaultRoute: sub, fallback: false }), on, "report.summary", OWNER).attempts.map((r) => r.conn), ["claude-sub"]);
  assert.deepEqual(planRoutes(cfg({ defaultRoute: { conn: "gpt-api", model: "gpt-6-luna" } }), on, "report.summary", OWNER).attempts, [{ conn: "gpt-api", model: "gpt-6-luna" }]);
  // Lựa chọn riêng của tác vụ thắng mặc định
  const c = cfg({ defaultRoute: sub, routes: { "report.summary": { conn: "gpt-api", model: "gpt-6-luna" } } });
  assert.equal(planRoutes(c, on, "report.summary", OWNER).attempts[0].conn, "gpt-api");
  assert.equal(planRoutes(c, on, "content.brief", OWNER).attempts[0].conn, "claude-sub");
});

test("schema strict: mọi trường bắt buộc, trường tùy chọn cho phép null và được bỏ khi kiểm", () => {
  const schema = z.object({ ten: z.string().min(1).max(80), viec: z.array(z.object({ a: z.string(), ghi_chu: z.string().optional() })), muc: z.enum(["cao", "thap"]) });
  const s = strictify(jsonSchemaOf(schema));
  assert.deepEqual(s.required, ["ten", "viec", "muc"]);
  assert.equal(s.additionalProperties, false);
  assert.equal(s.properties.ten.maxLength, undefined);
  const item = s.properties.viec.items;
  assert.deepEqual(item.required, ["a", "ghi_chu"]);
  assert.deepEqual(item.properties.ghi_chu.anyOf.at(-1), { type: "null" });
  const out = parseLoose(schema, { ten: "x", viec: [{ a: "1", ghi_chu: null }], muc: "cao" });
  assert.deepEqual(out.viec[0], { a: "1" });
  assert.throws(() => parseLoose(schema, { ten: "x" }));
  assert.deepEqual(parseJsonText('```json\n{"a":1}\n```'), { a: 1 });
});

test("mã hóa khóa: đọc lại đúng, sai khóa thì không đọc được", () => {
  process.env.SECRETS_KEY = "khoa-thu-nghiem-0123456789";
  const sealed = seal("khoa-gia-chi-de-thu-1234");
  assert.ok(!sealed.includes("chi-de-thu"));
  assert.equal(unseal(sealed), "khoa-gia-chi-de-thu-1234");
  assert.equal(maskSecret("khoa-gia-chi-de-thu-1234"), "••••1234");
  process.env.SECRETS_KEY = "khoa-khac-hoan-toan-9876543210";
  assert.equal(unseal(sealed), null);
  delete process.env.SECRETS_KEY;
});
