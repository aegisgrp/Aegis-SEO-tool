// Dựng nội dung proposal thành dãy khối từ dữ liệu đã chụp và phần chỉnh sửa của người dùng.
import { OWNER_LABEL } from "../checks/guide";
import { PILLAR_LABEL } from "../checks/guide";
import { fallbackNarrative } from "./fallback";
import { scoreWord } from "./theme";
import { SECTIONS, type Block, type PriceRow, type ProposalData, type ProposalEdits, type RecLite } from "./types";

const EFFORT: Record<string, string> = { S: "Nhỏ", M: "Vừa", L: "Lớn" };
const impact = (n: number) => (n >= 30 ? "Cao" : n >= 12 ? "Vừa" : "Thấp");
const SOURCES: Record<string, string> = { psi: "Google PageSpeed Insights (tốc độ tải trang)", gsc: "Google Search Console (tình trạng lập chỉ mục, lượt nhấp)", ga4: "Google Analytics 4 (truy cập và chuyển đổi)", backlinks: "Dữ liệu backlink", keywords: "Bộ từ khóa đã nghiên cứu" };
const WEB_PILLARS = ["technical", "content", "authority", "measurement"];
const MAX_DETAILED = 14;

const firstSentence = (s: string) => {
  const m = s.match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : s).trim();
};
const sc = (n: number | null) => (n == null ? "chưa chấm" : n.toLocaleString("vi-VN", { maximumFractionDigits: 1 }));
const num = (n: number | null, suffix = "") => (n == null ? "–" : `${n.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}${suffix}`);
const showUrl = (u: string) => {
  try {
    const x = new URL(u);
    return decodeURI(x.host.replace(/^www\./, "") + x.pathname).replace(/\/$/, "") || x.host;
  } catch {
    return u;
  }
};

export function defaultPricing(d: ProposalData): PriceRow[] {
  const count = (ps: string[]) => d.recs.filter((r) => ps.includes(r.pillar)).length;
  const rows: PriceRow[] = [];
  const tech = count(["technical"]);
  const content = count(["content", "authority"]);
  if (tech) rows.push({ item: "Tối ưu kỹ thuật website", desc: `Xử lý ${tech} hạng mục kỹ thuật theo lộ trình`, time: "", cost: "" });
  if (content) rows.push({ item: "Nội dung và uy tín", desc: `Thực hiện ${content} hạng mục nội dung và uy tín theo lộ trình`, time: "", cost: "" });
  if (d.brand) rows.push({ item: "Mạng xã hội và thương hiệu", desc: "Hoàn thiện hồ sơ, kế hoạch nội dung và theo dõi các kênh", time: "", cost: "" });
  rows.push({ item: "Đo lường và báo cáo", desc: "Thiết lập đo lường, quét lại định kỳ, báo cáo hằng tháng", time: "", cost: "" });
  return rows;
}

function recDetail(r: RecLite): Block[] {
  const out: Block[] = [{ t: "h3", text: r.title }];
  if (r.why) out.push({ t: "p", label: "Vì sao nên làm:", text: r.why });
  if (r.evidence.length) out.push({ t: "p", label: "Bằng chứng:", text: r.evidence.map((e) => `${e.label}: ${e.value}`).join("; ") + "." });
  const ex = r.examples.filter((e) => e.url || e.note).map((e) => [e.url ? showUrl(e.url) : "", e.note ?? ""].filter(Boolean).join(": "));
  if (ex.length) out.push({ t: "p", label: "Ví dụ:", text: "" }, { t: "list", items: ex });
  if (r.steps.length > 1) out.push({ t: "p", label: "Các bước thực hiện:", text: "" }, { t: "list", ordered: true, items: r.steps });
  else if (r.steps.length) out.push({ t: "p", label: "Cách làm:", text: r.steps[0] });
  if (r.verify) out.push({ t: "p", label: "Cách nghiệm thu:", text: r.verify });
  const facts = [`Người làm: ${OWNER_LABEL[r.owner]}`, `Công sức: ${EFFORT[r.effort] ?? r.effort}`, `Tác động: ${impact(r.impact)}`];
  if (r.estGain) facts.push(`Ước tính: thêm khoảng ${Math.round(r.estGain).toLocaleString("vi-VN")} lượt nhấp mỗi tháng`);
  out.push({ t: "p", muted: true, text: facts.join(" · ") });
  return out;
}

const recTable = (recs: RecLite[]): Block => ({
  t: "table",
  head: ["#", "Việc", "Mảng", "Người làm", "Công sức"],
  widths: [6, 43, 15, 21, 15],
  rows: recs.map((r, i) => [String(i + 1), r.title, PILLAR_LABEL[r.pillar] ?? r.pillar, OWNER_LABEL[r.owner], EFFORT[r.effort] ?? r.effort]),
});

type Builder = (d: ProposalData, e: ProposalEdits) => Block[] | null;

const BUILD: Record<string, Builder> = {
  summary(d, e) {
    const n = d.narrative ?? fallbackNarrative(d);
    const overview = e.summary?.trim() ? e.summary.split(/\n\s*\n/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean) : n.overview;
    return [
      ...overview.map((text): Block => ({ t: "p", text })),
      { t: "h2", text: "Điểm mạnh" },
      { t: "list", items: n.strengths },
      { t: "h2", text: "Điểm cần cải thiện" },
      { t: "list", items: n.weaknesses },
      { t: "h2", text: "Hướng tiếp cận đề xuất" },
      { t: "p", text: n.approach },
      { t: "h2", text: "Kết quả kỳ vọng" },
      { t: "list", items: n.expected },
    ];
  },

  scorecard(d) {
    if (!d.audit && !d.brand) return null;
    const out: Block[] = [{ t: "p", text: "Điểm được chấm trên thang 100. Từ 80 trở lên là tốt, từ 60 đến dưới 80 là cần cải thiện, dưới 60 là yếu." }];
    if (d.audit) {
      out.push(
        { t: "callout", tone: d.audit.score == null ? undefined : d.audit.score >= 80 ? "good" : d.audit.score >= 60 ? "warn" : "bad", title: `Sức khỏe website: ${sc(d.audit.score)}/100 (${scoreWord(d.audit.score)})`, text: `Dựa trên ${d.audit.pages} trang đã quét ngày ${d.audit.date}, ${d.audit.checksRun} trên ${d.audit.checksTotal} tiêu chí có đủ dữ liệu để chấm.` },
        { t: "h2", text: "Website" },
        { t: "scores", rows: d.audit.groups.map((g) => ({ label: g.label, score: g.score, note: g.score == null ? "Chưa chấm" : g.partial ? `${scoreWord(g.score)} (thiếu một phần dữ liệu)` : scoreWord(g.score) })) },
      );
    }
    if (d.brand) {
      out.push(
        { t: "callout", tone: d.brand.score == null ? undefined : d.brand.score >= 80 ? "good" : d.brand.score >= 60 ? "warn" : "bad", title: `Sức mạnh thương hiệu: ${sc(d.brand.score)}/100 (${scoreWord(d.brand.score)})`, text: `Chấm ngày ${d.brand.date}. Độ phủ dữ liệu ${Math.round(d.brand.coverage)}%: phần chưa có dữ liệu không tính vào điểm.` },
        { t: "h2", text: "Thương hiệu và mạng xã hội" },
        { t: "scores", rows: d.brand.subs.map((s) => ({ label: s.label, score: s.score, note: s.note || scoreWord(s.score) })) },
      );
    }
    out.push({ t: "p", muted: true, text: "Mục ghi \"Chưa chấm\" là mục chưa có đủ dữ liệu, không phải điểm 0." });
    return out;
  },

  priorities(d) {
    const top = [...d.recs].sort((a, b) => b.impact / (b.effort === "L" ? 4 : b.effort === "M" ? 2 : 1) - a.impact / (a.effort === "L" ? 4 : a.effort === "M" ? 2 : 1)).slice(0, 5);
    if (!top.length) return null;
    return [
      { t: "p", text: "Năm việc dưới đây có tác động lớn nhất so với công sức bỏ ra, nên được làm trước." },
      { t: "table", head: ["#", "Việc", "Vì sao", "Tác động", "Người làm"], widths: [5, 31, 36, 11, 17], rows: top.map((r, i) => [String(i + 1), r.title, firstSentence(r.why), impact(r.impact), OWNER_LABEL[r.owner]]) },
    ];
  },

  website(d) {
    const recs = d.recs.filter((r) => WEB_PILLARS.includes(r.pillar));
    if (!d.audit) return null;
    const out: Block[] = [
      { t: "p", text: `Đợt rà soát ngày ${d.audit.date} quét ${d.audit.pages} trang của ${d.client.host} và ghi nhận ${recs.length} hạng mục nên xử lý. Mỗi hạng mục dưới đây nêu lý do, bằng chứng, các bước làm và cách nghiệm thu.` },
    ];
    if (!recs.length) return [...out, { t: "callout", tone: "good", title: "Không có hạng mục cần xử lý", text: "Website đạt các tiêu chí đã kiểm tra." }];
    const detailed = new Set(recs.slice(0, MAX_DETAILED).map((r) => r.id));
    for (const pillar of WEB_PILLARS) {
      const list = recs.filter((r) => r.pillar === pillar && detailed.has(r.id));
      if (!list.length) continue;
      out.push({ t: "h2", text: PILLAR_LABEL[pillar] });
      for (const r of list) out.push(...recDetail(r));
    }
    const rest = recs.filter((r) => !detailed.has(r.id));
    if (rest.length) out.push({ t: "h2", text: "Các hạng mục khác" }, { t: "p", text: "Các hạng mục có mức ưu tiên thấp hơn, thực hiện sau khi xong các việc ở trên." }, recTable(rest));
    return out;
  },

  social(d) {
    const b = d.brand;
    if (!b || (!b.platforms.length && !b.missing.length)) return null;
    const out: Block[] = [];
    if (d.narrative?.social) out.push({ t: "p", text: d.narrative.social });
    // Google Maps thuộc mục "Thương hiệu trên Google", không đưa vào bảng mạng xã hội
    const chans = b.platforms.filter((p) => p.platform !== "gmaps");
    if (chans.length) {
      out.push({
        t: "table",
        head: ["Kênh", "Người theo dõi", "Bài mỗi tháng", "Tỷ lệ tương tác", "Mốc so sánh", "Điểm"],
        widths: [20, 17, 15, 17, 17, 14],
        rows: chans.map((p) => [p.label, num(p.followers), num(p.postsPerMonth), num(p.engagementRate, "%"), p.benchmark == null ? "–" : `${num(p.benchmark, "%")}${p.benchmarkFrom === "peers" ? " (nhóm đối thủ)" : p.benchmarkFrom === "global" ? " (toàn cầu)" : ""}`, p.score == null ? "Chưa chấm" : `${sc(p.score)}/100`]),
      });
      out.push({ t: "p", muted: true, text: `Tỷ lệ tương tác tính bằng tổng tương tác trung bình mỗi bài chia cho số người theo dõi. ${b.compare?.text ?? "Mốc so sánh là số trung bình toàn cầu năm 2026, dùng để định hướng."}` });
      const peerRows = (b.compare?.rows ?? []).filter((r) => r.platform !== "gmaps");
      if (peerRows.length) {
        out.push({ t: "h2", text: "So với nhóm đối thủ" });
        out.push({ t: "p", text: `Số liệu công khai của các kênh đối thủ${b.compare?.industry ? ` ngành ${b.compare.industry}` : ""}${b.compare?.region ? ` tại ${b.compare.region}` : ""}, đặt cạnh kênh của ${d.client.brand}.` });
        const mine = chans.map((p) => [`${d.client.brand}`, p.label, num(p.followers), num(p.postsPerMonth), num(p.engagementRate, "%")]);
        out.push({
          t: "table",
          head: ["Thương hiệu", "Kênh", "Người theo dõi", "Bài mỗi tháng", "Tỷ lệ tương tác"],
          widths: [30, 16, 19, 16, 19],
          rows: [...mine, ...peerRows.map((r) => [r.owner, r.label, num(r.followers), num(r.postsPerMonth), num(r.engagementRate, "%")])],
        });
      }
      for (const p of chans) {
        if (!p.notes.length) continue;
        out.push({ t: "h3", text: p.label }, { t: "list", items: p.notes });
      }
    }
    if (b.review) {
      out.push({ t: "h2", text: "Nhận xét nội dung đăng tải" });
      if (b.review.tone) out.push({ t: "p", label: "Giọng văn:", text: b.review.tone });
      if (b.review.themes.length) out.push({ t: "p", label: "Chủ đề chính:", text: b.review.themes.join("; ") + "." });
      if (b.review.strengths.length) out.push({ t: "p", label: "Làm tốt:", text: "" }, { t: "list", items: b.review.strengths });
      if (b.review.weaknesses.length) out.push({ t: "p", label: "Nên cải thiện:", text: "" }, { t: "list", items: b.review.weaknesses });
    }
    if (b.missing.length) out.push({ t: "callout", title: "Kênh chưa tìm thấy", text: `Chưa tìm thấy kênh chính thức trên: ${b.missing.join(", ")}. Nếu đã có, vui lòng gửi đường dẫn để bổ sung vào bản đánh giá.` });
    const recs = d.recs.filter((r) => r.pillar === "social");
    if (recs.length) {
      out.push({ t: "h2", text: "Đề xuất cho mạng xã hội" });
      for (const r of recs.slice(0, 10)) out.push(...recDetail(r));
    }
    return out;
  },

  brand(d) {
    const b = d.brand;
    if (!b) return null;
    const recs = d.recs.filter((r) => r.pillar === "brand");
    if (!b.brandSearch.length && !b.reviews && !recs.length) return null;
    const out: Block[] = [{ t: "p", text: `Phần này xem khách hàng thấy gì khi tìm tên "${d.client.brand}" trên Google và Google Maps.` }];
    if (b.brandSearch.length) out.push({ t: "table", head: ["Hạng mục", "Hiện trạng"], widths: [38, 62], rows: b.brandSearch.map((x) => [x.label, x.value]) });
    if (b.reviews) out.push({ t: "p", label: "Đánh giá trên Google Maps:", text: b.reviews.rating == null ? "Chưa có số liệu." : `${b.reviews.rating.toLocaleString("vi-VN")} sao từ ${b.reviews.count == null ? "chưa rõ số" : num(b.reviews.count)} đánh giá (${b.reviews.source}).` });
    if (recs.length) {
      out.push({ t: "h2", text: "Đề xuất cho thương hiệu" });
      for (const r of recs.slice(0, 8)) out.push(...recDetail(r));
    }
    return out;
  },

  roadmap(d) {
    if (!d.recs.length) return null;
    const out: Block[] = [{ t: "p", text: "Các việc được xếp theo mức tác động và công sức. Việc mở khóa cho việc khác (ví dụ lỗi chặn Google đọc website) luôn đứng trước." }];
    for (const [ph, title] of [["30", "Chặng 1: 30 ngày đầu"], ["60", "Chặng 2: ngày 31 đến 60"], ["90", "Chặng 3: ngày 61 đến 90"]] as const) {
      const list = d.recs.filter((r) => r.phase === ph);
      if (!list.length) continue;
      out.push({ t: "h2", text: title }, recTable(list));
    }
    return out;
  },

  kpi(d) {
    if (!d.kpis.length) return null;
    return [
      { t: "p", text: "Các chỉ số dưới đây dùng để đánh giá kết quả hằng tháng. Số hiện tại là mốc gốc để so sánh." },
      { t: "table", head: ["Chỉ số", "Hiện tại", "Mục tiêu", "Cách đo"], widths: [27, 21, 27, 25], rows: d.kpis.map((k) => [k.label, k.current, k.target, k.how]) },
    ];
  },

  pricing(d, e) {
    const rows = e.pricing?.length ? e.pricing : defaultPricing(d);
    const out: Block[] = [{ t: "table", head: ["Hạng mục", "Nội dung", "Thời gian", "Chi phí"], widths: [26, 40, 16, 18], rows: rows.map((r) => [r.item, r.desc, r.time, r.cost]) }];
    if (e.closing?.trim()) out.push(...e.closing.split(/\n\s*\n/).map((s): Block => ({ t: "p", text: s.replace(/\s+/g, " ").trim() })));
    return out;
  },

  requests(d) {
    if (!d.requests.length) return null;
    return [
      { t: "p", text: d.stage === "prospect" ? "Bản đánh giá này chỉ dùng dữ liệu công khai. Để đánh giá sâu và triển khai, chúng tôi cần các nội dung sau." : "Để triển khai đúng tiến độ, chúng tôi cần phía khách hàng hỗ trợ các nội dung sau. Hướng dẫn chi tiết từng bước sẽ được gửi kèm." },
      { t: "table", head: ["Nội dung cần", "Để làm gì"], widths: [36, 64], rows: d.requests.map((r) => [r.title, r.why]) },
    ];
  },

  appendix(d) {
    const items: string[] = [];
    if (d.audit) {
      items.push(`Website: quét ${d.audit.pages} trang ngày ${d.audit.date} bằng công cụ nội bộ, chấm theo ${d.audit.checksTotal} tiêu chí kỹ thuật, nội dung, uy tín và đo lường; ${d.audit.checksRun} tiêu chí có đủ dữ liệu để chấm.`);
      const src = d.audit.available.map((a) => SOURCES[a]).filter(Boolean);
      items.push(src.length ? `Nguồn dữ liệu bổ sung: ${src.join("; ")}.` : "Chưa có nguồn dữ liệu bổ sung (Search Console, Analytics): các tiêu chí liên quan được ghi là chưa chấm.");
    }
    if (d.brand) {
      items.push("Mạng xã hội: chỉ dùng số liệu công khai của các kênh chính thức tại thời điểm quét; số do khách hàng cung cấp được ghi rõ nguồn.");
      if (d.brand.compare && d.brand.compare.mode !== "global") {
        items.push(`Mốc so sánh mạng xã hội: mức trung vị của ${d.brand.compare.peerCount} đối thủ do bên tư vấn chọn${d.brand.compare.industry ? `, cùng ngành ${d.brand.compare.industry}` : ""}${d.brand.compare.region ? `, cùng khu vực ${d.brand.compare.region}` : ""}, lấy từ số liệu công khai của họ. Nhóm nhỏ nên con số chỉ phản ánh các đối thủ này, không đại diện cho cả ngành.`);
        if (d.brand.compare.mode === "mixed") items.push("Nền tảng chưa đủ đối thủ có số liệu thì dùng mốc trung bình toàn cầu năm 2026 do các đơn vị nghiên cứu công bố.");
      } else items.push("Mốc so sánh mạng xã hội là số trung bình toàn cầu năm 2026 do các đơn vị nghiên cứu công bố, không riêng cho Việt Nam hay một ngành cụ thể.");
    }
    items.push("Các con số ước tính (nếu có) là dự báo dựa trên dữ liệu hiện tại, không phải cam kết kết quả.");
    items.push("Phần nhận định được soạn với hỗ trợ của công cụ AI và đã được người phụ trách rà soát.");
    if (d.stage === "prospect") items.push("Đây là bản đánh giá sơ bộ từ dữ liệu công khai. Kết quả có thể thay đổi khi có quyền xem số liệu nội bộ.");
    return [{ t: "list", items }];
  },
};

export type Built = { title: string; header: string; blocks: Block[]; sections: { id: string; title: string; n: number | null }[] };

export function proposalTitle(d: ProposalData, e: ProposalEdits) {
  return e.title?.trim() || (d.brand ? "Đề xuất phát triển thương hiệu và SEO" : "Đề xuất tối ưu website và SEO");
}

/** Dựng toàn bộ proposal. Mục không có dữ liệu hoặc bị ẩn thì bỏ, số thứ tự tự dồn lại. */
export function buildBlocks(d: ProposalData, e: ProposalEdits = {}): Built {
  const hidden = new Set(e.hidden ?? []);
  const title = proposalTitle(d, e);
  const body: Block[] = [];
  const toc: string[] = [];
  const sections: Built["sections"] = [];
  let n = 0;
  for (const s of SECTIONS) {
    const built = hidden.has(s.id) ? null : BUILD[s.id](d, e);
    sections.push({ id: s.id, title: s.title, n: built ? n + 1 : null });
    if (!built) continue;
    n++;
    const heading = `${n}. ${s.title}`;
    toc.push(heading);
    body.push({ t: "h1", text: heading, newPage: n === 1 || Boolean(s.newPage) }, ...built);
  }
  const a = d.agency;
  const cover: Block = {
    t: "cover",
    kicker: "PROPOSAL",
    title,
    client: `Dành cho: ${d.client.brand}`,
    domain: d.client.host,
    meta: [`Ngày lập: ${d.generatedAt}`, ...(a.prepared_by ? [`Người lập: ${a.prepared_by}`] : [])],
    contact: [a.legal_name || a.name, a.address, [a.phone, a.email].filter(Boolean).join(" · "), a.website].filter(Boolean),
  };
  return { title, header: `${a.name} · ${title} · ${d.client.brand}`, blocks: [cover, { t: "toc", title: "Mục lục", items: toc }, ...body], sections };
}
