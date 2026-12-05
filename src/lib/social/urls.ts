// Nhận diện link kênh mạng xã hội chính thức và bỏ link chia sẻ, link bài viết.
import type { Platform } from "./types";

export type SocialLink = { platform: Platform; url: string; handle: string | null };

const FB_SKIP = new Set(["sharer", "sharer.php", "share.php", "share", "dialog", "plugins", "tr", "login", "login.php", "policies", "policy.php", "help", "hashtag", "watch", "events", "groups", "photo.php", "photo", "story.php", "permalink.php", "l.php", "home.php", "marketplace", "gaming", "reel", "stories", "privacy", "terms", "legal", "business", "ads", "sharer.php"]);
const IG_SKIP = new Set(["p", "reel", "reels", "explore", "accounts", "stories", "tv", "share", "direct", "about", "developer", "legal"]);
const YT_SKIP = new Set(["watch", "embed", "playlist", "results", "shorts", "feed", "hashtag", "live", "t", "about", "premium", "howyoutubeworks", "redirect"]);
const LI_KINDS = new Set(["company", "school", "showcase"]);

const clean = (s: string) => decodeURIComponent(s).trim();

/** Trả về kênh nếu URL là trang hồ sơ của một thương hiệu, ngược lại null. */
export function classifySocialUrl(raw: string): SocialLink | null {
  let u: URL;
  try {
    u = new URL(raw.trim().startsWith("http") ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|web|vi-vn|mbasic|l)\./, "");
  const seg = u.pathname.split("/").filter(Boolean).map((s) => {
    try {
      return clean(s);
    } catch {
      return s;
    }
  });
  const first = seg[0]?.toLowerCase() ?? "";

  if (host === "facebook.com" || host === "fb.com" || host === "fb.me") {
    if (!first || FB_SKIP.has(first)) return null;
    if (first === "profile.php") {
      const id = u.searchParams.get("id");
      return id ? { platform: "facebook", url: `https://www.facebook.com/profile.php?id=${id}`, handle: id } : null;
    }
    if (first === "people" && seg[2]) return { platform: "facebook", url: `https://www.facebook.com/people/${seg[1]}/${seg[2]}`, handle: seg[2] };
    if (first === "pages" && seg[2]) return { platform: "facebook", url: `https://www.facebook.com/pages/${seg[1]}/${seg[2]}`, handle: seg[2] };
    if (first === "p" && seg[1]) return { platform: "facebook", url: `https://www.facebook.com/p/${seg[1]}`, handle: seg[1] };
    if (seg[1] && ["posts", "videos", "photos", "reels"].includes(seg[1].toLowerCase()) && seg[2]) return { platform: "facebook", url: `https://www.facebook.com/${seg[0]}`, handle: seg[0] };
    return { platform: "facebook", url: `https://www.facebook.com/${seg[0]}`, handle: seg[0] };
  }
  if (host === "instagram.com") {
    if (!first || IG_SKIP.has(first)) return null;
    return { platform: "instagram", url: `https://www.instagram.com/${seg[0]}`, handle: seg[0].replace(/^@/, "") };
  }
  if (host === "tiktok.com") {
    if (!first.startsWith("@") || first.length < 2) return null;
    return { platform: "tiktok", url: `https://www.tiktok.com/${seg[0]}`, handle: seg[0].slice(1) };
  }
  if (host === "youtube.com") {
    if (first.startsWith("@") && first.length > 1) return { platform: "youtube", url: `https://www.youtube.com/${seg[0]}`, handle: seg[0] };
    if (["channel", "c", "user"].includes(first) && seg[1]) return { platform: "youtube", url: `https://www.youtube.com/${first}/${seg[1]}`, handle: seg[1] };
    if (!first || YT_SKIP.has(first) || seg.length > 1) return null;
    return { platform: "youtube", url: `https://www.youtube.com/${seg[0]}`, handle: seg[0] };
  }
  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) {
    if (!LI_KINDS.has(first) || !seg[1]) return null;
    return { platform: "linkedin", url: `https://www.linkedin.com/${first}/${seg[1]}`, handle: seg[1] };
  }
  if (host === "zalo.me" || host === "oa.zalo.me") {
    if (!first || ["share", "s", "g", "pc"].includes(first)) return null;
    return { platform: "zalo", url: `https://zalo.me/${seg[0]}`, handle: seg[0] };
  }
  if (host === "g.page" || host === "maps.app.goo.gl" || (host === "goo.gl" && first === "maps") || host === "g.co") {
    if (!first) return null;
    return { platform: "gmaps", url: `https://${host}${u.pathname}`, handle: null };
  }
  if ((host === "google.com" || host.startsWith("google.") || host === "maps.google.com") && (u.pathname.startsWith("/maps/place/") || u.searchParams.has("cid"))) {
    const cid = u.searchParams.get("cid");
    return { platform: "gmaps", url: cid ? `https://www.google.com/maps?cid=${cid}` : `https://www.google.com${u.pathname.split("/").slice(0, 4).join("/")}`, handle: seg[2] ? clean(seg[2]).replace(/\+/g, " ") : null };
  }
  return null;
}

const URL_RE = /https?:\\?\/\\?\/[^\s"'<>\\)]+(?:\\\/[^\s"'<>\\)]+)*/g;

/** Tìm mọi link kênh mạng xã hội trong một đoạn HTML (thẻ a, JSON-LD sameAs, script). */
export function findSocialLinks(html: string): SocialLink[] {
  const out = new Map<string, SocialLink>();
  for (const m of html.match(URL_RE) ?? []) {
    const link = classifySocialUrl(m.replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/[.,;]+$/, ""));
    if (link) out.set(`${link.platform}:${link.url.toLowerCase()}`, link);
  }
  return [...out.values()];
}
