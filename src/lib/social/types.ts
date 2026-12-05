export type Platform = "facebook" | "instagram" | "tiktok" | "youtube" | "linkedin" | "zalo" | "gmaps";

export const PLATFORMS: Record<Platform, { label: string; auto: boolean; video: boolean; credits: number }> = {
  facebook: { label: "Facebook", auto: true, video: false, credits: 5 },
  instagram: { label: "Instagram", auto: true, video: false, credits: 2 },
  tiktok: { label: "TikTok", auto: true, video: true, credits: 2 },
  youtube: { label: "YouTube", auto: true, video: true, credits: 2 },
  linkedin: { label: "LinkedIn", auto: true, video: false, credits: 2 },
  zalo: { label: "Zalo OA", auto: false, video: false, credits: 0 },
  gmaps: { label: "Google Maps", auto: false, video: false, credits: 0 },
};
export const PLATFORM_ORDER = Object.keys(PLATFORMS) as Platform[];

export type Post = {
  date: string | null;
  text: string;
  url?: string;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
};

/** Dữ liệu thô đã chuẩn hóa của một kênh. */
export type ProfileData = {
  name?: string;
  followers: number | null;
  bio?: string;
  website?: string;
  verified?: boolean;
  category?: string;
  rating?: number | null;
  reviews?: number | null;
  posts: Post[];
  /** Kênh không trả số tương tác theo bài (ví dụ LinkedIn). */
  noEngagement?: boolean;
  source: string;
};

/** Số liệu nhập tay cho một kênh. Ô để trống nghĩa là dùng số tự động. */
export type Manual = { followers?: number; posts_per_month?: number; engagement_rate?: number; rating?: number; reviews?: number; note?: string };

export type Metrics = {
  followers: number | null;
  postsPerMonth: number | null;
  /** Tỷ lệ tương tác theo người theo dõi, tính bằng %. */
  engagementRate: number | null;
  /** Tỷ lệ tương tác theo lượt xem (kênh video), tính bằng %. */
  viewRate: number | null;
  avgEngagement: number | null;
  avgViews: number | null;
  lastPostDays: number | null;
  postsAnalyzed: number;
  rating: number | null;
  reviews: number | null;
  hasBio: boolean | null;
  linksToSite: boolean | null;
  /** Trường nào lấy từ số nhập tay. */
  manual: string[];
};
