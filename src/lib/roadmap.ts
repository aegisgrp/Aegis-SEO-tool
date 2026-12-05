import { sql, num } from "./db";
import { CHECK_MAP } from "./checks/registry";
import { issueImpact, type CheckResult, type GroupScore } from "./checks/engine";
import { upsertRecommendation, closeResolved } from "./recommendations";
import { GROUPS, EFFORT_VALUE, type Effort, type Group } from "./checks/types";

/** Biến kết quả audit thành đầu việc. Lỗi đã hết thì việc tự chuyển sang "done". */
export async function syncAuditTasks(projectId: number, results: CheckResult[]) {
  const triggered = results.filter((r) => r.triggered);
  for (const r of triggered) {
    const c = CHECK_MAP.get(r.id)!;
    if (c.severity === "notice") continue;
    await upsertRecommendation({
      projectId,
      source: "audit",
      ref: c.id,
      title: c.scope === "page" || r.affected > 1 ? `${c.title} (${r.affected} trang)` : c.title,
      description: c.fix,
      pillar: GROUPS[c.group].pillar,
      impact: issueImpact(c, r),
      effort: c.effort,
      affected: r.affected,
    });
  }
  // Chỉ đóng việc của những check thật sự đã chạy lại
  await closeResolved(projectId, "audit", new Set(triggered.map((r) => r.id)), {
    evaluated: new Set(results.filter((r) => r.ran).map((r) => r.id)),
    note: "Đã xác nhận sửa xong qua lần quét lại.",
  });
  await assignPhases(projectId);
}

/**
 * Xếp việc vào 3 chặng 30/60/90 ngày theo thứ tự ưu tiên và công sức (mỗi chặng ~12 điểm công sức).
 * Việc mạng xã hội và thương hiệu có quỹ công sức riêng vì do người khác làm.
 */
export async function assignPhases(projectId: number, capacity = 12) {
  const tasks = await sql`
    select id, priority, effort, source_ref, pillar from tasks
    where project_id = ${projectId} and status in ('proposed','approved','in_progress')
    order by (case when source_ref = any(${blockerIds()}) then 0 else 1 end), priority desc, id`;
  const used: Record<string, number> = {};
  for (const t of tasks) {
    const track = t.pillar === "social" || t.pillar === "brand" ? "social" : "seo";
    used[track] = (used[track] ?? 0) + (EFFORT_VALUE[(t.effort as Effort) ?? "M"] ?? 2);
    const phase = used[track] <= capacity ? "30" : used[track] <= capacity * 2 ? "60" : "90";
    await sql`update tasks set phase = ${phase} where id = ${t.id}`;
  }
}

function blockerIds(): string[] {
  return [...CHECK_MAP.values()].filter((c) => c.blocker).map((c) => c.id);
}

export type Direction = { title: string; detail: string; tone: "bad" | "warn" | "good" };

/** Hướng phát triển chọn theo nhóm điểm thấp nhất (điểm nghẽn). */
export function developmentDirection(groups: Record<Group, GroupScore> | null, top10Pct?: number | null): Direction {
  if (!groups) return { title: "Chưa có dữ liệu", detail: "Chạy audit để có hướng đề xuất.", tone: "warn" };
  const s = (g: Group) => groups[g]?.score;
  const crawl = s("crawl");
  if (crawl != null && crawl < 65)
    return { title: "Sửa nền trước", detail: "Nhóm Thu thập và lập chỉ mục dưới 65. Chưa đầu tư nội dung mới vì Google chưa đọc được site đầy đủ.", tone: "bad" };
  const tech = [s("crawl"), s("onpage"), s("performance"), s("structure")].filter((x): x is number => x != null);
  const techAvg = tech.length ? tech.reduce((a, b) => a + b, 0) / tech.length : null;
  const content = s("content");
  const authority = s("authority");
  const measurement = s("measurement");
  if (techAvg != null && techAvg >= 75 && content != null && content < 65)
    return { title: "Mở rộng nội dung", detail: "Nền kỹ thuật tốt nhưng nội dung yếu. Làm nội dung cho các cụm từ khóa còn trống, ưu tiên cụm gần quyết định mua.", tone: "warn" };
  if (content != null && content >= 75 && authority != null && authority < 65)
    return { title: "Chuyển trọng tâm sang offpage", detail: "Nội dung tốt, uy tín thấp. Tập trung nguồn nhắc đến, liên kết từ đối tác, hồ sơ chuyên gia.", tone: "warn" };
  if ((top10Pct ?? 0) >= 40 && measurement != null && measurement < 65)
    return { title: "Tối ưu chuyển đổi", detail: "Thứ hạng tốt nhưng đo lường và chuyển đổi yếu. Thêm form, CTA, sự kiện đo lường trên trang dịch vụ.", tone: "warn" };
  const all = Object.values(groups).map((g) => g.score).filter((x): x is number => x != null);
  if (all.length && all.every((x) => x >= 85))
    return { title: "Mở rộng thị trường hoặc cụm chủ đề mới", detail: "Cả 7 nhóm từ 85 trở lên. Dùng Trend Radar để tìm nhu cầu mới.", tone: "good" };
  const weakest = (Object.entries(groups) as [Group, GroupScore][]).filter(([, g]) => g.score != null).sort((a, b) => a[1].score! - b[1].score!)[0];
  return weakest
    ? { title: `Ưu tiên nhóm ${GROUPS[weakest[0]].label}`, detail: `Đây là nhóm điểm thấp nhất (${weakest[1].score}). Xử lý các đầu việc của nhóm này trong chặng 30 ngày.`, tone: weakest[1].score! < 65 ? "bad" : "warn" }
    : { title: "Chưa có dữ liệu", detail: "", tone: "warn" };
}

export async function taskStats(projectId: number) {
  const rows = await sql`select status, count(*)::int as n from tasks where project_id = ${projectId} group by status`;
  const m: Record<string, number> = {};
  for (const r of rows) m[r.status] = num(r.n);
  return m;
}
