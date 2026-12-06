"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/users";
import { env } from "@/lib/env";
import { canStoreSecrets } from "@/lib/secrets";
import { testConnection } from "@/lib/ai";
import { AI_TASKS, CONNECTIONS, parseRoute, type ConnId, type Route } from "@/lib/ai/catalog";
import { loadConfig, sealSecret, statuses, updateConfig, type SecretName, type SubConn } from "@/lib/ai/config";
import { cancelCodexLogin, codexLogout, startCodexLogin } from "@/lib/ai/codex-login";

const back = (kind: "ok" | "err", msg: string): never => {
  revalidatePath("/models");
  redirect(`/models?${kind}=${encodeURIComponent(msg)}`);
};

const SECRETS: SecretName[] = ["claude-api", "claude-sub", "gpt-api"];
const isConn = (v: unknown): v is ConnId => typeof v === "string" && v in CONNECTIONS;

function checkFormat(name: SecretName, value: string): string | null {
  if (value.length < 20 || value.length > 600 || /\s/.test(value)) return "Mã vừa dán không đúng định dạng. Sao chép lại cho đủ, không có khoảng trắng.";
  if (name === "claude-api" && value.startsWith("sk-ant-oat")) return "Đây là mã của gói đăng ký, không phải API key. Dán nó vào ô gói đăng ký Claude.";
  if (name === "claude-sub" && !value.startsWith("sk-ant-oat")) return "Mã của gói đăng ký bắt đầu bằng sk-ant-oat. Chạy lại lệnh claude setup-token rồi sao chép mã nó in ra.";
  if (name === "gpt-api" && !value.startsWith("sk-")) return "API key của OpenAI bắt đầu bằng sk-.";
  return null;
}

async function recordTest(conn: ConnId) {
  const res = await testConnection(conn);
  await updateConfig((c) => {
    c.tests[conn] = { ok: res.ok, at: new Date().toISOString(), msg: res.msg };
  });
  return res;
}

/** Bỏ các lựa chọn đang trỏ tới kết nối không còn dùng được. */
async function pruneRoutes() {
  const st = await statuses(await loadConfig(true));
  await updateConfig((c) => {
    if (c.defaultRoute && !st[c.defaultRoute.conn].connected) c.defaultRoute = null;
    for (const [task, r] of Object.entries(c.routes)) if (!st[r.conn].connected) delete c.routes[task];
  });
}

export async function saveSecret(fd: FormData) {
  const admin = await requireAdmin();
  const name = String(fd.get("name")) as SecretName;
  const value = String(fd.get("value") ?? "").trim();
  if (!SECRETS.includes(name)) back("err", "Yêu cầu không hợp lệ.");
  if (!canStoreSecrets()) back("err", "Máy chủ chưa có AUTH_SECRET nên chưa lưu được khóa trong app. Đặt khóa trong file .env thay thế.");
  const bad = checkFormat(name, value);
  if (bad) back("err", bad);
  const before = await loadConfig(true);
  await updateConfig((c) => {
    c.keys[name] = sealSecret(value);
    if (name === "claude-sub") c.owner["claude-sub"] = admin.email.toLowerCase();
  });
  const res = await testConnection(name);
  // Gọi thử không được thì trả lại khóa cũ: không để một khóa hỏng hiện là "Đã kết nối"
  await updateConfig((c) => {
    if (res.ok) c.tests[name] = { ok: true, at: new Date().toISOString(), msg: res.msg };
    else {
      if (before.keys[name]) c.keys[name] = before.keys[name];
      else delete c.keys[name];
      if (name === "claude-sub") {
        if (before.owner["claude-sub"]) c.owner["claude-sub"] = before.owner["claude-sub"];
        else delete c.owner["claude-sub"];
      }
    }
  });
  back(res.ok ? "ok" : "err", res.ok ? `Đã lưu ${CONNECTIONS[name].label}. ${res.msg}` : `Chưa lưu vì gọi thử không được: ${res.msg}`);
}

export async function removeSecret(fd: FormData) {
  await requireAdmin();
  const name = String(fd.get("name")) as SecretName;
  if (!SECRETS.includes(name)) back("err", "Yêu cầu không hợp lệ.");
  await updateConfig((c) => {
    delete c.keys[name];
    delete c.tests[name];
    if (name === "claude-sub") delete c.owner["claude-sub"];
  });
  await pruneRoutes();
  back("ok", `Đã gỡ ${CONNECTIONS[name].label} khỏi app.`);
}

export async function testConn(fd: FormData) {
  await requireAdmin();
  const conn = fd.get("conn");
  if (!isConn(conn)) return back("err", "Yêu cầu không hợp lệ.");
  const res = await recordTest(conn);
  back(res.ok ? "ok" : "err", `${CONNECTIONS[conn].label}: ${res.msg}`);
}

/** Người đang đăng nhập nhận mình là chủ tài khoản gói đăng ký này. */
export async function claimOwner(fd: FormData) {
  const admin = await requireAdmin();
  const conn = String(fd.get("conn")) as SubConn;
  if (conn !== "claude-sub" && conn !== "gpt-sub") back("err", "Yêu cầu không hợp lệ.");
  await updateConfig((c) => {
    c.owner[conn] = admin.email.toLowerCase();
  });
  back("ok", `Đã ghi nhận ${admin.email} là chủ tài khoản của ${CONNECTIONS[conn].label}.`);
}

export async function codexLoginStart() {
  const admin = await requireAdmin();
  if (!env.aiHome) back("err", "Máy này đang dùng đăng nhập Codex sẵn có. Đăng nhập hoặc đăng xuất bằng lệnh codex login trong terminal.");
  const s = await startCodexLogin();
  if (s.status === "failed") back("err", `Chưa bắt đầu đăng nhập được: ${s.error}`);
  await updateConfig((c) => {
    c.owner["gpt-sub"] = admin.email.toLowerCase();
  });
  revalidatePath("/models");
  redirect("/models#gpt");
}

export async function codexLoginCancel() {
  await requireAdmin();
  cancelCodexLogin();
  revalidatePath("/models");
  redirect("/models#gpt");
}

export async function codexLogoutAction() {
  await requireAdmin();
  if (!env.aiHome) back("err", "Máy này đang dùng đăng nhập Codex sẵn có. Đăng xuất bằng lệnh codex logout trong terminal.");
  await codexLogout();
  await updateConfig((c) => {
    delete c.owner["gpt-sub"];
    delete c.tests["gpt-sub"];
  });
  await pruneRoutes();
  back("ok", "Đã đăng xuất gói ChatGPT khỏi máy chủ.");
}

export async function saveRoutes(fd: FormData) {
  await requireAdmin();
  const st = await statuses(await loadConfig(true));
  const pick = (field: string, apiOnly: boolean): Route | null | "bad" => {
    const raw = String(fd.get(field) ?? "");
    if (!raw) return null;
    const r = parseRoute(raw);
    if (!r || !st[r.conn].connected) return "bad";
    if (apiOnly && CONNECTIONS[r.conn].via !== "api") return "bad";
    return r;
  };
  const def = pick("default", false);
  if (def === "bad") return back("err", "Lựa chọn mặc định không hợp lệ hoặc kết nối đó chưa sẵn sàng.");
  const routes: Record<string, Route> = {};
  for (const t of AI_TASKS) {
    const r = pick(`task:${t.id}`, Boolean(t.apiOnly));
    if (r === "bad") return back("err", `Lựa chọn cho "${t.label}" không hợp lệ.`);
    if (r) routes[t.id] = r;
  }
  await updateConfig((c) => {
    c.defaultRoute = def;
    c.routes = routes;
    c.fallback = fd.get("fallback") === "on";
    c.ownerOnly = fd.get("ownerOnly") === "on";
  });
  back("ok", "Đã lưu cách chạy cho các tác vụ AI.");
}
