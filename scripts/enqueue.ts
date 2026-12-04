// Xếp một job: npx tsx scripts/enqueue.ts <type> <projectId> '<payload json>'
import { enqueue, type JobType } from "../src/lib/jobs";
import { sql } from "../src/lib/db";
const id = await enqueue(process.argv[2] as JobType, Number(process.argv[3]), JSON.parse(process.argv[4] ?? "{}"));
console.log("job", id);
await sql.end();
