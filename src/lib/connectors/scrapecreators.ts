// ScrapeCreators: số liệu công khai của các kênh mạng xã hội (không đăng nhập). 1 credit cho mỗi lượt gọi.
import { env, features } from "../env";
import { assertBudget, recordUsage } from "../usage";
import { fixture } from "../social/fixtures";

const BASE = "https://api.scrapecreators.com";
/** Giá ước tính mỗi credit: gói 47 USD cho 25.000 credit. */
export const CREDIT_USD = 47 / 25000;

export class ScrapeCreatorsDisabledError extends Error {
  constructor() {
    super("Chưa cấu hình ScrapeCreators (SCRAPECREATORS_API_KEY trong .env).");
  }
}

const MESSAGES: Record<number, string> = {
  400: "yêu cầu không hợp lệ (kiểm tra lại đường dẫn kênh)",
  401: "API key không đúng",
  402: "hết credit, cần nạp thêm",
  403: "không được phép truy cập",
  404: "không tìm thấy kênh (có thể đã đổi tên hoặc để riêng tư)",
  429: "gọi quá nhanh, thử lại sau",
};

export async function scGet(path: string, params: Record<string, string | undefined>, projectId: number | null, op: string): Promise<any> {
  if (env.socialFixtures) return fixture(path, params);
  if (!features.scrapecreators) throw new ScrapeCreatorsDisabledError();
  await assertBudget(projectId);
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { "x-api-key": env.scrapeCreatorsKey }, signal: AbortSignal.timeout(60000) });
  const j: any = await res.json().catch(() => null);
  await recordUsage(projectId, "scrapecreators", op, res.ok ? CREDIT_USD : 0, 1);
  if (!res.ok) throw new Error(`ScrapeCreators: ${MESSAGES[res.status] ?? `lỗi ${res.status}`}`);
  if (j && j.success === false) throw new Error(`ScrapeCreators: ${String(j.message ?? j.error ?? "không lấy được dữ liệu").slice(0, 160)}`);
  return j;
}
