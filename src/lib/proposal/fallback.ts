// Phần nhận định dựng sẵn, dùng khi chưa có Claude API.
import { scoreWord } from "./theme";
import type { Narrative, ProposalData } from "./types";

export function fallbackNarrative(d: ProposalData): Narrative {
  const a = d.audit;
  const good = (a?.groups ?? []).filter((g) => g.score != null && g.score >= 80).map((g) => `${g.label}: ${g.score}/100.`);
  const weak = (a?.groups ?? []).filter((g) => g.score != null && g.score < 80).sort((x, y) => x.score! - y.score!).map((g) => `${g.label}: ${g.score}/100.`);
  const top = d.recs.slice(0, 3).map((r) => r.title);
  return {
    overview: [
      a
        ? `Chúng tôi đã rà soát ${a.pages} trang của ${d.client.host} ngày ${a.date}. Điểm sức khỏe website hiện là ${a.score == null ? "chưa chấm" : a.score.toLocaleString("vi-VN")}/100 (${scoreWord(a.score).toLowerCase()}), với ${d.recs.length} hạng mục nên xử lý.`
        : `Tài liệu này tổng hợp hiện trạng và đề xuất cải thiện cho ${d.client.brand}.`,
      top.length ? `Ba việc nên làm trước: ${top.join("; ")}.` : "Chưa ghi nhận vấn đề lớn cần xử lý ngay.",
    ],
    strengths: good.length ? good : ["Chưa đủ dữ liệu để nêu điểm mạnh nổi bật."],
    weaknesses: weak.length ? weak : d.recs.slice(0, 4).map((r) => r.title),
    approach: "Xử lý trước các lỗi chặn Google đọc và hiểu website, sau đó hoàn thiện nội dung và đo lường để có số liệu đánh giá hiệu quả từng tháng.",
    expected: ["Website không còn lỗi nghiêm trọng theo bộ tiêu chí đã quét.", "Có số liệu đo lường đầy đủ để đánh giá hiệu quả hằng tháng."],
  };
}
