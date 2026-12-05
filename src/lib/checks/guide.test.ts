import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECKS } from "./registry";
import { CHECK_GUIDE } from "./guide";

test("mọi check đều có người làm và cách nghiệm thu", () => {
  const missing = CHECKS.filter((c) => !CHECK_GUIDE[c.id]).map((c) => c.id);
  assert.deepEqual(missing, []);
  const extra = Object.keys(CHECK_GUIDE).filter((id) => !CHECKS.some((c) => c.id === id));
  assert.deepEqual(extra, []);
  for (const [id, g] of Object.entries(CHECK_GUIDE)) assert.ok(g.verify.length > 20, `${id}: cách nghiệm thu quá ngắn`);
});
