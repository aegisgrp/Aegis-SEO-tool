"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sql } from "@/lib/db";
import { askClaude } from "@/lib/connectors/claude";
import { CHECK_MAP } from "@/lib/checks/registry";

export async function explainCheck(fd: FormData) {
  const projectId = Number(fd.get("projectId"));
  const runId = Number(fd.get("runId"));
  const checkId = String(fd.get("checkId"));
  const c = CHECK_MAP.get(checkId);
  if (!c) return;
  const [p] = await sql`select domain, name from projects where id = ${projectId}`;
  const ex = await sql`select page_url, details from issues where run_id = ${runId} and check_id = ${checkId} limit 8`;
  await askClaude({
    projectId,
    operation: "audit.explain",
    cacheKey: `explain:${projectId}:${runId}:${checkId}`,
    system:
      "Bạn là chuyên gia SEO kỹ thuật. Viết tiếng Việt rõ ràng cho hai đối tượng: chủ doanh nghiệp (vì sao quan trọng) và đội làm website (cách sửa cụ thể theo từng bước). Chỉ dựa vào dữ liệu được cung cấp, không bịa số liệu. Nếu không chắc nền tảng website, nêu cách sửa cho WordPress và cho site tự code.",
    prompt: `Website: ${p.domain}\nVấn đề: ${c.title}\nMô tả chuẩn: ${c.why}\nCách sửa chuẩn: ${c.fix}\nVí dụ trang dính lỗi:\n${ex.map((e) => `- ${e.page_url ?? "(cấp site)"}: ${JSON.stringify(e.details).slice(0, 300)}`).join("\n")}`,
    schema: z.object({ for_owner: z.string(), steps: z.array(z.string()), verify: z.string() }),
    effort: "low",
    maxTokens: 6000,
  });
  revalidatePath(`/p/${projectId}/audit/check/${checkId}`);
}
