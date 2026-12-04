import { sql, num } from "./db";

export class BudgetExceededError extends Error {
  constructor(public projectId: number, public spent: number, public budget: number) {
    super(`Project ${projectId} đã dùng ${spent.toFixed(2)} / ${budget} USD tháng này. Tăng hạn mức trong Cài đặt project để chạy tiếp.`);
  }
}

export async function monthSpend(projectId: number): Promise<number> {
  const [r] = await sql`
    select coalesce(sum(cost_usd),0) as s from api_usage
    where project_id = ${projectId} and created_at >= date_trunc('month', now())`;
  return num(r.s);
}

/** Ném lỗi nếu project đã vượt hạn mức tháng. Gọi trước các lời gọi API trả phí. */
export async function assertBudget(projectId: number | null | undefined, essential = false) {
  if (!projectId) return;
  const [p] = await sql`select monthly_budget_usd from projects where id = ${projectId}`;
  if (!p) return;
  const budget = num(p.monthly_budget_usd);
  const spent = await monthSpend(projectId);
  // Việc bắt buộc (đo thứ hạng) được chạy tới 120% hạn mức.
  const limit = essential ? budget * 1.2 : budget;
  if (spent >= limit) throw new BudgetExceededError(projectId, spent, budget);
}

export async function recordUsage(
  projectId: number | null | undefined,
  provider: string,
  operation: string,
  costUsd: number,
  units = 1,
) {
  await sql`
    insert into api_usage (project_id, provider, operation, units, cost_usd)
    values (${projectId ?? null}, ${provider}, ${operation}, ${units}, ${costUsd})`;
}
