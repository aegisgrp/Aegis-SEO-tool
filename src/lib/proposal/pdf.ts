// In bản HTML ra PDF bằng Chromium. Chỉ chạy trong worker (web không mở trình duyệt).
export async function htmlToPdf(html: string): Promise<Buffer> {
  const mod = "playwright";
  const pw: any = await import(/* webpackIgnore: true */ mod);
  const browser = await pw.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
  } finally {
    await browser.close();
  }
}
