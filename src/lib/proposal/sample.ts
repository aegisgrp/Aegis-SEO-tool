// Dữ liệu mẫu cho test và để xem thử bố cục proposal.
import type { ProposalData } from "./types";

export const SAMPLE: ProposalData = {
  version: 1,
  generatedAt: "05/12/2026",
  stage: "client",
  client: { name: "Công ty Luật Mẫu", brand: "Luật Mẫu & Cộng sự", domain: "https://luatmau.example", host: "luatmau.example", industry: "Dịch vụ pháp lý" },
  agency: { name: "Aegis", legal_name: "Công ty TNHH Aegis", address: "Quận 1, Thành phố Hồ Chí Minh", phone: "028 0000 0000", email: "hello@aegis.example", website: "aegis.example", prepared_by: "Nguyễn Văn A", access_email: "", social_account: "" },
  audit: {
    runId: 1, date: "04/12/2026", pages: 62, score: 78, coverage: 86, siteKind: "wordpress",
    groups: [
      { id: "crawl", label: "Thu thập và lập chỉ mục", score: 92, partial: false },
      { id: "onpage", label: "On-page", score: 64, partial: false },
      { id: "performance", label: "Hiệu suất và trải nghiệm", score: 48, partial: true },
      { id: "authority", label: "Uy tín", score: null, partial: false },
    ],
    counts: { error: 2, warning: 5, notice: 3 }, checksRun: 58, checksTotal: 67, available: ["psi", "gsc"],
  },
  recs: [
    { id: 1, title: "Title quá dài (14 trang)", pillar: "technical", kind: "fix", phase: "30", impact: 34, effort: "S", owner: "content", severity: "warning", why: "Google cắt bớt tiêu đề dài nên người tìm không đọc được ý chính. Tỷ lệ nhấp vì thế giảm.", steps: ["Mở trang trong WordPress, kéo xuống khung Yoast SEO.", "Viết lại tiêu đề còn 50 đến 60 ký tự, đặt từ khóa chính ở đầu.", "Bấm Cập nhật rồi xem lại trên tab trình duyệt."], verify: "Title mới dài khoảng 50 đến 60 ký tự, không bị cắt khi tìm trên Google.", evidence: [{ label: "Số trang gặp lỗi", value: "14/62 trang đã quét" }], examples: [{ url: "https://luatmau.example/dich-vu/tranh-chấp", note: "dài 82 ký tự" }], estGain: 120 },
    { id: 2, title: "Thời gian tải nội dung chính chậm", pillar: "technical", kind: "fix", phase: "30", impact: 30, effort: "L", owner: "dev", severity: "error", why: "Trang tải chậm làm người dùng rời đi trước khi đọc nội dung.", steps: ["Nén ảnh đầu trang sang định dạng WebP."], verify: "PageSpeed Insights (mobile): LCP dưới 2,5 giây.", evidence: [], examples: [], estGain: null },
    { id: 3, title: "Tạo trang cho cụm \"luật sư doanh nghiệp\"", pillar: "content", kind: "opportunity", phase: "60", impact: 22, effort: "M", owner: "content", severity: null, why: "Cụm từ khóa này có người tìm nhưng website chưa có trang trả lời.", steps: ["Tạo brief.", "Viết và đăng trang."], verify: "Cụm từ khóa đã có URL trang đích.", evidence: [{ label: "Tổng lượt tìm mỗi tháng", value: "1.900" }], examples: [], estGain: null },
    { id: 4, title: "Đăng đều 3 bài mỗi tuần trên Facebook", pillar: "social", kind: "opportunity", phase: "30", impact: 20, effort: "M", owner: "social", severity: null, why: "Trang đăng thưa hơn mốc tham chiếu nên ít tiếp cận.", steps: ["Lập lịch nội dung 4 tuần.", "Đăng vào khung giờ có tương tác cao."], verify: "Bốn tuần liên tiếp có từ 3 bài mỗi tuần.", evidence: [{ label: "Bài mỗi tháng", value: "4" }], examples: [], estGain: null },
  ],
  kpis: [{ label: "Điểm sức khỏe website", current: "78/100", target: "Từ 90 trở lên", how: "Quét lại website mỗi tuần" }],
  requests: [{ title: "Quyền xem Google Search Console", why: "Để biết Google đang hiển thị website cho những từ khóa nào.", status: "todo" }],
  brand: {
    date: "04/12/2026", score: 55, coverage: 70,
    subs: [{ id: "presence", label: "Hiện diện và nhất quán", score: 80, note: "" }, { id: "engagement", label: "Tương tác", score: 35, note: "Thấp hơn mốc tham chiếu" }, { id: "reviews", label: "Uy tín và đánh giá", score: null, note: "Chưa chấm" }],
    platforms: [{ platform: "facebook", label: "Facebook", url: "https://facebook.com/luatmau", handle: "luatmau", followers: 12500, postsPerMonth: 4, engagementRate: 0.08, benchmark: 0.15, lastPost: "01/12/2026", score: 42, status: "done", source: "Tự động", notes: ["Đăng 4 bài trong 30 ngày, thấp hơn mốc 12 bài."] }],
    missing: ["TikTok", "Zalo OA"],
    reviews: { rating: 4.6, count: 38, source: "nhập tay" },
    brandSearch: [{ label: "Website đứng đầu khi tìm tên thương hiệu", value: "Có" }],
    review: { strengths: ["Nội dung chuyên môn rõ ràng."], weaknesses: ["Ít lời kêu gọi liên hệ."], themes: ["Tin pháp luật", "Hoạt động công ty"], tone: "Trang trọng, hơi khô." },
    compare: {
      industry: "dịch vụ pháp lý", region: "TP. Hồ Chí Minh", mode: "mixed", peerCount: 2,
      text: "Mốc so sánh là mức trung vị của 2 đối thủ ngành dịch vụ pháp lý tại TP. Hồ Chí Minh. Riêng TikTok chưa đủ 2 đối thủ có số liệu nên dùng mốc toàn cầu.",
      rows: [
        { owner: "doithu-a.example", platform: "facebook", label: "Facebook", url: "https://www.facebook.com/doithua", followers: 4000, postsPerMonth: 6, engagementRate: 0.5, lastPostDays: 3, asOf: "05/12/2026" },
        { owner: "doithu-b.example", platform: "facebook", label: "Facebook", url: "https://www.facebook.com/doithub", followers: 20000, postsPerMonth: 10, engagementRate: 0.9, lastPostDays: 1, asOf: "05/12/2026" },
      ],
    },
  },
  narrative: null,
};
