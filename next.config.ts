import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["postgres", "cheerio", "playwright"],
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
};

export default nextConfig;
