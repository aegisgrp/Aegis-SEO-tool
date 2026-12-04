// Chạy nhanh một câu SQL: npx tsx scripts/sql.ts "select * from jobs"
import { sql } from "../src/lib/db";
const rows = await sql.unsafe(process.argv[2]);
console.log(JSON.stringify(rows, (_, v) => (typeof v === "bigint" ? Number(v) : v), 1));
await sql.end();
