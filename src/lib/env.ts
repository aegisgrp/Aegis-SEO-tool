// Đọc .env khi chạy ngoài Next (worker, script). Next tự nạp .env.
if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile?.(".env");
  } catch {
    /* không có .env */
  }
}

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "postgres://seo:seo@localhost:5433/seo_workbench",
  appUrl: process.env.APP_URL ?? "http://localhost:3100",
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  claudeModel: process.env.CLAUDE_MODEL || "claude-opus-5-5",
  openaiKey: process.env.OPENAI_API_KEY || "",
  /** Mã từ lệnh `claude setup-token` (gói đăng ký Claude của chủ tài khoản). */
  claudeSubToken: process.env.CLAUDE_CODE_OAUTH_TOKEN || "",
  /** Thư mục giữ đăng nhập của Claude Code và Codex trên máy chủ. Trống = dùng đăng nhập sẵn có của máy. */
  aiHome: process.env.AI_HOME || "",
  dfsLogin: process.env.DATAFORSEO_LOGIN || "",
  dfsPassword: process.env.DATAFORSEO_PASSWORD || "",
  psiKey: process.env.PAGESPEED_API_KEY || "",
  scrapeCreatorsKey: process.env.SCRAPECREATORS_API_KEY || "",
  /** Đặt SOCIAL_FIXTURES=1 để quét mạng xã hội bằng dữ liệu mẫu (không tốn credit), dùng khi thử nghiệm. */
  socialFixtures: process.env.SOCIAL_FIXTURES === "1",
  googleSaJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "",
  googleSaFile: process.env.GOOGLE_SERVICE_ACCOUNT_FILE || "",
  userAgent: process.env.CRAWLER_USER_AGENT || "SEOWorkbenchBot/0.1 (+internal audit)",
  /** Khóa của cổng kiểm tra một trang (POST /api/public/check). Đọc lúc gọi để đổi được khi chạy test. */
  get publicCheckToken() {
    return process.env.PUBLIC_CHECK_TOKEN || "";
  },
  get publicCheckUserAgent() {
    return process.env.PUBLIC_CHECK_USER_AGENT || "AegisSiteCheck/1.0 (+https://aegisgrp.co)";
  },
};

/** Có ít nhất một kết nối AI dùng được. Trang Mô hình AI cập nhật cờ này mỗi lần đọc cấu hình (src/lib/ai/config.ts). */
export const aiFlag = { ready: Boolean(env.anthropicKey || env.openaiKey) };

export const features = {
  get ai() {
    return aiFlag.ready;
  },
  get dataforseo() {
    return Boolean(env.dfsLogin && env.dfsPassword);
  },
  get scrapecreators() {
    return Boolean(env.scrapeCreatorsKey) || env.socialFixtures;
  },
  get google() {
    return Boolean(env.googleSaJson || env.googleSaFile);
  },
};
