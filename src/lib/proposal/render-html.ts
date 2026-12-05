// Bản HTML của proposal: dùng để xem trước trong tool và để in ra PDF.
import type { Logo } from "../settings";
import { THEME, scoreTone, scoreText } from "./theme";
import type { Built } from "./blocks";
import type { Block } from "./types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cssStr = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ")}"`;
const C = THEME.color;

function block(b: Block, logo: Logo | null): string {
  switch (b.t) {
    case "cover":
      return `<section class="cover">${logo ? `<img class="logo" src="data:${logo.mime};base64,${logo.b64}" alt="">` : ""}<p class="kicker">${esc(b.kicker)}</p><p class="title">${esc(b.title)}</p><p class="client">${esc(b.client)}</p><p class="domain">${esc(b.domain)}</p><div class="cover-foot">${b.meta.map((m) => `<p>${esc(m)}</p>`).join("")}${b.contact.map((m, i) => `<p class="${i ? "contact" : "agency"}">${esc(m)}</p>`).join("")}</div></section>`;
    case "toc":
      return `<h1 class="toc-title">${esc(b.title)}</h1><div class="toc">${b.items.map((i) => `<p>${esc(i)}</p>`).join("")}</div>`;
    case "h1":
      return `<h1${b.newPage ? "" : ' class="flow"'}>${esc(b.text)}</h1>`;
    case "h2":
      return `<h2>${esc(b.text)}</h2>`;
    case "h3":
      return `<h3>${esc(b.text)}</h3>`;
    case "p":
      return `<p${b.muted ? ' class="muted"' : b.label && !b.text ? ' class="lead"' : ""}>${b.label ? `<strong>${esc(b.label)}</strong>${b.text ? " " : ""}` : ""}${esc(b.text)}</p>`;
    case "list":
      return `<${b.ordered ? "ol" : "ul"}>${b.items.map((i) => `<li>${esc(i)}</li>`).join("")}</${b.ordered ? "ol" : "ul"}>`;
    case "table":
      return `<table class="data"><colgroup>${b.widths.map((w) => `<col style="width:${w}%">`).join("")}</colgroup><thead><tr>${b.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    case "scores":
      return `<table class="scores"><colgroup><col style="width:34%"><col style="width:11%">${'<col style="width:3%">'.repeat(10)}<col style="width:25%"></colgroup><tbody>${b.rows
        .map((r) => {
          const filled = r.score == null ? 0 : Math.max(1, Math.round(r.score / 10));
          const tone = scoreTone(r.score);
          return `<tr><td>${esc(r.label)}</td><td class="sc">${r.score == null ? "" : scoreText(r.score)}</td>${Array.from({ length: 10 }, (_, i) => `<td class="bar ${i < filled ? tone : "empty"}"></td>`).join("")}<td class="note">${esc(r.note)}</td></tr>`;
        })
        .join("")}</tbody></table>`;
    case "callout":
      return `<div class="callout ${b.tone ?? ""}"><p><strong>${esc(b.title)}</strong></p><p>${esc(b.text)}</p></div>`;
    default: {
      const never: never = b;
      throw new Error(`Khối chưa hỗ trợ: ${JSON.stringify(never)}`);
    }
  }
}

export function renderHtml(built: Built, logo: Logo | null = null): string {
  const m = THEME.marginCm;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(built.title)}</title><style>
@page { size: A4; margin: ${m.top}cm ${m.right}cm ${m.bottom}cm ${m.left}cm;
  @top-right { content: ${cssStr(built.header)}; font: italic 10pt "${THEME.font}", "${THEME.fallback}", serif; color: #${C.muted}; }
  @bottom-center { content: "Trang " counter(page); font: 10pt "${THEME.font}", "${THEME.fallback}", serif; color: #${C.muted}; } }
@page :first { @top-right { content: none; } @bottom-center { content: none; } }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font: ${THEME.sizePt}pt/${THEME.lineHeight} "${THEME.font}", "${THEME.fallback}", serif; color: #${C.ink}; }
@media screen { body { max-width: 16cm; margin: 0 auto; padding: 1.2cm 0.6cm; } .cover { min-height: 22cm; } }
p { margin: 0 0 6pt; text-align: justify; }
p.muted { color: #${C.muted}; font-size: 11pt; text-align: left; }
p.lead { margin-bottom: 2pt; }
h1 { font-size: 16pt; color: #${C.accent}; margin: 0 0 10pt; padding-bottom: 4pt; border-bottom: 1.5pt solid #${C.accent}; break-before: page; break-after: avoid; }
h1.flow { break-before: auto; break-after: avoid; margin-top: 26pt; }
h2 { font-size: 14pt; color: #${C.accent}; margin: 14pt 0 6pt; break-after: avoid; }
h3 { font-size: 13pt; margin: 12pt 0 4pt; break-after: avoid; }
ul, ol { margin: 0 0 6pt; padding-left: 0.8cm; } li { margin-bottom: 3pt; }
table { width: 100%; border-collapse: collapse; margin: 6pt 0 10pt; table-layout: fixed; }
table.data th, table.data td { border: 0.5pt solid #${C.line}; padding: 4pt 6pt; vertical-align: top; text-align: left; font-size: 11.5pt; overflow-wrap: anywhere; }
table.data th { background: #${C.headFill}; color: #${C.headInk}; }
table.data tbody tr:nth-child(even) td { background: #${C.zebra}; }
table.data tr, table.scores tr, .callout { break-inside: avoid; }
table.scores td { padding: 5pt 6pt; border-bottom: 0.5pt solid #${C.line}; font-size: 12pt; }
table.scores td.sc { text-align: right; font-weight: bold; }
table.scores td.bar { padding: 0; border-left: 1.5pt solid #fff; border-right: 1.5pt solid #fff; border-bottom: 0.5pt solid #${C.line}; background-clip: content-box; height: 9pt; }
table.scores td.bar.good { background: linear-gradient(#${C.good}, #${C.good}) center / 100% 9pt no-repeat; }
table.scores td.bar.warn { background: linear-gradient(#${C.warn}, #${C.warn}) center / 100% 9pt no-repeat; }
table.scores td.bar.bad { background: linear-gradient(#${C.bad}, #${C.bad}) center / 100% 9pt no-repeat; }
table.scores td.bar.empty { background: linear-gradient(#${C.empty}, #${C.empty}) center / 100% 9pt no-repeat; }
table.scores td.note { color: #${C.muted}; font-size: 11pt; padding-left: 10pt; }
.callout { background: #${C.calloutFill}; border-left: 3pt solid #${C.accent}; padding: 8pt 12pt; margin: 8pt 0 10pt; }
.callout.good { border-left-color: #${C.good}; } .callout.warn { border-left-color: #${C.warn}; } .callout.bad { border-left-color: #${C.bad}; }
.callout p { margin: 0 0 2pt; text-align: left; }
.cover { display: flex; flex-direction: column; height: 25.4cm; }
.cover .logo { max-height: 2cm; max-width: 6cm; align-self: flex-start; }
.cover p { text-align: left; }
.cover .kicker { margin-top: 6cm; font-size: 12pt; letter-spacing: 0.3em; color: #${C.muted}; }
.cover .title { font-size: 28pt; line-height: 1.15; font-weight: bold; color: #${C.accent}; margin: 6pt 0 14pt; }
.cover .client { font-size: 16pt; font-weight: bold; margin-bottom: 2pt; }
.cover .domain { color: #${C.muted}; }
.cover-foot { margin-top: auto; border-top: 1.5pt solid #${C.accent}; padding-top: 10pt; }
.cover-foot p { margin: 0 0 2pt; font-size: 12pt; } .cover-foot .agency { font-weight: bold; margin-top: 8pt; } .cover-foot .contact { color: #${C.muted}; font-size: 11pt; }
h1.toc-title { border-bottom: 0; }
.toc p { border-bottom: 0.5pt dotted #${C.line}; padding: 5pt 0; margin: 0; text-align: left; }
</style></head><body>${built.blocks.map((b) => block(b, logo)).join("\n")}</body></html>`;
}
