import { Pool, type PoolClient } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { createHash } from "node:crypto";
export const hash = (v: unknown) =>
  createHash("sha256")
    .update(
      typeof v === "string"
        ? v
        : JSON.stringify(v, (_key, value) =>
            value && typeof value === "object" && !Array.isArray(value)
              ? Object.fromEntries(
                  Object.keys(value)
                    .sort()
                    .map((key) => [key, value[key]]),
                )
              : value,
          ),
    )
    .digest("hex");
const globalPool = globalThis as typeof globalThis & { fpPool?: Pool };
export function pool() {
  if (!process.env.DATABASE_URL) throw Error("Thiếu DATABASE_URL");
  return (globalPool.fpPool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    enableChannelBinding: true,
    max: 4,
    connectionTimeoutMillis: 6000,
    idleTimeoutMillis: 12000,
  }));
}
export const orm = () => drizzle(pool(), { schema });
export async function transaction<T>(
  fn: (db: PoolClient) => Promise<T>,
  source = pool(),
) {
  const db = await source.connect();
  try {
    await db.query("begin");
    const result = await fn(db);
    await db.query("commit");
    return result;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}
export type DB = PoolClient;
export const rows = async (db: DB, sql: string, ...args: unknown[]) =>
  (await db.query(sql, args)).rows;
export const one = async (db: DB, sql: string, ...args: unknown[]) =>
  (await rows(db, sql, ...args))[0];
