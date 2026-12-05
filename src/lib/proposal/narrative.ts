// AI viết phần nhận định. Chỉ dựa trên dữ liệu đã chụp; không có Claude thì dùng câu dựng sẵn (fallback.ts).
import { z } from "zod";
import { askClaude } from "../connectors/claude";
import { PILLAR_LABEL } from "../checks/guide";
import type { Narrative, ProposalData } from "./types";

export async function writeNarrative(projectId: number, d: ProposalData, note: string): Promise<Narrative | null> {
  const input = {
    thuong_hieu: d.client.brand,
    website: d.client.host,
    nganh: d.client.industry,
    loai_khach: d.stage === "prospect" ? "khách tiềm năng, chỉ có dữ liệu công khai" : "khách đang hợp tác",
    diem_website: d.audit?.score ?? null,
    so_trang_da_quet: d.audit?.pages ?? null,
    diem_tung_nhom: d.audit?.groups.map((g) => ({ nhom: g.label, diem: g.score, thieu_mot_phan_du_lieu: g.partial })),
    de_xuat: d.recs.slice(0, 25).map((r) => ({ viec: r.title, mang: PILLAR_LABEL[r.pillar] ?? r.pillar, tac_dong: r.impact, chang: r.phase, vi_sao: r.why.slice(0, 200) })),
    thuong_hieu_mxh: d.brand
      ? {
          diem: d.brand.score,
          do_phu_du_lieu: d.brand.coverage,
          diem_thanh_phan: d.brand.subs.map((s) => ({ muc: s.label, diem: s.score })),
          kenh: d.brand.platforms.map((p) => ({ kenh: p.label, nguoi_theo_doi: p.followers, bai_moi_thang: p.postsPerMonth, ty_le_tuong_tac: p.engagementRate, moc_tham_chieu: p.benchmark, bai_gan_nhat: p.lastPost })),
          kenh_chua_co: d.brand.missing,
          danh_gia: d.brand.reviews,
        }
      : null,
  };
  const res = await askClaude({
    projectId,
    operation: "proposal.narrative",
    system:
      "Bạn là chuyên gia tư vấn SEO và marketing của một agency tại Việt Nam, viết phần nhận định cho proposal gửi chủ doanh nghiệp (không rành kỹ thuật). Văn phong trang trọng, rõ ràng, câu ngắn, tiếng Việt có dấu. Chỉ dùng số liệu được cung cấp, không bịa số, không so sánh với đối thủ khi không có dữ liệu, không hứa thứ hạng hay doanh thu. Giải thích thuật ngữ bằng lời thường khi buộc phải dùng. Không dùng dấu gạch ngang dài, không dùng biểu tượng cảm xúc, không dùng markdown. Nhóm điểm có thieu_mot_phan_du_lieu là true thì chưa được kiểm tra đầy đủ: không nêu nhóm đó là điểm mạnh, nếu nhắc tới phải nói rõ còn thiếu dữ liệu. Nếu không có dữ liệu mạng xã hội thì không nhắc tới mạng xã hội.",
    prompt: `${note ? `Ghi chú của người phụ trách: ${note}\n\n` : ""}Dữ liệu:\n${JSON.stringify(input)}`,
    schema: z.object({
      overview: z.array(z.string()).describe("2 đoạn, mỗi đoạn 2 đến 4 câu: hiện trạng tổng thể và điều quan trọng nhất cần làm"),
      strengths: z.array(z.string()).describe("3 đến 5 điểm mạnh, mỗi điểm một câu có số liệu"),
      weaknesses: z.array(z.string()).describe("3 đến 5 điểm cần cải thiện, mỗi điểm một câu có số liệu"),
      approach: z.string().describe("1 đoạn 3 đến 4 câu: hướng tiếp cận đề xuất theo thứ tự ưu tiên"),
      expected: z.array(z.string()).describe("3 đến 4 kết quả kỳ vọng đo được, không hứa thứ hạng hay doanh thu"),
      social: z.string().describe("1 đoạn nhận định về mạng xã hội và thương hiệu; chuỗi rỗng nếu không có dữ liệu"),
    }),
    effort: "medium",
    maxTokens: 8000,
  });
  if (!res) return null;
  return { ...res, overview: res.overview.slice(0, 3), social: res.social || undefined };
}
