// Menu của app, dùng chung cho thanh bên trái, thanh tab trên đầu trang và trợ lý (để trợ lý luôn mô tả đúng menu đang có).
// Thanh bên chỉ có vài mục lớn. Các trang cùng một việc nằm chung một mục, chuyển qua lại bằng tab trên đầu trang.

/** Một trang của project, hiện thành một tab trong mục của nó. */
export type MenuItem = {
  path: string;
  label: string;
  /** Một câu cho người mới: trang này để làm gì. Hiện dưới thanh tab. */
  hint: string;
  /** Khách tiềm năng có thấy trang này không. */
  prospect: boolean;
  /** Trang con cũng tính là trang này. */
  also?: string[];
};

/** Một mục trên thanh bên, gồm một hoặc nhiều trang (tab). */
export type MenuSection = { label: string; tabs: MenuItem[] };

export const MENU: { group: string; items: MenuSection[] }[] = [
  {
    group: "",
    items: [{ label: "Tổng quan", tabs: [{ path: "", label: "Tổng quan", prospect: true, hint: "Xem việc nên làm tiếp và các con số chính của khách." }] }],
  },
  {
    group: "Xem hiện trạng",
    items: [
      { label: "Website", tabs: [{ path: "/audit", label: "Website", prospect: true, hint: "Tool quét toàn bộ website và chấm điểm. Bấm vào từng vấn đề để xem cách sửa." }] },
      {
        label: "Từ khóa và thứ hạng",
        tabs: [
          { path: "/keywords", label: "Từ khóa", prospect: false, hint: "Chọn những từ khóa khách muốn lên Google. Bấm Duyệt cho từ khóa đúng dịch vụ của khách." },
          { path: "/rank", label: "Thứ hạng và KPI", prospect: false, hint: "Vị trí trên Google của các từ khóa đã duyệt, đo hằng tuần, so với mốc KPI cam kết." },
        ],
      },
      {
        label: "Thương hiệu và backlink",
        tabs: [
          { path: "/brand", label: "Thương hiệu và MXH", prospect: true, hint: "Xác nhận kênh mạng xã hội của khách rồi bấm quét để chấm điểm thương hiệu." },
          { path: "/authority", label: "Backlink", prospect: false, hint: "Các website khác đang trỏ link về web của khách, và các link Aegis đã đặt." },
        ],
      },
    ],
  },
  {
    group: "Làm cho khách",
    items: [
      {
        label: "Đề xuất và duyệt",
        tabs: [
          { path: "/roadmap", label: "Đề xuất và lộ trình", prospect: true, also: ["/improve"], hint: "Danh sách việc tool đề xuất từ kết quả quét. Bạn chọn việc nào làm, việc nào bỏ." },
          { path: "/proposal", label: "Proposal", prospect: true, hint: "Bản chào dịch vụ gửi khách tiềm năng, tải về Word hoặc PDF." },
          { path: "/approval", label: "Duyệt và bàn giao", prospect: false, hint: "Gửi khách một link để duyệt một lần. Chốt xong tải file Excel cho content và file Word cho dev." },
        ],
      },
      {
        label: "Nội dung",
        tabs: [
          { path: "/content", label: "Nội dung", prospect: false, hint: "Brief và bài viết: tạo brief cho từ khóa, chấm điểm bài, theo dõi bài đã đăng." },
          { path: "/trends", label: "Trend", prospect: false, hint: "Các truy vấn đang lên trong lĩnh vực của khách, để chọn chủ đề viết kịp thời." },
        ],
      },
      { label: "Báo cáo tháng", tabs: [{ path: "/reports", label: "Báo cáo tháng", prospect: false, hint: "Báo cáo tự soạn đầu mỗi tháng. Bạn xem lại, duyệt rồi gửi link cho khách." }] },
    ],
  },
  {
    group: "",
    items: [
      { label: "Nhật ký", tabs: [{ path: "/log", label: "Nhật ký", prospect: true, hint: "Mọi việc tool đã chạy cho khách này: đang chạy, đã xong, bị lỗi và cách xử lý." }] },
      {
        label: "Thiết lập",
        tabs: [
          { path: "/requests", label: "Cần từ khách hàng", prospect: false, hint: "Những thứ cần xin từ khách (quyền Google, thông tin dịch vụ...), có sẵn tin nhắn để gửi." },
          { path: "/google", label: "Kết nối Google", prospect: false, hint: "Nối Search Console và GA4 của khách để tool lấy số liệu thật." },
          { path: "/settings", label: "Cài đặt", prospect: true, hint: "Thông tin khách, KPI cam kết, lịch quét và hạn mức chi phí." },
        ],
      },
    ],
  },
];

/** Mọi trang của project theo thứ tự menu. */
export const PAGES: MenuItem[] = MENU.flatMap((g) => g.items.flatMap((s) => s.tabs));

/** Trang (tab) ứng với đường dẫn con, ví dụ "/keywords" hay "/approval/3". Lấy đường dẫn khớp dài nhất. */
export function pageOf(sub: string): MenuItem | undefined {
  let best: MenuItem | undefined;
  let len = -1;
  for (const p of PAGES) {
    for (const h of [p.path, ...(p.also ?? [])]) {
      const hit = h === "" ? sub === "" : sub === h || sub.startsWith(`${h}/`);
      if (hit && h.length > len) (best = p), (len = h.length);
    }
  }
  return best;
}

/** Mục trên thanh bên chứa trang này. */
export function sectionOf(page: MenuItem | undefined): MenuSection | undefined {
  if (!page) return undefined;
  for (const g of MENU) for (const s of g.items) if (s.tabs.includes(page)) return s;
  return undefined;
}

/** Menu đã lọc: khách tiềm năng chỉ thấy trang dành cho họ; bỏ trang của tính năng chưa bật. Mục không còn tab nào thì ẩn. */
export function visibleMenu(prospect: boolean, hidden: string[] = []) {
  return MENU.map((g) => ({
    group: g.group,
    items: g.items
      .map((s) => ({ label: s.label, tabs: s.tabs.filter((t) => (!prospect || t.prospect) && !hidden.includes(t.path)) }))
      .filter((s) => s.tabs.length),
  })).filter((g) => g.items.length);
}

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
