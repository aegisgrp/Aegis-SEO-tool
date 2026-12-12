// Cổng kiểm tra một trang cho website aegisgrp.co. Hợp đồng: public-check-v1 (xem src/lib/public-check/run.ts).
// Không cần phiên đăng nhập (src/proxy.ts cho qua), tự kiểm khóa PUBLIC_CHECK_TOKEN.
import { handlePublicCheck } from "@/lib/public-check/handler";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  return handlePublicCheck(req);
}
