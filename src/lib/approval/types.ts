// Duyệt và bàn giao: kiểu dữ liệu dùng chung cho trang nhân viên, trang khách duyệt, file xuất và nghiệm thu.

export type Section = "web" | "content";
export type ItemKind = "tags" | "fix" | "minor" | "custom" | "topic";
export type Decision = "approve" | "revise" | "reject";

export const DECISIONS: Decision[] = ["approve", "revise", "reject"];
export const DECISION_LABEL: Record<Decision, string> = { approve: "Duyệt", revise: "Cần sửa", reject: "Bỏ" };
export const ROUND_STATUS: Record<string, { label: string; tone?: "good" | "warn" | "bad" | "info" }> = {
  queued: { label: "Đang soạn", tone: "info" },
  draft: { label: "Nháp, chưa gửi khách" },
  sent: { label: "Đã gửi khách", tone: "warn" },
  locked: { label: "Đã chốt", tone: "good" },
  failed: { label: "Lỗi", tone: "bad" },
};
export const SECTION_LABEL: Record<Section, string> = { web: "Sửa các trang đang có trên website", content: "Chủ đề bài viết mới" };

/** Một dòng trong bảng tiêu đề và mô tả (việc "tags"). */
export type TagRow = {
  url: string;
  /** Câu người dùng hay gõ khi tìm chủ đề của trang (nếu đã tra). */
  query?: string | null;
  oldTitle: string | null;
  oldMeta: string | null;
  title: string;
  meta: string;
  issue?: string;
};

export type WebBody = {
  why?: string;
  steps?: string[];
  verify?: string;
  owner?: string;
  severity?: string;
  effort?: string;
  /** Trang ví dụ hoặc danh sách trang cần sửa (việc "fix"). */
  pages?: { url: string; detail?: string }[];
  /** Bảng tiêu đề và mô tả (việc "tags"). */
  rows?: TagRow[];
  /** Các việc nhỏ gom lại (việc "minor"). */
  list?: { title: string; fix: string; examples: string[] }[];
  /** Mô tả tự do (việc "custom"). */
  text?: string;
};

export type TopicBody = {
  pillar: string;
  mainKeyword: string;
  subKeywords: string[];
  volume: number | null;
  seoTitle: string;
  meta: string;
  format: string;
  angle?: string;
};

export type ApprovalItem = {
  id: number;
  round_id: number;
  section: Section;
  kind: ItemKind;
  ord: number;
  ref: string | null;
  title: string;
  body: WebBody & Partial<TopicBody>;
  decision: Decision | null;
  comment: string | null;
  decided_by: string | null;
  decided_at: Date | string | null;
  revised_by: string | null;
  revised_at: Date | string | null;
};

export type RoundSettings = {
  /** Số bài mỗi tuần (1 đến 7). */
  postsPerWeek: number;
  /** Số tuần của kế hoạch bài viết. */
  weeks: number;
  /** Ngày đăng bài đầu tiên, dạng yyyy-mm-dd. */
  startDate: string;
  /** Kênh đăng ghi vào cột Platform. */
  platform: string;
};

export const DEFAULT_SETTINGS: RoundSettings = { postsPerWeek: 3, weeks: 8, startDate: "", platform: "Website" };

export type VerifyRow = { url: string; ok: boolean; title: { want: string; got: string | null; ok: boolean }; meta: { want: string; got: string | null; ok: boolean }; status: number };
export type VerifyItem = { itemId: number; title: string; state: "ok" | "open" | "unknown"; note: string };
export type VerifyResult = {
  at: string;
  rows: VerifyRow[];
  items: VerifyItem[];
  /** Audit dùng để kiểm các việc khác (phải chạy sau lúc chốt). */
  auditRunId: number | null;
  auditAt: string | null;
};
