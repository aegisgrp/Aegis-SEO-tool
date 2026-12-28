// Menu của app, dùng chung cho thanh bên trái và cho trợ lý (để trợ lý luôn mô tả đúng menu đang có).
export type MenuItem = { path: string; label: string; /** Khách tiềm năng có thấy mục này không. */ prospect: boolean; /** Trang con cũng làm sáng mục này. */ also?: string[] };

/** Menu của một project, đi theo thứ tự công việc: đánh giá, lên kế hoạch, thực hiện, thiết lập. */
export const MENU: { group: string; items: MenuItem[] }[] = [
  { group: "", items: [{ path: "", label: "Tổng quan", prospect: true }] },
  {
    group: "Đánh giá",
    items: [
      { path: "/audit", label: "Website", prospect: true },
      { path: "/brand", label: "Thương hiệu và MXH", prospect: true },
      { path: "/keywords", label: "Từ khóa", prospect: false },
      { path: "/rank", label: "Thứ hạng và KPI", prospect: false },
      { path: "/authority", label: "Backlink", prospect: false },
    ],
  },
  {
    group: "Kế hoạch",
    items: [
      { path: "/roadmap", label: "Đề xuất và lộ trình", prospect: true, also: ["/improve"] },
      { path: "/proposal", label: "Proposal", prospect: true },
      { path: "/approval", label: "Duyệt và bàn giao", prospect: false },
    ],
  },
  {
    group: "Thực hiện",
    items: [
      { path: "/content", label: "Nội dung", prospect: false },
      { path: "/trends", label: "Trend", prospect: false },
      { path: "/reports", label: "Báo cáo tháng", prospect: false },
    ],
  },
  {
    group: "Thiết lập",
    items: [
      { path: "/requests", label: "Cần từ khách hàng", prospect: false, also: ["/google"] },
      { path: "/settings", label: "Cài đặt", prospect: true },
    ],
  },
];

export const COMMON_MENU = [
  { path: "/", label: "Tất cả project" },
  { path: "/toolbox", label: "Công cụ nhanh" },
];

export const ADMIN_MENU = [
  { path: "/jobs", label: "Việc đang chạy" },
  { path: "/usage", label: "Chi phí API" },
  { path: "/setup", label: "Kết nối dữ liệu" },
  { path: "/models", label: "Mô hình AI" },
  { path: "/agency", label: "Thông tin agency" },
  { path: "/users", label: "Người dùng" },
];
