/** Chuẩn hóa từ khóa để lưu: NFC, chữ thường, gộp khoảng trắng. */
export function normKeyword(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/[\u200b\ufeff]/g, "").replace(/\s+/g, " ").trim();
}

/** Bỏ dấu tiếng Việt để so khớp không phân biệt dấu. */
export function fold(s: string): string {
  return normKeyword(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP = new Set([
  "la", "va", "cua", "cho", "cac", "nhung", "mot", "co", "khong", "the", "nao", "gi", "o", "tai", "tu", "den", "voi", "ve", "trong", "nhu",
  "a", "an", "the", "of", "for", "to", "in", "on", "and", "or", "is", "are", "how", "what", "with", "by", "at",
]);

export function tokens(s: string): string[] {
  return fold(s).split(" ").filter((w) => w.length > 1 && !STOP.has(w));
}

export function jaccard(a: string[], b: string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Tỷ lệ token của a nằm trong b. */
export function containment(a: string[], b: string[]): number {
  const A = new Set(a);
  if (!A.size) return 0;
  const B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / A.size;
}

export function hostOf(u: string): string {
  try {
    return new URL(u.startsWith("http") ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return u.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
  }
}

/** Phần tên chính của domain, ví dụ "integritasvulegal" từ integritasvulegal.com. */
export function domainRoot(u: string): string {
  const h = hostOf(u);
  const parts = h.split(".");
  return parts.length > 2 && parts[parts.length - 2].length <= 3 ? parts[parts.length - 3] : parts[0];
}
