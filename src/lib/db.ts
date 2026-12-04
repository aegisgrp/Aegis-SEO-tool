import postgres from "postgres";
import { env } from "./env";

declare global {
  // eslint-disable-next-line no-var
  var __sql: postgres.Sql | undefined;
}

// Một kết nối dùng chung, giữ qua hot reload của Next dev.
export const sql: postgres.Sql =
  globalThis.__sql ??
  postgres(env.databaseUrl, {
    max: 10,
    idle_timeout: 30,
    types: { bigint: postgres.BigInt },
    transform: { undefined: null },
    onnotice: () => {},
  });
globalThis.__sql = sql;

export type Row = Record<string, any>;

export function num(v: unknown): number {
  if (v === null || v === undefined) return 0;
  return typeof v === "number" ? v : Number(v);
}
