// Bản Word của proposal. Đọc cùng dãy khối với bản HTML/PDF.
import {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, ImageRun, LevelFormat, LineRuleType, Packer, PageNumber, Paragraph, ShadingType,
  Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType,
} from "docx";
import type { Logo } from "../settings";
import { THEME, TWIP_PER_CM, scoreTone, scoreText } from "./theme";
import type { Built } from "./blocks";
import type { Block } from "./types";

const C = THEME.color;
const PAGE = { w: 11906, h: 16838 };
const M = { top: THEME.marginCm.top * TWIP_PER_CM, right: THEME.marginCm.right * TWIP_PER_CM, bottom: THEME.marginCm.bottom * TWIP_PER_CM, left: THEME.marginCm.left * TWIP_PER_CM };
const CONTENT = PAGE.w - Math.round(M.left) - Math.round(M.right);
const SIZE = THEME.sizePt * 2;
const LINE = Math.round(THEME.lineHeight * 240);
const thin = { style: BorderStyle.SINGLE, size: 4, color: C.line };
const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };

/** Kích thước ảnh PNG/JPEG đọc từ header của file. */
export function imageSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}

const run = (text: string, o: Partial<{ bold: boolean; italics: boolean; size: number; color: string; characterSpacing: number }> = {}) => new TextRun({ text, ...o });
const para = (children: TextRun[], o: Record<string, unknown> = {}) => new Paragraph({ children, ...o });
/** Khoảng trống mỏng sau bảng (Word cần một đoạn văn giữa hai bảng). */
const gap = () => new Paragraph({ children: [], spacing: { before: 0, after: 0, line: 160, lineRule: LineRuleType.EXACT } });

function cells(texts: string[], widths: number[], o: { head?: boolean; zebra?: boolean; size?: number } = {}) {
  return new TableRow({
    tableHeader: o.head,
    cantSplit: true,
    children: texts.map(
      (t, i) =>
        new TableCell({
          width: { size: widths[i], type: WidthType.DXA },
          verticalAlign: VerticalAlign.TOP,
          shading: o.head ? { type: ShadingType.CLEAR, fill: C.headFill, color: "auto" } : o.zebra ? { type: ShadingType.CLEAR, fill: C.zebra, color: "auto" } : undefined,
          borders: { top: thin, bottom: thin, left: thin, right: thin },
          children: [para([run(t, { bold: o.head, color: o.head ? C.headInk : undefined, size: o.size ?? 23 })], { spacing: { before: 0, after: 0, line: 276 }, alignment: AlignmentType.LEFT })],
        }),
    ),
  });
}

/** Chia bề rộng theo phần trăm, cộng phần dư vào cột cuối để tổng luôn khớp. */
function split(pcts: number[]): number[] {
  const w = pcts.map((p) => Math.floor((CONTENT * p) / 100));
  w[w.length - 1] += CONTENT - w.reduce((a, b) => a + b, 0);
  return w;
}

function render(b: Block, logo: Logo | null, state: { list: number }): (Paragraph | Table)[] {
  switch (b.t) {
    case "cover": {
      const out: Paragraph[] = [];
      if (logo) {
        const data = Buffer.from(logo.b64, "base64");
        const dim = imageSize(data);
        if (dim) {
          const k = Math.min(76 / dim.h, 227 / dim.w, 1);
          out.push(new Paragraph({ children: [new ImageRun({ type: logo.mime.includes("png") ? "png" : "jpg", data, transformation: { width: Math.round(dim.w * k), height: Math.round(dim.h * k) } })], spacing: { after: 0 } }));
        }
      }
      out.push(
        para([run(b.kicker, { size: 24, color: C.muted, characterSpacing: 80 })], { spacing: { before: logo ? 2600 : 3600, after: 80 } }),
        para([run(b.title, { bold: true, size: 56, color: C.accent })], { spacing: { after: 280, line: 276 }, alignment: AlignmentType.LEFT }),
        para([run(b.client, { bold: true, size: 32 })], { spacing: { after: 40 } }),
        para([run(b.domain, { color: C.muted })], { spacing: { after: 4200 } }),
        ...b.meta.map((m, i) => para([run(m, { size: 24 })], { spacing: { after: 40 }, border: i === 0 ? { top: { style: BorderStyle.SINGLE, size: 12, color: C.accent, space: 10 } } : undefined })),
        ...b.contact.map((m, i) => para([run(m, i ? { size: 22, color: C.muted } : { size: 24, bold: true })], { spacing: { before: i ? 0 : 160, after: 40 } })),
      );
      return out;
    }
    case "toc":
      return [
        para([run(b.title)], { heading: HeadingLevel.HEADING_1, pageBreakBefore: true }),
        ...b.items.map((i) => para([run(i)], { spacing: { before: 100, after: 100 }, border: { bottom: { style: BorderStyle.DOTTED, size: 4, color: C.line, space: 4 } } })),
      ];
    case "h1":
      return [para([run(b.text)], { heading: HeadingLevel.HEADING_1, pageBreakBefore: b.newPage, spacing: b.newPage ? undefined : { before: 520, after: 120, line: 276 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: C.accent, space: 4 } } })];
    case "h2":
      return [para([run(b.text)], { heading: HeadingLevel.HEADING_2 })];
    case "h3":
      return [para([run(b.text)], { heading: HeadingLevel.HEADING_3 })];
    case "p":
      return [
        para(
          [...(b.label ? [run(b.label + (b.text ? " " : ""), { bold: true })] : []), ...(b.text ? [run(b.text, b.muted ? { color: C.muted, size: 22 } : {})] : [])],
          { alignment: b.muted ? AlignmentType.LEFT : AlignmentType.JUSTIFIED, spacing: b.label && !b.text ? { after: 40 } : undefined },
        ),
      ];
    case "list": {
      const instance = ++state.list;
      return b.items.map((i) => para([run(i)], { numbering: { reference: b.ordered ? "steps" : "dots", level: 0, instance }, spacing: { after: 60 } }));
    }
    case "table": {
      const w = split(b.widths);
      return [
        new Table({ width: { size: CONTENT, type: WidthType.DXA }, columnWidths: w, layout: TableLayoutType.FIXED, margins: { top: 60, bottom: 60, left: 100, right: 100 }, rows: [cells(b.head, w, { head: true }), ...b.rows.map((r, i) => cells(r, w, { zebra: i % 2 === 1 }))] }),
        gap(),
      ];
    }
    case "scores": {
      const w = split([34, 11, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 25]);
      const line = { top: none, left: none, right: none, bottom: thin };
      const text = (t: string, i: number, o: Record<string, unknown> = {}, align: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT) =>
        new TableCell({ width: { size: w[i], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, borders: line, children: [para(t ? [run(t, { size: 24, ...o })] : [], { spacing: { before: 40, after: 40, line: 276 }, alignment: align })] });
      return [
        new Table({
          width: { size: CONTENT, type: WidthType.DXA },
          columnWidths: w,
          layout: TableLayoutType.FIXED,
          margins: { top: 40, bottom: 40, left: 80, right: 80 },
          rows: b.rows.map((r) => {
            const filled = r.score == null ? 0 : Math.max(1, Math.round(r.score / 10));
            const tone = scoreTone(r.score);
            return new TableRow({
              cantSplit: true,
              children: [
                text(r.label, 0),
                text(r.score == null ? "" : scoreText(r.score), 1, { bold: true }, AlignmentType.RIGHT),
                ...Array.from({ length: 10 }, (_, i) =>
                  // Thanh điểm: tô nền đoạn văn (cao cố định 9pt) thay vì tô cả ô, để thanh không cao theo dòng chữ
                  new TableCell({
                    width: { size: w[i + 2], type: WidthType.DXA },
                    verticalAlign: VerticalAlign.CENTER,
                    borders: line,
                    margins: { left: 14, right: 14, top: 0, bottom: 0 },
                    children: [new Paragraph({ children: [], shading: { type: ShadingType.CLEAR, fill: i < filled ? C[tone] : C.empty, color: "auto" }, spacing: { before: 0, after: 0, line: 180, lineRule: LineRuleType.EXACT } })],
                  }),
                ),
                text(r.note, 12, { color: C.muted, size: 22 }),
              ],
            });
          }),
        }),
        gap(),
      ];
    }
    case "callout": {
      const edge = b.tone ? C[b.tone] : C.accent;
      return [
        new Table({
          width: { size: CONTENT, type: WidthType.DXA },
          columnWidths: [CONTENT],
          layout: TableLayoutType.FIXED,
          margins: { top: 120, bottom: 120, left: 200, right: 160 },
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: CONTENT, type: WidthType.DXA },
                  shading: { type: ShadingType.CLEAR, fill: C.calloutFill, color: "auto" },
                  borders: { top: none, bottom: none, right: none, left: { style: BorderStyle.SINGLE, size: 24, color: edge } },
                  children: [para([run(b.title, { bold: true })], { spacing: { after: 40 } }), para([run(b.text)], { spacing: { after: 0 } })],
                }),
              ],
            }),
          ],
        }),
        gap(),
      ];
    }
    default: {
      const never: never = b;
      throw new Error(`Khối chưa hỗ trợ: ${JSON.stringify(never)}`);
    }
  }
}

export async function renderDocx(built: Built, logo: Logo | null = null): Promise<Buffer> {
  const state = { list: 0 };
  const heading = (size: number, before: number, color?: string) => ({ run: { font: THEME.font, size, bold: true, color: color ?? C.ink }, paragraph: { spacing: { before, after: 120, line: 276 }, keepNext: true } });
  const small = (children: (string | (typeof PageNumber)[keyof typeof PageNumber])[], italics = false) => new TextRun({ children, size: 20, color: C.muted, italics });
  const doc = new Document({
    title: built.title,
    creator: built.header.split(" · ")[0],
    styles: {
      default: {
        document: { run: { font: THEME.font, size: SIZE, color: C.ink }, paragraph: { spacing: { line: LINE, after: 120 } } },
        heading1: heading(32, 0, C.accent),
        heading2: heading(28, 280, C.accent),
        heading3: heading(26, 240),
      },
    },
    numbering: {
      config: [
        { reference: "dots", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 454, hanging: 227 } } } }] },
        { reference: "steps", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 454, hanging: 340 } } } }] },
      ],
    },
    sections: [
      {
        properties: { titlePage: true, page: { size: { width: PAGE.w, height: PAGE.h }, margin: { top: M.top, right: M.right, bottom: M.bottom, left: M.left, header: 567, footer: 567 } } },
        headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [small([built.header], true)] })] }), first: new Header({ children: [new Paragraph({ children: [] })] }) },
        footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [small(["Trang ", PageNumber.CURRENT])] })] }), first: new Footer({ children: [new Paragraph({ children: [] })] }) },
        children: built.blocks.flatMap((b) => render(b, logo, state)),
      },
    ],
  });
  return Packer.toBuffer(doc);
}
