// Phần tính toán không đụng cơ sở dữ liệu của Duyệt và bàn giao (để test được).
import type { ApprovalItem, RoundSettings } from "./types";
import { DEFAULT_SETTINGS } from "./types";

/** Giới hạn đặt cho tiêu đề và mô tả, dùng chung cho file content, file dev và ô sửa. */
export const TITLE_MAX = 60;
export const META_MIN = 140;
export const META_MAX = 155;

export function readSettings(raw: unknown): RoundSettings {
  const s = (raw ?? {}) as Partial<RoundSettings>;
  const int = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= lo ? Math.min(hi, n) : d;
  };
  return {
    postsPerWeek: int(s.postsPerWeek, 1, 7, DEFAULT_SETTINGS.postsPerWeek),
    weeks: int(s.weeks, 1, 26, DEFAULT_SETTINGS.weeks),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(s.startDate ?? "")) ? String(s.startDate) : "",
    platform: String(s.platform ?? "").trim().slice(0, 80) || DEFAULT_SETTINGS.platform,
  };
}

/** Thứ trong tuần đăng bài theo số bài mỗi tuần (0 = Chủ nhật). 3 bài thì thứ Hai, Tư, Sáu. */
export const WEEKDAYS: Record<number, number[]> = {
  1: [2],
  2: [2, 4],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 4, 5],
  6: [1, 2, 3, 4, 5, 6],
  7: [0, 1, 2, 3, 4, 5, 6],
};

/** Ngày đăng cho n bài, bắt đầu từ ngày đăng đầu tiên trở đi, theo thứ trong tuần cố định. Trả dạng yyyy-mm-dd. */
export function scheduleDates(startDate: string, postsPerWeek: number, n: number): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || n <= 0) return [];
  const days = new Set(WEEKDAYS[postsPerWeek] ?? WEEKDAYS[3]);
  const [y, m, d] = startDate.split("-").map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d));
  const out: string[] = [];
  for (let guard = 0; out.length < n && guard < 4000; guard++) {
    if (days.has(cur.getUTCDay())) out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

/** "2027-01-04" thành "4/1/2027" như sheet của team content. */
export const viDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d}/${m}/${y}`;
};

/** Lý do chưa chốt được: mục chưa có quyết định, hoặc mục "Cần sửa" mà Aegis chưa sửa theo góp ý. */
export function lockBlockers(items: Pick<ApprovalItem, "title" | "decision" | "revised_at">[]): string[] {
  const out: string[] = [];
  const open = items.filter((i) => !i.decision);
  const revise = items.filter((i) => i.decision === "revise");
  if (open.length) out.push(`${open.length} mục chưa có quyết định (Duyệt hoặc Bỏ).`);
  if (revise.length) out.push(`${revise.length} mục khách đánh "Cần sửa": sửa theo góp ý rồi bấm "Đã sửa, đưa vào file".`);
  return out;
}

/** Mục được đưa vào file bàn giao. */
export const included = <T extends Pick<ApprovalItem, "decision">>(items: T[]) => items.filter((i) => i.decision === "approve");

/** Số bài sẽ vào file content và đã có ngày đăng hay chưa. */
export function contentRowsPreview(items: Pick<ApprovalItem, "kind" | "decision">[], s: RoundSettings) {
  const count = included(items.filter((i) => i.kind === "topic")).length;
  return { count, dated: Boolean(s.startDate) };
}

/** Chuẩn hóa để so tiêu đề trên web với tiêu đề trong file: bỏ khác biệt về khoảng trắng, dấu nháy cong, mã HTML. */
export function normText(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFC");
}

export const sameText = (a: string | null | undefined, b: string | null | undefined) => normText(a) === normText(b);

/** Cảnh báo về độ dài cho một dòng tiêu đề và mô tả. */
export function tagWarnings(title: string, meta: string): string[] {
  const w: string[] = [];
  if (!title.trim()) w.push("thiếu tiêu đề");
  else if (title.trim().length > TITLE_MAX) w.push(`tiêu đề ${title.trim().length} ký tự (tối đa ${TITLE_MAX})`);
  const m = meta.trim().length;
  if (!m) w.push("thiếu mô tả");
  else if (m < META_MIN || m > META_MAX) w.push(`mô tả ${m} ký tự (nên ${META_MIN} đến ${META_MAX})`);
  const letters = title.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 12 && letters === letters.toUpperCase()) w.push("tiêu đề viết hoa toàn bộ");
  return w;
}

/** Ô "Keyword SEO" của sheet content: dòng từ khóa chính và dòng từ khóa phụ. */
export function keywordCell(main: string, subs: string[]): string {
  return [`- Chính: ${main}`, ...(subs.length ? [`- Phụ: ${subs.join(", ")}`] : [])].join("\n");
}

/** Tin nhắn mẫu gửi khách kèm link duyệt. */
export function clientMessage(brand: string, link: string, counts: { web: number; content: number }, agency: string): string {
  const parts = [
    counts.web ? `${counts.web} việc sửa các trang đang có trên website` : "",
    counts.content ? `${counts.content} chủ đề bài viết mới (bên mình đưa chủ đề và từ khóa, bên anh/chị viết nội dung để đảm bảo đúng chuyên môn)` : "",
  ].filter(Boolean);
  return [
    `Chào anh/chị, ${agency} gửi ${brand} bản đề xuất SEO để duyệt: ${parts.join(" và ")}.`,
    `Anh/chị mở link, với mỗi mục bấm Duyệt, Cần sửa hoặc Bỏ, ghi góp ý ngay ở mục đó (nếu có), rồi bấm "Gửi phản hồi" ở cuối trang:`,
    link,
    `Mục nào anh/chị đánh Cần sửa, bên mình sửa đúng theo góp ý rồi triển khai luôn, anh/chị không cần duyệt lại.`,
  ].join("\n\n");
}
