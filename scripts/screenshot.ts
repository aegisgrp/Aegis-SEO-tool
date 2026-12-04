// Chụp màn hình các trang để kiểm tra giao diện: npx tsx scripts/screenshot.ts /p/1 /p/1/audit
import { chromium } from "playwright";
const out = process.env.SHOT_DIR ?? ".";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
for (const path of process.argv.slice(2)) {
  await page.goto(`http://localhost:3100${path}`, { waitUntil: "networkidle" });
  const name = path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  const overlay = await page.locator("nextjs-portal").evaluateAll((els) => els.some((e) => /Unhandled Runtime Error|Runtime Error|Build Error|Console Error/.test(e.shadowRoot?.textContent ?? "")));
  console.log(path, overlay ? "NEXT ERROR OVERLAY" : "ok", errors.splice(0).join(" | "));
}
await browser.close();
