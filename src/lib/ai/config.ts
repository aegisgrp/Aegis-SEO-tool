// Cấu hình AI của app: khóa đã lưu, kết nối nào đang dùng được, tác vụ nào chạy bằng model nào.
import { existsSync } from "node:fs";
import path from "node:path";
import { aiFlag, env } from "../env";
import { getSetting, setSetting } from "../settings";
import { maskSecret, seal, unseal } from "../secrets";
import type { Actor } from "./actor";
import { CONNECTIONS, CONN_IDS, DEFAULT_MODEL, taskOf, type ConnId, type Route } from "./catalog";
import { cliHome } from "./cli";
import { claudeCliLoggedIn, codexCliLoggedIn } from "./sub";

export type SecretName = "claude-api" | "claude-sub" | "gpt-api";
export type SubConn = "claude-sub" | "gpt-sub";

export type AiConfig = {
  /** Khóa đã mã hóa, lưu qua trang Mô hình AI. */
  keys: Partial<Record<SecretName, string>>;
  /** Email của người đã kết nối gói đăng ký. */
  owner: Partial<Record<SubConn, string>>;
  /**
   * Bật: chỉ việc do chủ tài khoản bấm chạy (và lịch tự động) mới dùng gói đăng ký, người khác dùng API key.
   * Tắt (mặc định): mọi tài khoản đăng nhập app đều dùng gói đăng ký, vì các tài khoản đó đều là của một người.
   */
  ownerOnly: boolean;
  defaultRoute: Route | null;
  routes: Record<string, Route>;
  /** Gói đăng ký lỗi hoặc hết hạn mức thì tự chuyển sang API key. */
  fallback: boolean;
  tests: Partial<Record<ConnId, { ok: boolean; at: string; msg: string }>>;
};

const EMPTY: AiConfig = { keys: {}, owner: {}, ownerOnly: false, defaultRoute: null, routes: {}, fallback: true, tests: {} };
const KEY = "ai";

let cache: { cfg: AiConfig; t: number } | null = null;
export async function loadConfig(fresh = false): Promise<AiConfig> {
  if (!fresh && cache && Date.now() - cache.t < 10_000) return cache.cfg;
  const saved = await getSetting<Partial<AiConfig>>(KEY, {});
  const cfg: AiConfig = { ...EMPTY, ...saved, keys: { ...saved.keys }, owner: { ...saved.owner }, routes: { ...saved.routes }, tests: { ...saved.tests } };
  cache = { cfg, t: Date.now() };
  return cfg;
}

export async function updateConfig(change: (cfg: AiConfig) => void): Promise<AiConfig> {
  const cfg = structuredClone(await loadConfig(true));
  change(cfg);
  await setSetting(KEY, cfg);
  cache = { cfg, t: Date.now() };
  cliCache.clear();
  return cfg;
}

const ENV_SECRET: Record<SecretName, () => string> = {
  "claude-api": () => env.anthropicKey,
  "claude-sub": () => env.claudeSubToken,
  "gpt-api": () => env.openaiKey,
};

/** Khóa đang dùng: bản lưu trong app trước, rồi tới .env. */
export function secretOf(cfg: AiConfig, name: SecretName): { value: string; source: "app" | "env" } | null {
  const fromApp = unseal(cfg.keys[name]);
  if (fromApp) return { value: fromApp, source: "app" };
  const fromEnv = ENV_SECRET[name]();
  return fromEnv ? { value: fromEnv, source: "env" } : null;
}

export function sealSecret(value: string) {
  return seal(value);
}

// Hỏi công cụ dòng lệnh xem đã đăng nhập chưa thì chậm, nên nhớ kết quả 60 giây.
const cliCache = new Map<string, { ok: boolean; t: number }>();
async function cached(name: string, check: () => Promise<boolean>): Promise<boolean> {
  const hit = cliCache.get(name);
  if (hit && Date.now() - hit.t < 60_000) return hit.ok;
  const ok = await check();
  cliCache.set(name, { ok, t: Date.now() });
  return ok;
}
export function clearCliCache() {
  cliCache.clear();
}

export type ConnStatus = {
  id: ConnId;
  connected: boolean;
  /** app: lưu qua trang này. env: trong file .env. cli: công cụ trên máy đã đăng nhập sẵn. */
  source: "app" | "env" | "cli" | null;
  /** 4 ký tự cuối của khóa. */
  hint: string | null;
  owner: string | null;
};

export async function statuses(cfg?: AiConfig): Promise<Record<ConnId, ConnStatus>> {
  const c = cfg ?? (await loadConfig());
  const fromSecret = (id: ConnId, name: SecretName): ConnStatus => {
    const s = secretOf(c, name);
    return { id, connected: Boolean(s), source: s?.source ?? null, hint: s ? maskSecret(s.value) : null, owner: null };
  };
  const claudeSub = fromSecret("claude-sub", "claude-sub");
  // Chạy trên máy cá nhân (không đặt AI_HOME): dùng luôn đăng nhập sẵn có của Claude Code nếu có
  if (!claudeSub.connected && !env.aiHome && (await cached("claude", () => claudeCliLoggedIn(null)))) {
    claudeSub.connected = true;
    claudeSub.source = "cli";
  }
  claudeSub.owner = c.owner["claude-sub"] ?? null;

  const home = cliHome("codex");
  const codexIn = home ? existsSync(path.join(home, "auth.json")) : await cached("codex", codexCliLoggedIn);
  const gptSub: ConnStatus = { id: "gpt-sub", connected: codexIn, source: codexIn ? "cli" : null, hint: null, owner: c.owner["gpt-sub"] ?? null };

  const out = { "claude-sub": claudeSub, "claude-api": fromSecret("claude-api", "claude-api"), "gpt-sub": gptSub, "gpt-api": fromSecret("gpt-api", "gpt-api") };
  aiFlag.ready = CONN_IDS.some((id) => out[id].connected);
  return out;
}

/** Gọi ở đầu mỗi request và mỗi job để cờ features.ai phản ánh đúng cấu hình trong database. */
export async function refreshAiFlag(): Promise<boolean> {
  try {
    await statuses();
  } catch {
    /* database chưa sẵn sàng: giữ giá trị theo .env */
  }
  return aiFlag.ready;
}

function apiModelFor(from: Route, target: ConnId): string {
  if (CONNECTIONS[from.conn].provider === CONNECTIONS[target].provider && from.model) return from.model;
  return target === "claude-api" ? env.claudeModel : DEFAULT_MODEL[target];
}

/** Khi chưa chọn gì: dùng kết nối đầu tiên đang có, ưu tiên API key của Claude như trước đây. */
function implicitRoute(st: Record<ConnId, ConnStatus>): Route | null {
  for (const id of ["claude-api", "gpt-api", "claude-sub", "gpt-sub"] as ConnId[]) {
    if (st[id].connected) return { conn: id, model: id === "claude-api" ? env.claudeModel : DEFAULT_MODEL[id] };
  }
  return null;
}

/** Khi bật "chỉ chủ tài khoản": gói đăng ký chỉ chạy cho chủ tài khoản hoặc lịch tự động. */
export function ownerAllows(cfg: AiConfig, conn: ConnId, actor: Actor): boolean {
  if (CONNECTIONS[conn].via !== "sub" || !cfg.ownerOnly) return true;
  const owner = cfg.owner[conn as SubConn];
  return !actor.email || !owner || actor.email.toLowerCase() === owner.toLowerCase();
}

export type Plan = {
  /** Các cách chạy theo thứ tự thử. Rỗng = không có kết nối nào dùng được cho việc này. */
  attempts: Route[];
  /** Cách đã chọn trong trang Mô hình AI (hoặc mặc định ngầm). */
  chosen: Route | null;
  /** Lý do cách đã chọn không được dùng, khi không còn cách nào khác. */
  blocked: string | null;
};

export function planRoutes(cfg: AiConfig, st: Record<ConnId, ConnStatus>, taskId: string, actor: Actor): Plan {
  const task = taskOf(taskId);
  const chosen = cfg.routes[taskId] ?? cfg.defaultRoute ?? implicitRoute(st);
  if (!chosen) return { attempts: [], chosen: null, blocked: null };
  const isSub = CONNECTIONS[chosen.conn].via === "sub";
  let blocked: string | null = null;
  if (!st[chosen.conn].connected) blocked = `${CONNECTIONS[chosen.conn].label} chưa kết nối.`;
  else if (isSub && task?.apiOnly) blocked = task.apiOnly;
  else if (isSub && !ownerAllows(cfg, chosen.conn, actor)) blocked = "Việc này đang đặt chạy bằng gói đăng ký và trang Mô hình AI đang bật \"chỉ chủ tài khoản\", nên chỉ chủ tài khoản bấm chạy được. Nhờ quản trị viên tắt ô đó hoặc thêm API key.";

  const attempts: Route[] = blocked ? [] : [chosen];
  // Chỉ chuyển sang API key khi cách đã chọn là gói đăng ký: không dùng được, hoặc chạy lỗi và đã bật tự chuyển
  if (isSub && (blocked || cfg.fallback)) {
    const same = chosen.conn === "claude-sub" ? "claude-api" : "gpt-api";
    const other = same === "claude-api" ? "gpt-api" : "claude-api";
    for (const id of [same, other] as ConnId[]) if (st[id].connected) attempts.push({ conn: id, model: apiModelFor(chosen, id) });
  }
  return { attempts, chosen, blocked: attempts.length ? null : blocked };
}
