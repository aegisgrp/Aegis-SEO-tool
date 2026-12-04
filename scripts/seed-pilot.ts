// Tạo project pilot và xếp một lần audit (dùng khi cài lần đầu).
import { sql } from "../src/lib/db";
import { enqueue } from "../src/lib/jobs";

const [exists] = await sql`select id from projects where domain = 'https://integritasvulegal.com'`;
let id = exists?.id;
if (!id) {
  const [p] = await sql`insert into projects (name, domain, country, location_code, language_code, device, max_pages)
    values ('Integritas Vu Legal (pilot)', 'https://integritasvulegal.com', 'VN', 2704, 'vi', 'mobile', 150) returning id`;
  id = p.id;
  for (const [mi, t5, t10] of [[4, 5, 20], [6, 15, 40], [8, 30, 60]]) {
    await sql`insert into kpi_targets (project_id, month_index, top5_pct, top10_pct) values (${id}, ${mi}, ${t5}, ${t10})`;
  }
}
const [r] = await sql`insert into crawl_runs (project_id, status) values (${id}, 'queued') returning id`;
await enqueue("audit.run", id, { runId: r.id, maxPages: Number(process.argv[2] ?? 60) });
console.log("project", id, "run", r.id);
await sql.end();
