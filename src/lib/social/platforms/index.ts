// Lấy dữ liệu công khai của từng nền tảng và chuẩn hóa về một dạng chung.
import { scGet } from "../../connectors/scrapecreators";
import { gcall } from "../../connectors/google";
import { features, env } from "../../env";
import type { Platform, Post, ProfileData } from "../types";

/** Đọc số từ nhiều dạng: 1200, "1,200", "12.5K", "1.2M subscribers". */
export function n(x: unknown): number | null {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x !== "string") return null;
  const m = x.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[m[2]?.toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(Number(m[1]) * mult);
}

/** Đọc ngày từ giây, mili giây, chuỗi ISO hoặc dạng "3 weeks ago". */
export function when(x: unknown, now = Date.now()): string | null {
  if (x == null || x === "") return null;
  if (typeof x === "number") return new Date(x < 1e12 ? x * 1000 : x).toISOString();
  const s = String(x);
  if (/^\d{9,13}$/.test(s)) return when(Number(s), now);
  const rel = s.match(/(\d+)\s*(minute|hour|day|week|month|year)s?\s+ago/i);
  if (rel) {
    const unit = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 }[rel[2].toLowerCase() as "day"];
    return new Date(now - Number(rel[1]) * unit).toISOString();
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

const txt = (x: unknown, max = 500) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
type Ctx = { projectId: number; url: string; handle: string | null };

async function facebook({ projectId, url }: Ctx): Promise<ProfileData> {
  const p = await scGet("/v1/facebook/profile", { url }, projectId, "facebook.profile");
  const posts: Post[] = [];
  let cursor: string | undefined;
  // Mỗi lượt gọi trả về 3 bài; lấy tối đa 4 lượt (12 bài gần nhất)
  for (let i = 0; i < 4; i++) {
    const j = await scGet("/v1/facebook/profile/posts", { url, cursor }, projectId, "facebook.posts").catch((e) => (posts.length ? null : Promise.reject(e)));
    if (!j) break;
    for (const x of arr(j.posts)) posts.push({ date: when(x.publishTime ?? x.publish_time), text: txt(x.text), url: x.url ?? x.permalink, likes: n(x.reactionCount), comments: n(x.commentCount), shares: null, views: n(x.videoViewCount) });
    cursor = j.cursor ?? j.nextCursor;
    if (!cursor || !arr(j.posts).length) break;
  }
  return { name: txt(p.name, 120), followers: n(p.followerCount ?? p.followers), bio: txt(p.pageIntro ?? p.about ?? p.intro), website: txt(p.website, 200), category: txt(p.category, 80), posts, source: "ScrapeCreators" };
}

async function instagram({ projectId, handle }: Ctx): Promise<ProfileData> {
  const j = await scGet("/v1/instagram/profile", { handle: handle ?? undefined }, projectId, "instagram.profile");
  const u = j?.data?.user ?? j?.user ?? j ?? {};
  const pj = await scGet("/v2/instagram/user/posts", { handle: handle ?? undefined }, projectId, "instagram.posts").catch(() => null);
  const posts: Post[] = arr(pj?.items ?? pj?.posts).map((x) => ({ date: when(x.taken_at), text: txt(x.caption?.text ?? x.caption), url: x.code ? `https://www.instagram.com/p/${x.code}` : undefined, likes: n(x.like_count), comments: n(x.comment_count), shares: null, views: n(x.play_count ?? x.view_count) }));
  return { name: txt(u.full_name, 120), followers: n(u.edge_followed_by?.count ?? u.follower_count), bio: txt(u.biography), website: txt(u.external_url, 200), verified: Boolean(u.is_verified), category: txt(u.category_name, 80), posts, source: "ScrapeCreators" };
}

async function tiktok({ projectId, handle }: Ctx): Promise<ProfileData> {
  const j = await scGet("/v1/tiktok/profile", { handle: handle ?? undefined }, projectId, "tiktok.profile");
  const vj = await scGet("/v3/tiktok/profile/videos", { handle: handle ?? undefined }, projectId, "tiktok.videos").catch(() => null);
  const posts: Post[] = arr(vj?.aweme_list ?? vj?.videos).map((x) => ({ date: when(x.create_time), text: txt(x.desc), url: x.share_url, likes: n(x.statistics?.digg_count), comments: n(x.statistics?.comment_count), shares: n(x.statistics?.share_count), views: n(x.statistics?.play_count) }));
  return { name: txt(j?.user?.nickname, 120), followers: n(j?.stats?.followerCount ?? j?.statsV2?.followerCount), bio: txt(j?.user?.signature), website: txt(j?.user?.bioLink?.link, 200), verified: Boolean(j?.user?.verified), posts, source: "ScrapeCreators" };
}

const YT = "https://www.googleapis.com/youtube/v3";
const YT_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

/** YouTube Data API chính thức (cần bật API trong Google Cloud). Có đủ lượt thích và bình luận. */
async function youtubeOfficial({ projectId, url, handle }: Ctx): Promise<ProfileData> {
  const q = handle?.startsWith("@") ? `forHandle=${encodeURIComponent(handle)}` : /\/channel\//.test(url) ? `id=${encodeURIComponent(handle ?? "")}` : `forUsername=${encodeURIComponent(handle ?? "")}`;
  const c = await gcall(`${YT}/channels?part=snippet,statistics,contentDetails&${q}`, { scope: YT_SCOPE, projectId, op: "youtube.channel" });
  const ch = c.items?.[0];
  if (!ch) throw new Error("YouTube: không tìm thấy kênh");
  const uploads = ch.contentDetails?.relatedPlaylists?.uploads;
  const pl = uploads ? await gcall(`${YT}/playlistItems?part=contentDetails&maxResults=15&playlistId=${uploads}`, { scope: YT_SCOPE, projectId, op: "youtube.uploads" }) : { items: [] };
  const ids = arr(pl.items).map((i) => i.contentDetails?.videoId).filter(Boolean);
  const v = ids.length ? await gcall(`${YT}/videos?part=snippet,statistics&id=${ids.join(",")}`, { scope: YT_SCOPE, projectId, op: "youtube.videos" }) : { items: [] };
  const posts: Post[] = arr(v.items).map((x) => ({ date: when(x.snippet?.publishedAt), text: txt(x.snippet?.title), url: `https://www.youtube.com/watch?v=${x.id}`, likes: n(x.statistics?.likeCount), comments: n(x.statistics?.commentCount), shares: null, views: n(x.statistics?.viewCount) }));
  const hidden = ch.statistics?.hiddenSubscriberCount;
  return { name: txt(ch.snippet?.title, 120), followers: hidden ? null : n(ch.statistics?.subscriberCount), bio: txt(ch.snippet?.description), posts, source: "YouTube Data API" };
}

async function youtubeScrape({ projectId, url, handle }: Ctx): Promise<ProfileData> {
  const params = handle?.startsWith("@") ? { handle: handle.slice(1) } : /\/channel\//.test(url) ? { channelId: handle ?? undefined } : { url };
  const c = await scGet("/v1/youtube/channel", params, projectId, "youtube.channel");
  const vj = await scGet("/v1/youtube/channel-videos", params, projectId, "youtube.videos").catch(() => null);
  // Nguồn này không có lượt thích theo video nên không tính tỷ lệ tương tác
  const posts: Post[] = arr(vj?.videos).map((x) => ({ date: when(x.publishedTime ?? x.publishedTimeText), text: txt(x.title), url: x.url, likes: null, comments: null, shares: null, views: n(x.viewCountInt ?? x.viewCountText) }));
  return { name: txt(c.name, 120), followers: n(c.subscriberCount ?? c.subscriberCountText), bio: txt(c.description), posts, noEngagement: true, source: "ScrapeCreators" };
}

async function youtube(ctx: Ctx): Promise<ProfileData> {
  if (features.google && !env.socialFixtures) {
    try {
      return await youtubeOfficial(ctx);
    } catch {
      /* API chưa bật hoặc lỗi: dùng nguồn dự phòng */
    }
  }
  return youtubeScrape(ctx);
}

async function linkedin({ projectId, url }: Ctx): Promise<ProfileData> {
  const c = await scGet("/v1/linkedin/company", { url }, projectId, "linkedin.company");
  const pj = await scGet("/v1/linkedin/company/posts", { url }, projectId, "linkedin.posts").catch(() => null);
  const posts: Post[] = arr(pj?.posts).map((x) => ({ date: when(x.datePublished), text: txt(x.text), url: x.url, likes: null, comments: null, shares: null, views: null }));
  return { name: txt(c.name, 120), followers: n(c.followers ?? c.followerCount), bio: txt(c.description), website: txt(c.website, 200), category: txt(c.industry, 80), posts, noEngagement: true, source: "ScrapeCreators" };
}

const FETCHERS: Partial<Record<Platform, (c: Ctx) => Promise<ProfileData>>> = { facebook, instagram, tiktok, youtube, linkedin };

/** Trả về null với nền tảng chỉ nhập tay (Zalo OA, Google Maps). */
export function fetchProfile(platform: Platform, ctx: Ctx): Promise<ProfileData> | null {
  const f = FETCHERS[platform];
  return f ? f(ctx) : null;
}
