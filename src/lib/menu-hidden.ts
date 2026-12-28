import { sql } from "./db";

/** Trang của tính năng chưa bật (chưa có bảng dữ liệu) thì ẩn khỏi menu. */
export async function hiddenPages(): Promise<string[]> {
  const [t] = await sql`select to_regclass('brand_scans') as brand, to_regclass('proposals') as proposal`;
  return [!t.brand && "/brand", !t.proposal && "/proposal"].filter(Boolean) as string[];
}
