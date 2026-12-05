// Tìm cơ hội tăng trưởng từ dữ liệu Search Console. Các hàm ở đây thuần túy (không gọi database) để dễ kiểm thử.
import type { RecDetails } from "../recommendations";
import type { OwnerRole } from "../checks/guide";
import { CTR_BASIS, clickGain, expectedCtr } from "./ctr-curve";

export type PQ = { page: string; query: string; clicks: number; impressions: number; position: number };
export type PageRow = { page: string; clicks: number; impressions: number; position: number };
export type Opp = { ref: string; type: "striking" | "decay" | "cannibal" | "lowctr" | "gap"; title: string; effort: "S" | "M" | "L"; owner: OwnerRole; estGain: number | null; details: RecDetails };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const vn = (n: number, d = 1) => n.toLocaleString("vi-VN", { maximumFractionDigits: d });
export const pathOf = (u: string) => {
  try {
    const x = new URL(u);
    return decodeURI(x.pathname + x.search) || "/";
  } catch {
    return u;
  }
};
const short = (u: string) => {
  const p = pathOf(u);
  return p.length > 60 ? `${p.slice(0, 57)}...` : p;
};
/** Bỏ tiền tố ngôn ngữ để nhận ra hai bản dịch của cùng một trang. */
const stripLocale = (u: string) => pathOf(u).replace(/^\/[a-z]{2}(-[a-zA-Z]{2})?(?=\/|$)/, "") || "/";

export function isBrandQuery(query: string, tokens: string[]): boolean {
  const q = fold(query);
  const tight = q.replace(/\s+/g, "");
  return tokens.some((t) => t.length >= 3 && (q.includes(t) || tight.includes(t.replace(/\s+/g, ""))));
}
export const brandTokens = (brand: string, domain: string) => [fold(brand), fold(domain.replace(/^https?:\/\//, "").replace(/^www\./, "").split(".")[0])].filter((t) => t.length >= 3);

const basePage = (rows: PageRow[], page: string, periodEnd: string) => {
  const r = rows.find((x) => x.page === page);
  return r ? { page, clicks: r.clicks, impressions: r.impressions, position: Math.round(r.position * 10) / 10, period_end: periodEnd } : { page, period_end: periodEnd };
};

/** Từ khóa đang ở vị trí 4 đến 15: gần trang đầu, đẩy nhẹ là có thêm lượt nhấp. */
export function striking(rows: PQ[], pages: PageRow[], tokens: string[], periodEnd: string, opts = { minImpressions: 20, max: 8 }): Opp[] {
  const byPage = new Map<string, (PQ & { gain: number; target: number })[]>();
  for (const r of rows) {
    if (r.position < 4 || r.position > 15 || r.impressions < opts.minImpressions || isBrandQuery(r.query, tokens)) continue;
    const target = r.position <= 10 ? 3 : 8;
    const gain = clickGain(r.impressions, r.position, target);
    (byPage.get(r.page) ?? byPage.set(r.page, []).get(r.page)!).push({ ...r, gain, target });
  }
  return [...byPage]
    .map(([page, qs]) => ({ page, qs: qs.sort((a, b) => b.gain - a.gain), gain: qs.reduce((a, q) => a + q.gain, 0) }))
    .filter((x) => x.gain >= 2)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, opts.max)
    .map(({ page, qs, gain }) => ({
      ref: `striking:${pathOf(page)}`,
      type: "striking" as const,
      title: `Đẩy trang ${short(page)} lên top 3 cho "${qs[0].query}"${qs.length > 1 ? ` và ${qs.length - 1} truy vấn khác` : ""}`,
      effort: "M" as const,
      owner: "content" as const,
      estGain: Math.round(gain),
      details: {
        why: "Trang đang đứng gần đầu kết quả cho các truy vấn này. Phần lớn lượt nhấp rơi vào 3 vị trí đầu, nên tăng vài bậc mang lại nhiều lượt truy cập hơn hẳn so với viết trang mới.",
        evidence: qs.slice(0, 5).map((q) => ({ label: `"${q.query}"`, value: `vị trí ${vn(q.position)}, ${vn(q.impressions, 0)} lượt hiển thị, ${q.clicks} lượt nhấp` })),
        steps: [
          "Tìm thử các truy vấn trên Google, xem 3 kết quả đầu trả lời điều gì mà trang mình chưa có.",
          "Bổ sung một mục (tiêu đề H2) trả lời trực tiếp truy vấn chính; đưa cụm từ vào title và đoạn mở đầu một cách tự nhiên.",
          "Thêm 2 đến 3 link nội bộ từ các trang liên quan, chữ gắn link mô tả đúng chủ đề.",
          "Cập nhật ngày chỉnh sửa, rồi vào Search Console, mục Kiểm tra URL, bấm Yêu cầu lập chỉ mục.",
        ],
        verify: "Sau 28 ngày, Search Console cho thấy vị trí trung bình của truy vấn chính tăng ít nhất 2 bậc.",
        examples: [{ url: page }],
        gain_basis: CTR_BASIS,
        baseline: basePage(pages, page, periodEnd),
      },
    }));
}

/** Trang mất từ 30% lượt nhấp so với 28 ngày trước đó. */
export function decay(cur: PageRow[], prev: PageRow[], periodEnd: string, opts = { minPrevClicks: 10, drop: 0.3, max: 6 }): Opp[] {
  const now = new Map(cur.map((r) => [r.page, r]));
  return prev
    .filter((p) => p.clicks >= opts.minPrevClicks)
    .map((p) => ({ p, c: now.get(p.page) ?? { page: p.page, clicks: 0, impressions: 0, position: 0 } }))
    .filter(({ p, c }) => c.clicks <= p.clicks * (1 - opts.drop) && p.clicks - c.clicks >= 5)
    .sort((a, b) => b.p.clicks - b.c.clicks - (a.p.clicks - a.c.clicks))
    .slice(0, opts.max)
    .map(({ p, c }) => ({
      ref: `decay:${pathOf(p.page)}`,
      type: "decay" as const,
      title: `Làm mới trang ${short(p.page)} (lượt nhấp giảm ${Math.round((1 - c.clicks / p.clicks) * 100)}%)`,
      effort: "M" as const,
      owner: "content" as const,
      estGain: p.clicks - c.clicks,
      details: {
        why: "Trang từng mang lại lượt truy cập ổn định nhưng đang tụt dần. Làm mới sớm thì dễ lấy lại vị trí hơn là để đối thủ thay thế hẳn.",
        evidence: [
          { label: "Lượt nhấp 28 ngày trước đó", value: vn(p.clicks, 0) },
          { label: "Lượt nhấp 28 ngày gần nhất", value: vn(c.clicks, 0) },
          { label: "Vị trí trung bình", value: `${vn(p.position)} trước đó, ${c.impressions ? vn(c.position) : "không còn hiển thị"} hiện tại` },
        ],
        steps: [
          "Kiểm tra trang còn được lập chỉ mục và không bị lỗi (Search Console, Kiểm tra URL).",
          "So với các kết quả đang đứng trên: bổ sung thông tin còn thiếu, cập nhật số liệu và quy định mới.",
          "Xem lại title và mô tả có còn khớp với điều người tìm muốn biết.",
          "Thêm link nội bộ từ các bài mới đăng gần đây, rồi yêu cầu lập chỉ mục lại.",
        ],
        verify: "Sau 28 ngày, lượt nhấp của trang trở lại ít nhất bằng mức 28 ngày trước khi giảm.",
        examples: [{ url: p.page }],
        gain_basis: "Bằng số lượt nhấp đã mất so với 28 ngày trước đó. Đây là ước tính, không phải cam kết.",
        baseline: { page: p.page, clicks: c.clicks, impressions: c.impressions, position: Math.round(c.position * 10) / 10, period_end: periodEnd },
      },
    }));
}

/** Hai trang trở lên cùng hiển thị cho một truy vấn và chia nhau lượt hiển thị. */
export function cannibal(rows: PQ[], tokens: string[], opts = { minImpressions: 30, share: 0.2, max: 5 }): Opp[] {
  const byQuery = new Map<string, PQ[]>();
  for (const r of rows) if (r.position <= 30 && !isBrandQuery(r.query, tokens)) (byQuery.get(r.query) ?? byQuery.set(r.query, []).get(r.query)!).push(r);
  const out: { query: string; pages: PQ[]; total: number }[] = [];
  for (const [query, list] of byQuery) {
    const total = list.reduce((a, r) => a + r.impressions, 0);
    if (total < opts.minImpressions) continue;
    const big = list.filter((r) => r.impressions / total >= opts.share).sort((a, b) => b.impressions - a.impressions);
    // Hai bản ngôn ngữ của cùng một trang không phải là tự cạnh tranh
    const distinct = big.filter((r, i) => big.findIndex((x) => stripLocale(x.page) === stripLocale(r.page)) === i);
    if (distinct.length >= 2) out.push({ query, pages: distinct.slice(0, 3), total });
  }
  return out
    .sort((a, b) => b.total - a.total)
    .slice(0, opts.max)
    .map(({ query, pages, total }) => ({
      ref: `cannibal:${query}`,
      type: "cannibal" as const,
      title: `${pages.length} trang đang tranh nhau truy vấn "${query}"`,
      effort: "M" as const,
      owner: "seo" as const,
      estGain: null,
      details: {
        why: "Khi nhiều trang cùng nhắm một truy vấn, Google phải chọn giữa chúng và thường không trang nào lên cao. Gom sức về một trang chính sẽ dễ lên hạng hơn.",
        evidence: [{ label: "Tổng lượt hiển thị 28 ngày", value: vn(total, 0) }, ...pages.map((p) => ({ label: short(p.page), value: `vị trí ${vn(p.position)}, ${vn(p.impressions, 0)} lượt hiển thị` }))],
        steps: [
          "Chọn một trang chính cho truy vấn này (trang có vị trí tốt hơn hoặc đúng mục đích hơn).",
          "Chuyển phần nội dung hay từ trang phụ sang trang chính; trang phụ đổi sang nhắm một chủ đề khác hoặc chuyển hướng 301 về trang chính.",
          "Sửa các link nội bộ có chữ gắn link chứa truy vấn này để cùng trỏ về trang chính.",
        ],
        verify: "Sau 28 ngày, Search Console chỉ còn một trang nhận phần lớn lượt hiển thị cho truy vấn này.",
        examples: pages.map((p) => ({ url: p.page, note: `vị trí ${vn(p.position)}` })),
      },
    }));
}

/** Trang đứng cao nhưng ít người nhấp: tiêu đề và mô tả chưa hấp dẫn. */
export function lowCtr(rows: PQ[], pages: PageRow[], tokens: string[], periodEnd: string, opts = { minImpressions: 80, max: 5 }): Opp[] {
  const agg = new Map<string, { impressions: number; clicks: number; posW: number; qs: PQ[] }>();
  for (const r of rows) {
    if (r.position > 5 || isBrandQuery(r.query, tokens)) continue;
    const a = agg.get(r.page) ?? agg.set(r.page, { impressions: 0, clicks: 0, posW: 0, qs: [] }).get(r.page)!;
    a.impressions += r.impressions;
    a.clicks += r.clicks;
    a.posW += r.position * r.impressions;
    a.qs.push(r);
  }
  return [...agg]
    .map(([page, a]) => {
      const position = a.posW / Math.max(1, a.impressions);
      const ctr = (a.clicks / Math.max(1, a.impressions)) * 100;
      const expected = expectedCtr(position);
      return { page, ...a, position, ctr, expected, gain: (a.impressions * (expected * 0.8 - ctr)) / 100 };
    })
    .filter((x) => x.impressions >= opts.minImpressions && x.ctr < x.expected * 0.5 && x.gain >= 2)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, opts.max)
    .map((x) => ({
      ref: `lowctr:${pathOf(x.page)}`,
      type: "lowctr" as const,
      title: `Viết lại title và mô tả của trang ${short(x.page)} để tăng tỷ lệ nhấp`,
      effort: "S" as const,
      owner: "content" as const,
      estGain: Math.round(x.gain),
      details: {
        why: "Trang đã đứng trong 5 vị trí đầu nhưng tỷ lệ nhấp thấp hơn một nửa mức thường gặp ở vị trí đó. Người tìm thấy trang nhưng tiêu đề và mô tả chưa khiến họ bấm.",
        evidence: [
          { label: "Vị trí trung bình", value: vn(x.position) },
          { label: "Tỷ lệ nhấp hiện tại", value: `${vn(x.ctr, 2)}% trên ${vn(x.impressions, 0)} lượt hiển thị` },
          { label: "Tỷ lệ nhấp thường gặp ở vị trí này", value: `khoảng ${vn(x.expected)}%` },
          ...x.qs.sort((a, b) => b.impressions - a.impressions).slice(0, 3).map((q) => ({ label: `"${q.query}"`, value: `vị trí ${vn(q.position)}, ${vn(q.impressions, 0)} lượt hiển thị, ${q.clicks} lượt nhấp` })),
        ],
        steps: [
          "Tìm truy vấn chính trên Google và xem tiêu đề của mình hiển thị thế nào so với các kết quả xung quanh.",
          "Viết lại title: nêu rõ lợi ích hoặc câu trả lời, đặt từ khóa chính ở đầu, dài 50 đến 60 ký tự.",
          "Viết lại meta description 120 đến 155 ký tự: nói trang có gì và vì sao nên bấm.",
          "Nếu phù hợp, thêm dữ liệu có cấu trúc (FAQ, bài viết) để kết quả hiển thị nổi bật hơn.",
        ],
        verify: "Sau 28 ngày, tỷ lệ nhấp của trang trong Search Console tăng so với mức hiện tại ở cùng vị trí.",
        examples: [{ url: x.page }],
        gain_basis: "Lượt hiển thị 28 ngày nhân với chênh lệch giữa tỷ lệ nhấp hiện tại và 80% tỷ lệ nhấp trung bình ở vị trí đó. Đây là ước tính, không phải cam kết.",
        baseline: basePage(pages, x.page, periodEnd),
      },
    }));
}

export type GapInput = { keyword: string; volume: number; competitor: string; position: number };

/** Từ khóa đối thủ đang vào top 10 mà website mình chưa xếp hạng. */
export function gap(items: GapInput[], ours: Set<string>, max = 12): Opp[] {
  const best = new Map<string, GapInput>();
  for (const it of items) {
    const k = it.keyword.toLowerCase();
    if (it.position > 10 || it.volume < 20 || ours.has(k)) continue;
    const cur = best.get(k);
    if (!cur || it.position < cur.position) best.set(k, it);
  }
  const top = [...best.values()].sort((a, b) => b.volume - a.volume).slice(0, max);
  if (top.length < 3) return [];
  return [
    {
      ref: "gap:top",
      type: "gap",
      title: `Viết nội dung cho ${top.length} từ khóa đối thủ đang có mà website chưa có`,
      effort: "L",
      owner: "content",
      estGain: null,
      details: {
        why: "Đối thủ đang nhận lượt truy cập từ các từ khóa này, còn website chưa xuất hiện. Đây là danh sách chủ đề đã được chứng minh có người tìm.",
        evidence: top.map((t) => ({ label: `"${t.keyword}"`, value: `${vn(t.volume, 0)} lượt tìm mỗi tháng, ${t.competitor} đứng vị trí ${t.position}` })),
        steps: ["Thêm các từ khóa này vào mục Từ khóa và gom thành cụm chủ đề.", "Chọn 3 đến 5 cụm sát với dịch vụ nhất để viết trước.", "Tạo brief trong mục Nội dung, viết và đăng theo lộ trình."],
        verify: "Mỗi cụm đã chọn có một trang đích đã đăng và được Google lập chỉ mục.",
      },
    },
  ];
}

/** Điểm tác động theo số lượt nhấp ước tính so với quy mô lượt nhấp của cả website. */
export function impactOf(o: Opp, siteClicks: number): number {
  if (o.estGain == null) return o.type === "gap" ? 24 : 16;
  return Math.min(40, 12 + Math.round(28 * Math.min(1, o.estGain / Math.max(20, siteClicks * 0.15))));
}

export const PREFIX = { striking: "striking:", decay: "decay:", cannibal: "cannibal:", lowctr: "lowctr:", gap: "gap:" } as const;

/**
 * Cơ hội đang mở mà dữ liệu không còn cho thấy nữa. Chỉ xét những nhóm vừa được kiểm lại (evaluated):
 * nhóm không có dữ liệu thì giữ nguyên. Đề xuất chưa ai duyệt thì gỡ; việc đã duyệt hoặc đang làm thì coi là xong để đo kết quả.
 */
export function resolveStale(open: { ref: string; status: string }[], active: Set<string>, evaluated: string[]): { ref: string; to: "remove" | "done" }[] {
  return open
    .filter((t) => !["done", "rejected"].includes(t.status) && evaluated.some((p) => t.ref.startsWith(p)) && !active.has(t.ref))
    .map((t) => ({ ref: t.ref, to: t.status === "proposed" ? ("remove" as const) : ("done" as const) }));
}

/** Kỳ 28 ngày kết thúc ở periodEnd có nằm trọn sau ngày hoàn thành không. */
export function canMeasure(doneAt: Date, periodEnd: string): boolean {
  const start = new Date(`${periodEnd}T00:00:00Z`).getTime() - 27 * 86400000;
  return start >= new Date(doneAt.toISOString().slice(0, 10) + "T00:00:00Z").getTime();
}

/** Việc vừa đánh dấu xong thì chưa mở lại ngay: Search Console cần vài tuần mới phản ánh thay đổi. */
export function coolingDown(status: string, doneAt: Date | null, now = new Date(), days = 56): boolean {
  return status === "done" && doneAt != null && now.getTime() - doneAt.getTime() < days * 86400000;
}
