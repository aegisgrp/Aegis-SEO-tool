// Tỷ lệ nhấp trung bình theo vị trí trên Google (%), theo nghiên cứu công khai của Backlinko trên kết quả tự nhiên.
// Chỉ dùng để ước tính, tỷ lệ thật thay đổi theo ngành và loại truy vấn.
const CTR = [27.6, 15.8, 11.0, 8.4, 6.3, 4.9, 3.9, 3.3, 2.7, 2.4];

export function expectedCtr(position: number): number {
  if (!(position >= 1)) return CTR[0];
  if (position <= 10) {
    const lo = Math.floor(position);
    const hi = Math.min(10, lo + 1);
    return CTR[lo - 1] + (CTR[hi - 1] - CTR[lo - 1]) * (position - lo);
  }
  if (position <= 20) return 2.4 - (1.8 * (position - 10)) / 10;
  return 0.3;
}

/** Lượt nhấp tăng thêm ước tính khi đưa một truy vấn từ vị trí hiện tại lên vị trí mục tiêu. */
export function clickGain(impressions: number, from: number, to: number): number {
  return Math.max(0, (impressions * (expectedCtr(to) - expectedCtr(from))) / 100);
}

export const CTR_BASIS = "Lượt hiển thị 28 ngày nhân với chênh lệch tỷ lệ nhấp trung bình giữa vị trí hiện tại và vị trí mục tiêu (đường cong tỷ lệ nhấp theo vị trí của Backlinko). Đây là ước tính, không phải cam kết.";
