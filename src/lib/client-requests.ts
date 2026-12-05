// Những thứ cần khách hàng cung cấp: lý do, hướng dẫn cho khách và tin nhắn mẫu.
// Trang "Cần từ khách hàng" và trang Kết nối Google dùng chung các mẫu này.
import type { Agency } from "./settings";

export type RequestCtx = {
  brand: string;
  host: string;
  agency: Agency;
  /** Email service account đọc Search Console và GA4. */
  saEmail: string;
  /** Kênh mạng xã hội đã biết. */
  profiles?: { platform: string; url: string }[];
};

export type RequestGroup = "google" | "social" | "brand";
export const REQUEST_GROUPS: Record<RequestGroup, string> = {
  google: "Google",
  social: "Mạng xã hội",
  brand: "Thương hiệu và website",
};

export type RequestKind = {
  id: string;
  group: RequestGroup;
  title: string;
  /** Giải thích cho nhân viên: lấy cái này để làm gì. */
  why: string;
  /** Câu mở đầu sau "Chào anh/chị, ". */
  intro: (c: RequestCtx) => string;
  /** Các bước cho khách. */
  body: (c: RequestCtx) => string;
  /** App tự biết đã có (ví dụ đã kết nối Search Console). */
  detect?: (p: { gsc_property: string | null; ga4_property: string | null }) => boolean;
  /** Trang trong app làm tiếp việc này. */
  tool?: { href: (pid: number) => string; label: string };
};

const OUTRO = "Xong anh/chị nhắn em một tiếng là được ạ. Cảm ơn anh/chị!";
const accessEmail = (c: RequestCtx) => c.agency.access_email || c.agency.email || "[email của người phụ trách]";
const socialAccount = (c: RequestCtx) => c.agency.social_account || "[tài khoản của người phụ trách, em gửi kèm]";

const gscBody = (host: string, email: string) => `Cách làm (khoảng 1 phút):
1. Mở https://search.google.com/search-console bằng tài khoản Google đang quản lý website.
2. Chọn đúng website ${host} ở ô góc trên bên trái.
3. Bấm Cài đặt (Settings) ở menu trái → Người dùng và quyền (Users and permissions).
4. Bấm nút "Thêm người dùng" (Add user) ở góc phải.
5. Dán email: ${email}
   (đây là tài khoản kỹ thuật của hệ thống báo cáo)
6. Quyền: chọn "Bị hạn chế" (Restricted) → bấm Thêm.

Lưu ý: chỉ tài khoản có quyền Chủ sở hữu (Owner) mới thấy nút "Thêm người dùng".`;

const ga4Body = (host: string, email: string) => `Cách làm:
1. Mở https://analytics.google.com bằng tài khoản Google đang quản lý Analytics, chọn đúng website ${host}.
2. Bấm biểu tượng bánh răng "Quản trị" (Admin) ở góc dưới bên trái.
3. Ở cột Thuộc tính (Property), bấm "Quản lý quyền truy cập thuộc tính" (Property access management).
4. Bấm dấu + ở góc trên bên phải → "Thêm người dùng" (Add users).
5. Dán email: ${email}
6. Bỏ chọn "Thông báo cho người dùng mới qua email", vai trò chọn "Người xem" (Viewer) → bấm Thêm.`;

export const REQUESTS: RequestKind[] = [
  {
    id: "gsc_access",
    group: "google",
    title: "Quyền xem Google Search Console",
    why: "Để có số liệu hiển thị, lượt nhấp, từ khóa và tình trạng lập chỉ mục. Thiếu nó thì không tìm được cơ hội tăng trưởng.",
    intro: (c) => `để ${c.agency.name} theo dõi và báo cáo hiệu quả SEO của website ${c.host}, anh/chị giúp em cấp quyền XEM dữ liệu Google Search Console nhé. Quyền này chỉ để đọc số liệu, không sửa được gì trên website.`,
    body: (c) => gscBody(c.host, c.saEmail),
    detect: (p) => Boolean(p.gsc_property),
    tool: { href: (pid) => `/p/${pid}/google`, label: "Mở trang kết nối" },
  },
  {
    id: "ga4_access",
    group: "google",
    title: "Quyền xem Google Analytics 4",
    why: "Để đo lượt truy cập và số yêu cầu liên hệ đến từ Google cho báo cáo KPI.",
    intro: (c) => `để ${c.agency.name} đo lượt truy cập và chuyển đổi từ Google cho website ${c.host}, anh/chị giúp em cấp quyền XEM Google Analytics 4 nhé (chỉ đọc số liệu).`,
    body: (c) => ga4Body(c.host, c.saEmail),
    detect: (p) => Boolean(p.ga4_property),
    tool: { href: (pid) => `/p/${pid}/google#ga4`, label: "Mở trang kết nối" },
  },
  {
    id: "gbp_access",
    group: "google",
    title: "Quyền quản lý hồ sơ Google Maps (Google Business Profile)",
    why: "Để cập nhật thông tin, trả lời đánh giá và xem lượt tìm, lượt gọi từ Google Maps.",
    intro: (c) => `để ${c.agency.name} tối ưu hồ sơ ${c.brand} trên Google Maps, anh/chị giúp em thêm quyền quản lý hồ sơ doanh nghiệp nhé.`,
    body: (c) => `Cách làm:
1. Đăng nhập tài khoản Google đang quản lý hồ sơ, tìm tên doanh nghiệp trên Google (hoặc mở https://business.google.com).
2. Bấm dấu ba chấm ⋮ → "Cài đặt Trang doanh nghiệp" (Business Profile settings) → "Người và quyền truy cập" (People and access).
3. Bấm "Thêm" (Add), nhập email: ${accessEmail(c)}
4. Chọn vai trò "Người quản lý" (Manager) → bấm Mời (Invite).`,
  },
  {
    id: "social_links",
    group: "social",
    title: "Xác nhận danh sách kênh chính thức",
    why: "Để đánh giá đúng kênh. Nhiều thương hiệu có trang cũ hoặc trang giả mạo trùng tên.",
    intro: (c) => `để ${c.agency.name} đánh giá đúng các kênh của ${c.brand}, anh/chị giúp em xác nhận danh sách kênh chính thức nhé.`,
    body: (c) =>
      c.profiles?.length
        ? `Em đang ghi nhận các kênh sau:
${c.profiles.map((p) => `- ${p.platform}: ${p.url}`).join("\n")}

Anh/chị xem giúp em: kênh nào chưa đúng, kênh nào không còn dùng, và còn kênh nào em chưa liệt kê (Facebook, Instagram, TikTok, YouTube, LinkedIn, Zalo OA, Google Maps).`
        : `Anh/chị gửi giúp em đường link các kênh đang dùng (nếu có):
- Trang Facebook
- Instagram
- TikTok
- YouTube
- LinkedIn (trang công ty)
- Zalo Official Account
- Địa điểm trên Google Maps

Kênh nào đã ngừng hoạt động anh/chị ghi chú giúp em.`,
    tool: { href: (pid) => `/p/${pid}/brand`, label: "Mở Thương hiệu và MXH" },
  },
  {
    id: "fb_access",
    group: "social",
    title: "Quyền xem số liệu Facebook và Instagram",
    why: "Số liệu công khai không có lượt tiếp cận, độ tuổi, giờ hoạt động của người theo dõi. Cần quyền xem hoặc ảnh chụp để đề xuất sát thực tế.",
    intro: (c) => `để ${c.agency.name} phân tích hiệu quả Trang Facebook và Instagram của ${c.brand}, anh/chị giúp em một trong hai cách dưới đây nhé.`,
    body: (c) => `Cách 1 (nhanh nhất về sau): cấp quyền chỉ xem số liệu
1. Mở Trang Facebook bằng tài khoản quản trị → Cài đặt (Settings) → "Thiết lập Trang" → "Quyền truy cập Trang" (Page access).
2. Ở mục "Người có quyền truy cập công việc" (People with task access), bấm "Thêm mới" (Add new).
3. Tìm tài khoản: ${socialAccount(c)}
4. Chỉ bật quyền "Thông tin chi tiết" (Insights) → xác nhận bằng mật khẩu.

Cách 2: gửi ảnh chụp màn hình
Mở https://business.facebook.com → "Thông tin chi tiết" (Insights), chọn 28 ngày gần nhất, chụp các mục: Tổng quan, Nội dung, Đối tượng. Làm tương tự cho Instagram nếu có.`,
  },
  {
    id: "tiktok_stats",
    group: "social",
    title: "Số liệu TikTok",
    why: "Để biết nguồn lượt xem, thời lượng xem và nhân khẩu học người theo dõi.",
    intro: (c) => `để ${c.agency.name} phân tích kênh TikTok của ${c.brand}, anh/chị gửi giúp em vài ảnh chụp số liệu nhé.`,
    body: () => `Cách làm:
1. Mở TikTok trên điện thoại → Hồ sơ → menu ☰ → "TikTok Studio" → "Số liệu phân tích" (Analytics). Trên máy tính: https://www.tiktok.com/tiktokstudio/analytics
2. Chọn 28 ngày gần nhất.
3. Chụp màn hình ba tab: Tổng quan (Overview), Nội dung (Content), Người theo dõi (Followers).`,
  },
  {
    id: "linkedin_access",
    group: "social",
    title: "Quyền xem số liệu trang LinkedIn",
    why: "LinkedIn không công khai số người theo dõi và tương tác đủ chi tiết. Cần quyền Analyst hoặc file xuất.",
    intro: (c) => `để ${c.agency.name} phân tích trang LinkedIn của ${c.brand}, anh/chị giúp em một trong hai cách dưới đây nhé.`,
    body: (c) => `Cách 1: thêm quyền chỉ xem số liệu
1. Mở trang công ty trên LinkedIn bằng tài khoản quản trị cao nhất (Super admin).
2. Menu bên trái → Settings (Cài đặt) → "Manage admins" (Quản lý quản trị viên).
3. Tab "Page admins" → "Add admin" → tìm: ${socialAccount(c)}
4. Chọn vai trò "Analyst" (chỉ xem số liệu) → Save.

Cách 2: gửi file số liệu
Mở trang công ty → Analytics → lần lượt vào Content, Visitors, Followers → bấm "Export", chọn 90 ngày gần nhất và gửi em ba file. Anh/chị cho em xin thêm số người theo dõi hiện tại.`,
  },
  {
    id: "zalo_stats",
    group: "social",
    title: "Số liệu Zalo Official Account",
    why: "Zalo không công khai số người quan tâm và hiệu quả tin gửi, chỉ quản trị viên xem được.",
    intro: (c) => `để ${c.agency.name} đánh giá kênh Zalo OA của ${c.brand}, anh/chị gửi giúp em vài thông tin nhé.`,
    body: () => `Cách làm:
1. Đăng nhập https://oa.zalo.me bằng tài khoản quản trị OA.
2. Chụp màn hình trang tổng quan (có số người quan tâm).
3. Vào mục Thống kê (Phân tích), chọn 30 ngày gần nhất và chụp màn hình.
4. Cho em biết OA đã xác thực (dấu tích) chưa và đang dùng gói nào.`,
  },
  {
    id: "brand_assets",
    group: "brand",
    title: "Bộ nhận diện và thông tin thương hiệu",
    why: "Để nội dung và đề xuất đúng giọng thương hiệu, đúng dịch vụ muốn đẩy mạnh.",
    intro: (c) => `để nội dung ${c.agency.name} làm ra đúng với thương hiệu ${c.brand}, anh/chị gửi giúp em các tài liệu sau (có gì gửi nấy ạ).`,
    body: () => `- Logo (file PNG hoặc SVG, nền trong suốt) và quy chuẩn thương hiệu nếu có.
- Danh sách dịch vụ hoặc sản phẩm chính, cái nào đang muốn đẩy mạnh nhất.
- Khách hàng mục tiêu: họ là ai, ở đâu.
- 3 đến 5 đối thủ anh/chị hay so sánh.
- Thông điệp chính và những điều không được nói trên truyền thông.`,
  },
  {
    id: "web_dev",
    group: "brand",
    title: "Đầu mối chỉnh sửa website",
    why: "Danh sách đề xuất sửa web cần có người thực hiện. Biết sớm ai làm thì gửi đúng định dạng họ cần.",
    intro: (c) => `để các đề xuất chỉnh sửa website ${c.host} được thực hiện nhanh, anh/chị cho em xin thông tin đầu mối nhé.`,
    body: (c) => `- Website đang do ai chỉnh sửa: nhân sự nội bộ hay đơn vị bên ngoài?
- Tên và cách liên hệ của người đó (email, Zalo).
- Website làm bằng nền tảng gì (WordPress, tự code...), nếu anh/chị biết.
- Nếu anh/chị muốn ${c.agency.name} sửa trực tiếp các mục đơn giản (tiêu đề, mô tả): cấp giúp em một tài khoản quản trị nội dung.`,
    tool: { href: (pid) => `/p/${pid}/improve`, label: "Tạo file đề xuất sửa web" },
  },
];

export const REQUEST_MAP = new Map(REQUESTS.map((r) => [r.id, r]));

/** Tin nhắn đầy đủ cho một yêu cầu. */
export function requestMessage(k: RequestKind, c: RequestCtx): string {
  return `Chào anh/chị, ${k.intro(c)}\n\n${k.body(c)}\n\n${OUTRO}`;
}

/** Một tin nhắn gộp nhiều yêu cầu. */
export function combinedMessage(kinds: RequestKind[], c: RequestCtx): string {
  if (kinds.length === 1) return requestMessage(kinds[0], c);
  const parts = kinds.map((k, i) => `${i + 1}. ${k.title.toUpperCase()}\n${k.body(c)}`);
  return `Chào anh/chị, để ${c.agency.name} bắt đầu triển khai cho ${c.brand}, em cần anh/chị hỗ trợ ${kinds.length} việc dưới đây. Việc nào xong trước anh/chị cứ nhắn em để em kiểm tra ạ.\n\n${parts.join("\n\n")}\n\nCảm ơn anh/chị nhiều!`;
}

// ----- Mẫu dùng ở trang Kết nối Google -----

export function msgGsc(host: string, email: string, agency = "Aegis") {
  return `Chào anh/chị, để ${agency} theo dõi và báo cáo hiệu quả SEO của website ${host}, anh/chị giúp em cấp quyền XEM dữ liệu Google Search Console nhé. Quyền này chỉ để đọc số liệu, không sửa được gì trên website.\n\n${gscBody(host, email)}\n\n${OUTRO}`;
}

export function msgGa4(host: string, email: string, agency = "Aegis") {
  return `Chào anh/chị, để ${agency} đo lượt truy cập và chuyển đổi từ Google cho website ${host}, anh/chị giúp em cấp quyền XEM Google Analytics 4 nhé (chỉ đọc số liệu).\n\n${ga4Body(host, email)}\n\n${OUTRO}`;
}

export function msgDns(host: string, token: string) {
  return `Chào anh/chị, nhờ anh/chị thêm giúp em một bản ghi DNS cho tên miền ${host}. Bản ghi này chỉ dùng để xác minh với Google Search Console, không ảnh hưởng website hay email.

- Loại (Type): TXT
- Tên / Host: @   (một số trang ghi là để trống hoặc ${host})
- Giá trị (Value): ${token}
- TTL: để mặc định

Giữ nguyên các bản ghi TXT đang có, chỉ thêm mới. Thêm xong anh/chị nhắn em, thường 5 đến 30 phút là có hiệu lực. Cảm ơn anh/chị!`;
}

export function msgMeta(origin: string, tag: string) {
  return `Chào anh/chị, nhờ anh/chị (hoặc đội làm web) chèn giúp em đoạn mã sau vào phần <head> của trang chủ ${origin} để xác minh với Google Search Console. Đoạn mã không hiển thị và không ảnh hưởng giao diện:

${tag}

Nếu website dùng WordPress có plugin Yoast SEO hoặc Rank Math: vào phần cài đặt của plugin, mục "Webmaster Tools" / "Google verification", dán phần mã trong content="...". Xong anh/chị nhắn em ạ. Cảm ơn anh/chị!`;
}
