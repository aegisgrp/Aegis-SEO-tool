// Ai làm và cách nghiệm thu cho từng check. Tách khỏi registry để dễ rà soát nội dung.
export type OwnerRole = "dev" | "content" | "seo" | "social" | "client";

export const OWNER_LABEL: Record<OwnerRole, string> = {
  dev: "Đội làm web",
  content: "Người viết nội dung",
  seo: "Đội SEO",
  social: "Người phụ trách mạng xã hội",
  client: "Khách hàng",
};

type Guide = { owner: OwnerRole; verify: string };
const g = (owner: OwnerRole, verify: string): Guide => ({ owner, verify });

export const CHECK_GUIDE: Record<string, Guide> = {
  // Thu thập và lập chỉ mục
  robots_blocks_all: g("dev", "Mở /robots.txt: không còn dòng Disallow: / cho Googlebot hoặc User-agent: *."),
  home_noindex: g("dev", "Xem mã nguồn trang chủ: không còn noindex trong thẻ meta robots và header X-Robots-Tag."),
  http_4xx: g("dev", "Mở từng URL trong danh sách: trả về trang đúng (200) hoặc tự chuyển sang trang thay thế (301)."),
  http_5xx: g("dev", "Mở từng URL trong danh sách ba lần cách nhau vài phút: đều tải được, không còn lỗi máy chủ."),
  redirect_chain: g("dev", "Mở URL gốc: chỉ chuyển hướng một lần là tới trang đích."),
  redirect_302: g("dev", "Kiểm tra bằng công cụ xem redirect: mã trả về là 301 hoặc 308."),
  noindex_in_sitemap: g("dev", "Sitemap không còn URL nào có thẻ noindex."),
  noindex_page: g("seo", "Các trang cần xếp hạng không còn noindex; trang cố ý ẩn được ghi chú lại."),
  blocked_in_sitemap: g("dev", "Sitemap không còn URL bị robots.txt chặn."),
  sitemap_non200: g("dev", "Mọi URL trong sitemap mở ra trả về 200, không lỗi, không chuyển hướng."),
  canonical_missing: g("dev", "Xem mã nguồn: mỗi trang có đúng một thẻ link rel=canonical trỏ về chính nó."),
  canonical_multiple: g("dev", "Xem mã nguồn: mỗi trang chỉ còn một thẻ canonical."),
  canonical_broken: g("dev", "Mở URL trong thẻ canonical: trả về 200, không chuyển hướng."),
  robots_missing: g("dev", "Mở /robots.txt: có nội dung hợp lệ và dòng Sitemap."),
  sitemap_missing: g("dev", "Mở /sitemap.xml: liệt kê đủ các trang chính; đã gửi trong Search Console."),
  sitemap_not_in_robots: g("dev", "Mở /robots.txt: có dòng Sitemap: trỏ đúng địa chỉ sitemap."),
  ai_bots_blocked: g("client", "Khách quyết định có cho bot tìm kiếm AI đọc site không; robots.txt khớp với quyết định đó."),
  gsc_not_indexed: g("seo", "Search Console, mục Kiểm tra URL: trang báo \"URL nằm trên Google\"."),
  // On-page
  title_missing: g("content", "Mỗi trang trong danh sách có title riêng, hiện đúng trên tab trình duyệt."),
  title_too_long: g("content", "Title mới dài khoảng 50 đến 60 ký tự, không bị cắt khi tìm trên Google."),
  title_too_short: g("content", "Title mới có từ khóa chính và từ 30 ký tự trở lên."),
  title_duplicate: g("content", "Không còn hai trang nào dùng chung một title."),
  title_off_query: g("content", "Title mới chứa cụm truy vấn ghi trong chi tiết; sau 2 đến 4 tuần, tìm truy vấn đó trên Google (cửa sổ ẩn danh) thấy trang trong 10 kết quả đầu."),
  meta_desc_missing: g("content", "Mỗi trang trong danh sách có meta description riêng, 120 đến 160 ký tự."),
  meta_desc_too_long: g("content", "Meta description không quá 160 ký tự."),
  meta_desc_duplicate: g("content", "Không còn hai trang nào dùng chung một meta description."),
  h1_missing: g("dev", "Mỗi trang có đúng một thẻ H1 nêu chủ đề của trang."),
  h1_multiple: g("dev", "Mỗi trang chỉ còn một thẻ H1."),
  heading_skip: g("dev", "Tiêu đề trong trang đi đúng thứ tự H1, H2, H3, không nhảy cấp."),
  img_alt_missing: g("content", "Ảnh nội dung có mô tả alt; ảnh trang trí để alt rỗng."),
  url_unfriendly: g("dev", "URL mới ngắn, chữ thường, không dấu; URL cũ tự chuyển sang URL mới (301)."),
  schema_missing: g("dev", "Kiểm tra bằng Rich Results Test của Google: trang có dữ liệu có cấu trúc hợp lệ."),
  schema_invalid: g("dev", "Rich Results Test không còn báo lỗi."),
  lang_missing: g("dev", "Xem mã nguồn: thẻ html có thuộc tính lang đúng ngôn ngữ của trang."),
  hreflang_invalid: g("dev", "Mỗi bản ngôn ngữ có hreflang trỏ về chính nó và các bản còn lại, dùng mã chuẩn."),
  og_missing: g("dev", "Dán link vào Facebook hoặc Zalo: hiện đúng tiêu đề, mô tả và ảnh."),
  // Hiệu suất
  https_missing: g("dev", "Mở website bằng https:// không báo lỗi bảo mật."),
  http_not_redirected: g("dev", "Gõ địa chỉ http:// tự chuyển sang https://."),
  mixed_content: g("dev", "Mở trang, bấm F12, tab Console: không còn cảnh báo Mixed Content."),
  viewport_missing: g("dev", "Mở trang trên điện thoại: nội dung vừa màn hình, không phải phóng to."),
  slow_response: g("dev", "Thời gian phản hồi của máy chủ dưới 1 giây (đo bằng PageSpeed Insights)."),
  page_heavy: g("dev", "Dung lượng HTML của trang giảm xuống dưới ngưỡng cảnh báo."),
  cwv_lcp: g("dev", "PageSpeed Insights (mobile): LCP dưới 2,5 giây."),
  cwv_cls: g("dev", "PageSpeed Insights (mobile): CLS dưới 0,1."),
  cwv_inp: g("dev", "PageSpeed Insights (mobile): INP dưới 200 ms."),
  perf_score_low: g("dev", "PageSpeed Insights (mobile): điểm Performance từ 50 trở lên."),
  // Nội dung
  thin_content: g("content", "Trang có nội dung đủ trả lời câu hỏi của người đọc, hoặc đã gộp vào trang khác kèm chuyển hướng."),
  duplicate_content: g("content", "Mỗi nhóm trang trùng chỉ còn một bản chính; các bản khác có canonical hoặc chuyển hướng về bản chính."),
  stale_content: g("content", "Bài đã cập nhật số liệu, quy định mới và hiển thị ngày cập nhật."),
  cluster_no_landing: g("content", "Mỗi cụm từ khóa có một trang đích đã đăng."),
  // Cấu trúc và liên kết nội bộ
  orphan_page: g("content", "Mỗi trang trong danh sách có ít nhất một link từ trang khác trỏ tới."),
  deep_page: g("dev", "Từ trang chủ tới trang quan trọng không quá 3 lần bấm."),
  few_inlinks: g("content", "Mỗi trang quan trọng có ít nhất 3 link nội bộ trỏ tới."),
  broken_internal_link: g("content", "Bấm thử các link trong danh sách: không còn link hỏng."),
  link_to_redirect: g("content", "Link nội bộ trỏ thẳng tới URL đích, không qua chuyển hướng."),
  broken_external_link: g("content", "Bấm thử các link ra ngoài trong danh sách: không còn link hỏng."),
  breadcrumb_missing: g("dev", "Trang con hiện đường dẫn phân cấp (breadcrumb) ở đầu trang."),
  generic_anchor: g("content", "Chữ gắn link mô tả trang đích, không còn \"xem thêm\", \"tại đây\"."),
  internal_nofollow: g("dev", "Link nội bộ không còn thuộc tính rel=nofollow."),
  // Uy tín
  author_missing: g("content", "Bài viết hiện tên tác giả, chức danh và link hồ sơ."),
  about_contact_missing: g("content", "Có trang Giới thiệu và Liên hệ, có link ở menu hoặc chân trang."),
  referring_domains_low: g("seo", "Số tên miền trỏ về tăng so với lần đo trước."),
  placed_links_missing: g("seo", "Các link đã đặt hiện trở lại và không có nofollow."),
  // Đo lường
  analytics_missing: g("dev", "Mở trang, GA4 mục Thời gian thực ghi nhận lượt truy cập; tool báo đã gắn mã."),
  gsc_not_connected: g("seo", "Trang Kết nối Google báo đã kết nối Search Console."),
  ga4_not_connected: g("seo", "Trang Kết nối Google báo đã kết nối GA4."),
  ga4_no_key_events: g("dev", "Gửi thử form và bấm nút gọi: GA4 ghi nhận sự kiện chính (key event)."),
  service_no_cta: g("dev", "Trang dịch vụ có form hoặc nút liên hệ ở đầu và cuối trang."),
};

export const PILLAR_LABEL: Record<string, string> = { technical: "Kỹ thuật", content: "Nội dung", authority: "Uy tín", measurement: "Đo lường", social: "Mạng xã hội", brand: "Thương hiệu" };
export const KIND_LABEL: Record<string, string> = { fix: "Sửa lỗi", opportunity: "Cơ hội", insight: "Nhận định" };
