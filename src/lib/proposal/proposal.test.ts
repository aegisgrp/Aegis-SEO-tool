import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { buildBlocks } from "./blocks";
import { renderDocx, imageSize } from "./render-docx";
import { renderHtml } from "./render-html";
import { SAMPLE } from "./sample";

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const squash = (s: string) => decode(s).replace(/\s+/g, "");

async function docxParts(buf: Buffer) {
  const zip = unzipSync(new Uint8Array(buf));
  return Object.fromEntries(Object.entries(zip).map(([k, v]) => [k, strFromU8(v)]));
}
const docxText = (xml: string) => squash([...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(""));
const htmlText = (html: string) => squash(html.replace(/^[\s\S]*<body>/, "").replace(/<[^>]+>/g, ""));

test("Word và HTML (PDF) có cùng nội dung, giữ đúng dấu tiếng Việt", async () => {
  const built = buildBlocks(SAMPLE, { closing: "Báo giá có hiệu lực 30 ngày." });
  const parts = await docxParts(await renderDocx(built));
  const word = docxText(parts["word/document.xml"]);
  const html = htmlText(renderHtml(built));
  assert.equal(word, html);
  assert.ok(word.includes(squash("Luật Mẫu & Cộng sự")));
  assert.ok(word.includes(squash("Thời gian tải nội dung chính chậm")));
  assert.ok(word.includes(squash("Báo giá có hiệu lực 30 ngày.")));
});

test("file Word dùng Times New Roman 13, khổ A4, lề trái 3 cm, có số trang", async () => {
  const parts = await docxParts(await renderDocx(buildBlocks(SAMPLE)));
  assert.match(parts["word/styles.xml"], /w:ascii="Times New Roman"/);
  assert.match(parts["word/styles.xml"], /<w:sz w:val="26"\/>/);
  assert.match(parts["word/document.xml"], /<w:pgSz w:w="11906" w:h="16838"/);
  assert.match(parts["word/document.xml"], /w:left="1701"/);
  assert.match(parts["word/document.xml"], /<w:titlePg\/>/);
  const footers = Object.entries(parts).filter(([k]) => k.startsWith("word/footer")).map(([, v]) => v).join("");
  assert.match(footers, /PAGE/);
  assert.doesNotMatch(parts["word/document.xml"], /Calibri|Arial/);
});

test("mục bị ẩn hoặc không có dữ liệu thì bỏ, số thứ tự dồn lại", () => {
  const full = buildBlocks(SAMPLE);
  assert.equal(full.sections.filter((s) => s.n !== null).length, 11);
  const noBrand = buildBlocks({ ...SAMPLE, brand: null, recs: SAMPLE.recs.filter((r) => r.pillar !== "social") }, { hidden: ["kpi"] });
  const shown = noBrand.sections.filter((s) => s.n !== null);
  assert.deepEqual(shown.map((s) => s.id), ["summary", "scorecard", "priorities", "website", "roadmap", "pricing", "requests", "appendix"]);
  assert.deepEqual(shown.map((s) => s.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  const toc = noBrand.blocks.find((b) => b.t === "toc");
  assert.ok(toc && toc.t === "toc" && toc.items[4] === "5. Lộ trình 30, 60, 90 ngày");
});

test("bảng chi phí để trống cột chi phí khi chưa điền, dùng số người dùng nhập khi có", () => {
  const blank = buildBlocks(SAMPLE).blocks.filter((b) => b.t === "table").find((b) => b.t === "table" && b.head[3] === "Chi phí");
  assert.ok(blank && blank.t === "table" && blank.rows.length >= 2 && blank.rows.every((r) => r[3] === ""));
  const filled = buildBlocks(SAMPLE, { pricing: [{ item: "Gói SEO", desc: "Tổng thể", time: "6 tháng", cost: "120.000.000 VND" }] }).blocks.find((b) => b.t === "table" && b.head[3] === "Chi phí");
  assert.ok(filled && filled.t === "table" && filled.rows[0][3] === "120.000.000 VND");
});

test("điểm chưa chấm không hiện thành 0", () => {
  const html = renderHtml(buildBlocks(SAMPLE));
  assert.match(html, /<td>Uy tín<\/td><td class="sc"><\/td>/);
  assert.match(html, /Chưa chấm/);
});

test("đọc đúng kích thước ảnh PNG", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAC0lEQVR4nGNgwAkAAB4AAVWGNDkAAAAASUVORK5CYII=", "base64");
  assert.deepEqual(imageSize(png), { w: 2, h: 3 });
});
