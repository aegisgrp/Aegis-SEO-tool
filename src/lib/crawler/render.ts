// Render JavaScript bằng Playwright nếu đã cài (npm i playwright && npx playwright install chromium).
let browserPromise: Promise<any> | null = null;

export async function playwrightAvailable(): Promise<boolean> {
  try {
    const mod = "playwright";
    await import(/* webpackIgnore: true */ mod);
    return true;
  } catch {
    return false;
  }
}

async function getBrowser() {
  if (!browserPromise) {
    const mod = "playwright";
    browserPromise = import(/* webpackIgnore: true */ mod).then((pw: any) => pw.chromium.launch({ headless: true }));
  }
  return browserPromise;
}

export async function renderPage(url: string, userAgent: string, mobile = true): Promise<{ html: string; status: number; finalUrl: string; ms: number } | null> {
  const started = Date.now();
  try {
    const browser = await getBrowser();
    const ctx = await browser.newContext({
      userAgent,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 },
      isMobile: mobile,
    });
    const page = await ctx.newPage();
    const resp = await page.goto(url, { waitUntil: "networkidle", timeout: 45000 });
    const html = await page.content();
    const out = { html, status: resp?.status() ?? 0, finalUrl: page.url(), ms: Date.now() - started };
    await ctx.close();
    return out;
  } catch {
    return null;
  }
}

export async function closeBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    await b?.close().catch(() => {});
    browserPromise = null;
  }
}
