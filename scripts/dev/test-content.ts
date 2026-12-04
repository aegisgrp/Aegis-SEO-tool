import { scoreArticle, loadArticleHtml, findDuplicates } from "../../src/lib/content/score";
import { sql } from "../../src/lib/db";

const html = `<html><head><title>Thành lập công ty tại Việt Nam: quy trình, chi phí 2026</title>
<meta name="description" content="Thành lập công ty tại Việt Nam: quy trình từng bước, hồ sơ, chi phí và thời gian. Nhận tư vấn miễn phí từ luật sư."></head>
<body><h1>Thành lập công ty tại Việt Nam</h1><p>Thành lập công ty tại Việt Nam cần chuẩn bị hồ sơ và đăng ký với Sở Kế hoạch và Đầu tư. Bài viết hướng dẫn chi tiết.</p>
<h2>Hồ sơ cần chuẩn bị</h2><p>Giấy đề nghị đăng ký doanh nghiệp. Điều lệ công ty. Danh sách thành viên.</p>
<h2>Quy trình thực hiện</h2><h4>Bước 1</h4><p>Nộp hồ sơ online.</p>
<h2>Chi phí</h2><img src="a.jpg"><img src="b.jpg" alt="chi phí thành lập công ty">
<a href="/dich-vu/thanh-lap-cong-ty">dịch vụ</a><a href="https://integritasvulegal.com/lien-he">liên hệ</a><a href="tel:0900000000">Gọi ngay</a></body></html>`;
const r = scoreArticle(html, "thành lập công ty tại Việt Nam", { domain: "https://integritasvulegal.com", language: "vi", targetWords: 1200 });
console.log("PASTE score", r.score);
for (const i of r.items) console.log(` ${i.level.padEnd(4)} ${i.id.padEnd(16)} ${i.value}`);

const loaded = await loadArticleHtml("url", "https://integritasvulegal.com/");
console.log("URL load", loaded.error ?? `${loaded.html.length} bytes from ${loaded.baseUrl}`);
if (!loaded.error) {
  const r2 = scoreArticle(loaded.html, "luật sư", { domain: "https://integritasvulegal.com", baseUrl: loaded.baseUrl });
  console.log("URL score", r2.score, r2.meta);
}
const g = await loadArticleHtml("gdoc", "https://docs.google.com/document/d/abc123/edit");
console.log("gdoc invalid doc ->", g.error);
console.log("dups", await findDuplicates(1, null, "legal disclaimer", "Legal Disclaimer for clients", null));
await sql.end();
