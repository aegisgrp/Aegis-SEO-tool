import { readFileSync, readdirSync, existsSync } from "node:fs";
import { sql } from "../src/lib/db";

// schema.sql trước, rồi các file bổ sung trong db/extra theo thứ tự tên
const files = [new URL("../db/schema.sql", import.meta.url)];
const extraDir = new URL("../db/extra/", import.meta.url);
if (existsSync(extraDir)) for (const f of readdirSync(extraDir).filter((f) => f.endsWith(".sql")).sort()) files.push(new URL(f, extraDir));
for (const f of files) {
  await sql.unsafe(readFileSync(f, "utf8"));
  console.log("OK", f.pathname.split("/").slice(-2).join("/"));
}
await sql.end();
