import Link from "next/link";
import { sql, num } from "@/lib/db";
import { PageHead, Card, Bar, fmtUsd, fmtNum } from "@/components/ui";

export default async function Usage() {
  const byProject = await sql`
    select p.id, p.name, p.monthly_budget_usd,
      coalesce(sum(u.cost_usd) filter (where u.created_at >= date_trunc('month', now())), 0) as month,
      coalesce(sum(u.cost_usd) filter (where u.created_at >= date_trunc('month', now()) - interval '1 month' and u.created_at < date_trunc('month', now())), 0) as last_month
    from projects p left join api_usage u on u.project_id = p.id
    group by p.id order by p.name`;
  const byProvider = await sql`
    select provider, operation, count(*)::int as calls, sum(units)::int as units, sum(cost_usd) as cost
    from api_usage where created_at >= date_trunc('month', now())
    group by 1, 2 order by cost desc nulls last, calls desc`;
  const total = byProvider.reduce((s, r) => s + num(r.cost), 0);
  return (
    <>
      <PageHead title="Chi phí API" sub={`Tháng này: ${fmtUsd(total)}. Mỗi lần gọi DataForSEO, AI, Google đều được ghi lại. Lượt AI chạy bằng gói đăng ký ghi 0 USD.`} />
      <div className="grid grid-2">
        <Card title="Theo project (so với hạn mức tháng)">
          <table>
            <thead><tr><th>Project</th><th className="num">Tháng này</th><th style={{ width: "30%" }}></th><th className="num">Hạn mức</th><th className="num">Tháng trước</th></tr></thead>
            <tbody>
              {byProject.map((p) => {
                const pct = num(p.monthly_budget_usd) ? (num(p.month) / num(p.monthly_budget_usd)) * 100 : 0;
                return (
                  <tr key={p.id}>
                    <td><Link href={`/p/${p.id}/settings`}>{p.name}</Link></td>
                    <td className="num">{fmtUsd(p.month)}</td>
                    <td><Bar value={pct} tone={pct >= 100 ? "bad" : pct >= 80 ? "warn" : "good"} /></td>
                    <td className="num">{fmtUsd(p.monthly_budget_usd)}</td>
                    <td className="num">{fmtUsd(p.last_month)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="small faint mt">Vượt 100% hạn mức: dừng các job không bắt buộc. Đo thứ hạng được chạy tới 120%.</p>
        </Card>
        <Card title="Theo loại lệnh gọi (tháng này)">
          <table>
            <thead><tr><th>Nguồn</th><th>Lệnh</th><th className="num">Số lần</th><th className="num">Đơn vị</th><th className="num">Chi phí</th></tr></thead>
            <tbody>
              {byProvider.map((r) => (
                <tr key={r.provider + r.operation}><td>{r.provider}</td><td className="small">{r.operation}</td><td className="num">{fmtNum(r.calls)}</td><td className="num">{fmtNum(r.units)}</td><td className="num">{fmtUsd(r.cost)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
