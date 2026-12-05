// Chuẩn trình bày chung cho Word và PDF.
export const THEME = {
  font: "Times New Roman",
  /** Font dự phòng trên máy chủ Linux, cùng bề rộng chữ với Times New Roman. */
  fallback: "Liberation Serif",
  sizePt: 13,
  lineHeight: 1.3,
  // A4, lề trên dưới 2 cm, trái 3 cm, phải 2 cm
  marginCm: { top: 2, right: 2, bottom: 2, left: 3 },
  color: {
    ink: "1A1A1A",
    accent: "1F3A5F",
    muted: "5F6772",
    line: "BFC5CD",
    zebra: "F3F5F8",
    headFill: "1F3A5F",
    headInk: "FFFFFF",
    good: "2E7D4F",
    warn: "C98A1B",
    bad: "B3392E",
    empty: "E3E6EA",
    calloutFill: "EEF2F7",
  },
} as const;

export const scoreTone = (s: number | null) => (s == null ? "empty" : s >= 80 ? "good" : s >= 60 ? "warn" : "bad");
export const scoreWord = (s: number | null) => (s == null ? "Chưa chấm" : s >= 80 ? "Tốt" : s >= 60 ? "Cần cải thiện" : "Yếu");
export const scoreText = (s: number) => s.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
export const TWIP_PER_CM = 567;
