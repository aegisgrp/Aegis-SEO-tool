// Danh mục kết nối AI, model và các tác vụ AI của app. Không đọc database, dùng được ở mọi nơi.

export type ProviderId = "anthropic" | "openai";
export type Via = "sub" | "api";
export type ConnId = "claude-sub" | "claude-api" | "gpt-sub" | "gpt-api";

export type Connection = {
  id: ConnId;
  provider: ProviderId;
  via: Via;
  /** Tên hiện trong danh sách chọn. */
  label: string;
  /** Tên ghi vào bảng chi phí (api_usage.provider). */
  usage: string;
};

export const CONNECTIONS: Record<ConnId, Connection> = {
  "claude-sub": { id: "claude-sub", provider: "anthropic", via: "sub", label: "Claude, gói đăng ký", usage: "claude-sub" },
  "claude-api": { id: "claude-api", provider: "anthropic", via: "api", label: "Claude, API key", usage: "claude" },
  "gpt-sub": { id: "gpt-sub", provider: "openai", via: "sub", label: "ChatGPT, gói đăng ký", usage: "chatgpt-sub" },
  "gpt-api": { id: "gpt-api", provider: "openai", via: "api", label: "GPT, API key", usage: "openai" },
};
export const CONN_IDS = Object.keys(CONNECTIONS) as ConnId[];

export type Model = { id: string; label: string; note?: string };

const CLAUDE_MODELS: Model[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "viết và phân tích tốt nhất" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "cân bằng, rẻ bằng nửa Opus" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "nhanh và rẻ, hợp việc ngắn" },
];
const GPT_MODELS: Model[] = [
  { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", note: "mặc định OpenAI khuyên dùng" },
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", note: "rẻ bằng nửa Sol" },
  { id: "gpt-6-luna", label: "GPT-6 Luna", note: "nhanh và rẻ, hợp việc ngắn" },
  { id: "gpt-6.2-astra", label: "GPT-6.2 Astra", note: "mạnh nhất, đắt gấp 4 Sol" },
];

/** Model chọn được cho từng kết nối. Model rỗng của gói ChatGPT nghĩa là để Codex tự chọn theo gói. */
export const MODELS: Record<ConnId, Model[]> = {
  "claude-sub": CLAUDE_MODELS,
  "claude-api": CLAUDE_MODELS,
  "gpt-sub": [{ id: "", label: "Model mặc định của gói" }, ...GPT_MODELS],
  "gpt-api": GPT_MODELS,
};

export const DEFAULT_MODEL: Record<ConnId, string> = {
  "claude-sub": "claude-opus-5-5",
  "claude-api": "claude-opus-5-5",
  "gpt-sub": "",
  "gpt-api": "gpt-6.2-sol",
};

/** Giá USD cho 1 triệu token (vào, ra) khi gọi bằng API key. Cập nhật khi hãng đổi giá. */
export const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  "gpt-6.2-astra": [8, 40],
  "gpt-6.2-sol": [2, 10],
  "gpt-6.1-terra": [1, 5],
  "gpt-6-luna": [0.1, 0.5],
};
/** Model chưa có trong bảng giá thì tính theo model đắt của hãng đó để không báo thiếu chi phí. */
export function priceOf(provider: ProviderId, model: string): [number, number] {
  return PRICES[model] ?? (provider === "anthropic" ? PRICES["claude-opus-5-5"] : PRICES["gpt-6.2-astra"]);
}

export type AiTask = {
  id: string;
  label: string;
  /** Tác vụ này dùng ở đâu, viết cho người không rành kỹ thuật. */
  where: string;
  /** Có lý do thì tác vụ luôn chạy bằng API key. */
  apiOnly?: string;
};

export const AI_TASKS: AiTask[] = [
  { id: "audit.summary", label: "Tóm tắt kết quả audit", where: "Trang Website, sau mỗi lần audit" },
  { id: "audit.explain", label: "Giải thích lỗi theo từng site", where: "Trang chi tiết một lỗi, nút giải thích" },
  { id: "audit.title_query", label: "Đoán truy vấn người dùng hay tìm cho từng trang", where: "Quét website (so title với kết quả tìm kiếm) và Đề xuất sửa web" },
  { id: "recommend.steps", label: "Viết các bước làm cho đề xuất", where: "Đề xuất và lộ trình" },
  { id: "fixdoc.tags", label: "Đề xuất title và meta mới", where: "Đề xuất sửa web" },
  { id: "fixdoc.summary", label: "Tóm tắt tài liệu sửa web", where: "Đề xuất sửa web" },
  { id: "approval.topics", label: "Đặt chủ đề bài viết mới để khách duyệt", where: "Duyệt và bàn giao" },
  { id: "content.brief", label: "Soạn brief bài viết", where: "Nội dung" },
  { id: "trends.relevance", label: "Chấm mức liên quan của trend", where: "Trend" },
  { id: "keywords.qualify", label: "Lọc từ khóa theo dịch vụ của khách", where: "Từ khóa, nút Lọc theo dịch vụ" },
  { id: "brand.review", label: "Nhận xét nội dung mạng xã hội", where: "Thương hiệu và MXH" },
  { id: "proposal.narrative", label: "Viết nhận định trong proposal", where: "Proposal" },
  { id: "report.summary", label: "Tóm tắt báo cáo tháng", where: "Báo cáo" },
  {
    id: "assistant.chat",
    label: "Trợ lý hướng dẫn trong app",
    where: "Nút Hỏi trợ lý ở mọi trang",
    apiOnly: "Câu trả lời phải hiện ra từng chữ ngay khi hỏi. Gói đăng ký chưa làm được việc đó, nên việc này luôn chạy bằng API key.",
  },
];
export const TASK_IDS = AI_TASKS.map((t) => t.id);
export const taskOf = (id: string) => AI_TASKS.find((t) => t.id === id);

export type Route = { conn: ConnId; model: string };

/** Giá trị của ô chọn: "kết nối|model". */
export const routeValue = (r: Route) => `${r.conn}|${r.model}`;
export function parseRoute(v: string | null | undefined): Route | null {
  if (!v) return null;
  const i = v.indexOf("|");
  if (i < 0) return null;
  const conn = v.slice(0, i) as ConnId;
  const model = v.slice(i + 1).trim();
  if (!CONNECTIONS[conn] || model.length > 80 || !/^[\w.:-]*$/.test(model)) return null;
  if (!model && conn !== "gpt-sub") return null;
  return { conn, model };
}
export function routeLabel(r: Route): string {
  const m = MODELS[r.conn].find((x) => x.id === r.model);
  return `${CONNECTIONS[r.conn].label}: ${m?.label ?? r.model}`;
}
