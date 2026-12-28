// Đổi lỗi kỹ thuật của job (thường là tiếng Anh, có mã HTTP, request id) thành một câu người không rành kỹ thuật đọc hiểu,
// kèm việc cần làm. Lỗi gốc vẫn giữ để người quản trị xem khi cần.

export type JobError = { text: string; fix?: { label: string; href: string }; raw: string | null };

const RULES: { re: RegExp; text: string; fix?: { label: string; href: string } }[] = [
  { re: /Website trả về HTTP/i, text: "Website của khách không mở được lúc quét. Kiểm tra web có đang hoạt động không rồi quét lại." },
  { re: /credit balance is too low|insufficient.?(credit|funds|quota)|billing/i, text: "Tài khoản AI đã hết tiền nên AI không trả lời.", fix: { label: "Chuyển sang gói Claude đăng ký hoặc nạp thêm", href: "/models" } },
  { re: /invalid (bearer token|api key|x-api-key)|authentication_error|incorrect api key/i, text: "Khóa kết nối AI không còn đúng (hết hạn hoặc đã bị đổi).", fix: { label: "Kết nối lại AI", href: "/models" } },
  { re: /^DataForSEO.*(balance|payment|money|funds)/i, text: "Tài khoản DataForSEO hết tiền nên không lấy được số liệu từ khóa, thứ hạng.", fix: { label: "Xem kết nối dữ liệu", href: "/setup" } },
  { re: /^DataForSEO/i, text: "DataForSEO (nguồn số liệu từ khóa, thứ hạng) báo lỗi. Thử chạy lại sau ít phút." },
  { re: /^ScrapeCreators/i, text: "Không lấy được dữ liệu mạng xã hội. Kiểm lại link kênh hoặc thử lại sau." },
  { re: /Google auth|invalid_grant|PERMISSION_DENIED|User does not have sufficient permission|403/i, text: "Tool chưa có quyền đọc Search Console hoặc GA4 của khách.", fix: { label: "Xem cách cấp quyền", href: "google" } },
  { re: /quota|rate.?limit|too many requests|\b429\b|overloaded|\b529\b/i, text: "Dịch vụ bên ngoài đang giới hạn số lượt gọi. Đợi vài phút rồi bấm Chạy lại." },
  { re: /ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed|socket hang up|timed? ?out|aborted/i, text: "Mất kết nối tới website hoặc dịch vụ bên ngoài. Bấm Chạy lại; nếu vẫn lỗi, kiểm tra website khách có đang mở được không." },
  { re: /Claude Code|Codex/i, text: "Gói AI đăng ký không chạy được lần này. Thử lại sau; nếu lặp lại, kết nối lại ở trang Mô hình AI.", fix: { label: "Mở trang Mô hình AI", href: "/models" } },
  { re: /định dạng|JSON|schema|zod/i, text: "AI trả kết quả không đúng mẫu. Bấm Chạy lại, thường lần sau sẽ được." },
];

const VI = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/** Lỗi dễ đọc của một job. `projectHref` dùng cho các link trong project (ví dụ trang Kết nối Google). */
export function explainJobError(error: string | null | undefined, projectHref = ""): JobError {
  const raw = error?.trim() || null;
  if (!raw) return { text: "Việc bị dừng giữa chừng, không ghi lại lý do. Bấm Chạy lại.", raw };
  for (const r of RULES) {
    if (r.re.test(raw)) {
      const fix = r.fix && { label: r.fix.label, href: r.fix.href.startsWith("/") ? r.fix.href : `${projectHref}/${r.fix.href}` };
      return { text: r.text, fix, raw };
    }
  }
  // Lỗi do chính app viết bằng tiếng Việt thì đã dễ hiểu, giữ nguyên
  if (VI.test(raw) && raw.length <= 300) return { text: raw, raw };
  return { text: "Có lỗi kỹ thuật. Bấm Chạy lại; nếu lặp lại, gửi phần chi tiết cho người quản trị.", raw };
}
