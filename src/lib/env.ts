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
  dfsLogin: process.env.DATAFORSEO_LOGIN || "",
  dfsPassword: process.env.DATAFORSEO_PASSWORD || "",
  psiKey: process.env.PAGESPEED_API_KEY || "",
  scrapeCreatorsKey: process.env.SCRAPECREATORS_API_KEY || "",
  /** Đặt SOCIAL_FIXTURES=1 để quét mạng xã hội bằng dữ liệu mẫu (không tốn credit), dùng khi thử nghiệm. */
  socialFixtures: process.env.SOCIAL_FIXTURES === "1",
  googleSaJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "",
  googleSaFile: process.env.GOOGLE_SERVICE_ACCOUNT_FILE || "",
  userAgent: process.env.CRAWLER_USER_AGENT || "SEOWorkbenchBot/0.1 (+internal audit)",
};

export const features = {
  get claude() {
    return Boolean(env.anthropicKey);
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
