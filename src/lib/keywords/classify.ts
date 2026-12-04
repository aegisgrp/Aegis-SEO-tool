import { fold } from "./text";

export type Intent = "informational" | "commercial" | "transactional" | "navigational";
export type Stage = "tim_hieu" | "lam_ro" | "chon_phuong_an" | "tim_don_vi";

export const STAGE_LABEL: Record<Stage, string> = {
  tim_hieu: "Tìm hiểu",
  lam_ro: "Làm rõ",
  chon_phuong_an: "Chọn phương án",
  tim_don_vi: "Tìm đơn vị",
};
export const INTENT_LABEL: Record<Intent, string> = {
  informational: "Thông tin",
  commercial: "Cân nhắc",
  transactional: "Giao dịch",
  navigational: "Điều hướng",
};

// Mẫu viết ở dạng không dấu (so với fold()).
const FIND_PROVIDER = [
  "dich vu", "cong ty luat", "cong ty tu van", "cong ty dich vu", "van phong luat", "luat su", "tu van", "uy tin", "bao gia", "tron goi", "hotline", "lien he", "thue", "dai ly", "o dau",
  "service", "services", "firm", "agency", "consultant", "consultancy", "lawyer", "lawyers", "attorney", "near me", "hire", "provider",
];
const CHOOSE = [
  "so sanh", "nen chon", "loai hinh", "tot nhat", "hay", "chi phi", "gia", "phi", "bao nhieu tien", "review", "danh gia", "top", "uu nhuoc diem",
  "vs", "versus", "compare", "comparison", "best", "types", "options", "cost", "price", "pricing", "fee", "fees", "cheapest", "alternatives",
];
const CLARIFY = [
  "thu tuc", "ho so", "dieu kien", "quy dinh", "quy trinh", "cac buoc", "bao lau", "thoi gian", "giay to", "mau", "huong dan", "cach", "luat", "nghi dinh", "thong tu",
  "how to", "requirements", "requirement", "process", "procedure", "documents", "steps", "timeline", "how long", "checklist", "regulations", "rules", "guide",
];
const LEARN = ["la gi", "what is", "what are", "dinh nghia", "khai niem", "loi ich", "co nen", "tai sao", "vi sao", "why", "meaning", "definition", "benefits", "overview"];
const BUY = ["mua", "dang ky", "buy", "order", "book", "register", "sign up", "apply"];

function has(f: string, list: string[]): boolean {
  const padded = ` ${f} `;
  return list.some((w) => padded.includes(` ${w} `));
}

export function classifyStage(keyword: string): Stage {
  const f = fold(keyword);
  if (has(f, FIND_PROVIDER)) return "tim_don_vi";
  if (has(f, LEARN)) return "tim_hieu";
  if (has(f, CHOOSE)) return "chon_phuong_an";
  if (has(f, CLARIFY)) return "lam_ro";
  return "tim_hieu";
}

export function classifyIntent(keyword: string, brandRoots: string[] = []): Intent {
  const f = fold(keyword);
  if (brandRoots.some((b) => b && b.length >= 3 && f.replace(/ /g, "").includes(b))) return "navigational";
  if (has(f, FIND_PROVIDER)) return "transactional";
  if (has(f, LEARN) || has(f, CLARIFY)) return has(f, CHOOSE) ? "commercial" : "informational";
  if (has(f, CHOOSE)) return "commercial";
  if (has(f, BUY)) return "transactional";
  return "informational";
}

/** Nhãn intent của DataForSEO đã trùng tên với Intent. */
export function normalizeIntent(label: string | null | undefined): Intent | null {
  if (!label) return null;
  const l = label.toLowerCase();
  return (["informational", "commercial", "transactional", "navigational"] as const).find((x) => x === l) ?? null;
}

const INTENT_W: Record<Intent, number> = { transactional: 1, commercial: 0.8, informational: 0.5, navigational: 0.3 };
const STAGE_W: Record<Stage, number> = { tim_don_vi: 1, chon_phuong_an: 0.85, lam_ro: 0.65, tim_hieu: 0.45 };

/**
 * Điểm ưu tiên 0..100. Xếp theo intent trước (thị trường ngách volume thường bằng 0),
 * rồi volume (thang log) và độ dễ (100 − độ khó).
 */
export function priorityScore(k: { intent: Intent | null; stage: Stage | null; volume: number | null; difficulty: number | null }): number {
  const intent = INTENT_W[k.intent ?? "informational"];
  const stage = STAGE_W[k.stage ?? "tim_hieu"];
  const vol = k.volume == null ? 0.35 : Math.min(1, Math.log10(k.volume + 10) / 4);
  const ease = k.difficulty == null ? 0.5 : 1 - Math.min(100, Math.max(0, k.difficulty)) / 100;
  return Math.round(100 * (0.35 * intent + 0.2 * stage + 0.3 * vol + 0.15 * ease));
}

export type PageType = "service" | "industry" | "guide" | "case_study" | "landing" | "other";
export const PAGE_TYPE_LABEL: Record<PageType, string> = {
  service: "Trang dịch vụ",
  industry: "Trang theo ngành",
  guide: "Bài hướng dẫn",
  case_study: "Case study",
  landing: "Landing page",
  other: "Khác",
};

const INDUSTRY = ["nganh", "linh vuc", "doanh nghiep fdi", "nha hang", "khach san", "san xuat", "thuong mai", "bat dong san", "giao duc", "y te", "cong nghe", "industry", "sector", "manufacturing", "restaurant", "retail", "startup", "startups", "for foreigners", "nguoi nuoc ngoai", "fdi"];
const CASE = ["case study", "kinh nghiem", "du an", "khach hang", "thanh cong", "success story", "example", "vi du"];

/** Gợi ý loại trang đích cho một cụm. */
export function suggestPageType(keywords: string[], stage: Stage | null, intent: Intent | null): PageType {
  const all = keywords.map(fold).join(" | ");
  if (has(all, CASE)) return "case_study";
  if (intent === "transactional" || stage === "tim_don_vi") return has(all, INDUSTRY) ? "industry" : "service";
  if (has(all, INDUSTRY) && stage === "chon_phuong_an") return "industry";
  return "guide";
}
