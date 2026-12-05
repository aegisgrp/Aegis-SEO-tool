// Dữ liệu mẫu theo đúng dạng trả về của ScrapeCreators, dùng khi SOCIAL_FIXTURES=1 và trong test.
const ago = (days: number) => Math.floor((Date.now() - days * 86400000) / 1000);
const iso = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

export function fixture(path: string, params: Record<string, string | undefined>): any {
  if (params.handle === "fail" || params.url?.includes("/fail")) throw new Error("ScrapeCreators: không tìm thấy kênh (có thể đã đổi tên hoặc để riêng tư)");
  switch (path) {
    case "/v1/facebook/profile":
      return { name: "Thương hiệu Mẫu", followerCount: 12500, likeCount: 11800, category: "Dịch vụ pháp lý", pageIntro: "Tư vấn pháp luật doanh nghiệp, đầu tư và giải quyết tranh chấp tại Việt Nam.", website: "https://example.com" };
    case "/v1/facebook/profile/posts":
      return params.cursor
        ? { posts: [3, 4, 5].map((i) => ({ publishTime: ago(i * 9), text: `Bài cũ số ${i}: cập nhật quy định mới về lao động.`, url: `https://facebook.com/x/posts/${i}`, reactionCount: 14 + i, commentCount: 1, videoViewCount: null })), cursor: null }
        : { posts: [0, 1, 2].map((i) => ({ publishTime: ago(2 + i * 6), text: `Bài mới số ${i}: lưu ý khi ký hợp đồng thương mại.`, url: `https://facebook.com/x/posts/n${i}`, reactionCount: 22 + i * 3, commentCount: 2, videoViewCount: null })), cursor: "next" };
    case "/v1/instagram/profile":
      return { data: { user: { full_name: "Thương hiệu Mẫu", edge_followed_by: { count: 3200 }, biography: "Hãng luật doanh nghiệp. Liên hệ qua website.", external_url: null, is_verified: false, category_name: "Lawyer & Law Firm" } } };
    case "/v2/instagram/user/posts":
      return { items: Array.from({ length: 8 }, (_, i) => ({ taken_at: ago(4 + i * 11), caption: { text: `Hình ảnh hoạt động văn phòng ${i}` }, media_type: 1, like_count: 30 + i, comment_count: 1, play_count: null, code: `IG${i}` })) };
    case "/v1/tiktok/profile":
      return { user: { nickname: "Thương hiệu Mẫu", signature: "Kiến thức pháp luật mỗi ngày", verified: false, bioLink: { link: "https://example.com" } }, stats: { followerCount: 8400, heartCount: 91000, videoCount: 120 } };
    case "/v3/tiktok/profile/videos":
      return { aweme_list: Array.from({ length: 10 }, (_, i) => ({ create_time: ago(1 + i * 3), desc: `Giải thích nhanh điều khoản phạt vi phạm #${i}`, statistics: { digg_count: 400 + i * 20, comment_count: 12, share_count: 8, play_count: 9000 + i * 500 }, share_url: `https://tiktok.com/@x/video/${i}` })) };
    case "/v1/youtube/channel":
      return { name: "Thương hiệu Mẫu", subscriberCount: 1500, description: "Kênh chia sẻ kiến thức pháp luật.", videoCountText: "45 videos" };
    case "/v1/youtube/channel-videos":
      return { videos: Array.from({ length: 6 }, (_, i) => ({ title: `Hội thảo pháp lý kỳ ${i}`, publishedTime: iso(20 + i * 30), viewCountInt: 300 + i * 40, url: `https://youtube.com/watch?v=${i}` })) };
    case "/v1/linkedin/company":
      return { name: "Thương hiệu Mẫu", description: "Công ty luật chuyên về doanh nghiệp và đầu tư.", website: "https://example.com", employeeCount: 35, industry: "Law Practice" };
    case "/v1/linkedin/company/posts":
      return { posts: Array.from({ length: 5 }, (_, i) => ({ datePublished: iso(6 + i * 12), text: `Bài phân tích chuyên môn số ${i}`, url: `https://linkedin.com/posts/${i}` })) };
    default:
      throw new Error(`Chưa có dữ liệu mẫu cho ${path}`);
  }
}
