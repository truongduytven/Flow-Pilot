import { config } from "dotenv";
import { Client } from "pg";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { readFileSync } from "node:fs";
config({ path: ".env.local", quiet: true });
const dir = "packages/db/drizzle";
export const migrations = readMigrationFiles({ migrationsFolder: dir });
export function target(
  mode: "test" | "regular" | "production" | "status" | "seed",
) {
  const e = process.env,
    test = mode === "test",
    prod = e.DB_TARGET === "production";
  if (
    !["development", "preview", "test", "production"].includes(
      e.DB_TARGET || "",
    ) ||
    (prod && mode !== "production" && mode !== "status") ||
    (mode === "production" &&
      (!prod ||
        e.GITHUB_ACTIONS !== "true" ||
        e.GITHUB_REF !== "refs/heads/main" ||
        !e.GITHUB_SHA)) ||
    (mode === "seed" && !["development", "test"].includes(e.DB_TARGET!))
  )
    throw Error("Sai DB_TARGET");
  const connectionString = test ? e.TEST_DATABASE_URL : e.DATABASE_URL_DIRECT;
  if (!connectionString) throw Error("Thiếu URL cho target");
  const u = new URL(connectionString),
    name = decodeURIComponent(u.pathname.slice(1));
  if (
    !/^postgres(ql)?:$/.test(u.protocol) ||
    u.hostname.includes("-pooler") ||
    [...u.searchParams.keys()].some(
      (k) => !["sslmode", "channel_binding"].includes(k),
    )
  )
    throw Error("Yêu cầu kết nối direct");
  if (
    mode === "seed" &&
    !["localhost", "127.0.0.1", "postgres"].includes(u.hostname)
  )
    throw Error("Sai đích seed");
  if (test) {
    if (
      !["127.0.0.1", "localhost", "postgres"].includes(u.hostname) ||
      !name.endsWith("_test") ||
      [e.DATABASE_URL, e.DATABASE_URL_DIRECT].some(
        (v) => v && decodeURIComponent(new URL(v).pathname) === "/" + name,
      )
    )
      throw Error("Cần DB test riêng trên máy");
  } else if (
    u.hostname !== e.EXPECTED_DB_HOST ||
    name !== e.EXPECTED_DB_NAME ||
    (prod &&
      (!u.hostname.endsWith(".neon.tech") ||
        !["require", "verify-full"].includes(
          u.searchParams.get("sslmode") || "",
        )))
  )
    throw Error("Sai host hoặc database");
  return { connectionString, host: u.hostname, name };
}
export async function connect(mode: Parameters<typeof target>[0]) {
  const t = target(mode),
    db = new Client({
      connectionString: t.connectionString,
      enableChannelBinding: true,
      connectionTimeoutMillis: 8000,
      statement_timeout: 60000,
      lock_timeout: 15000,
    });
  await db.connect();
  if (
    (await db.query("select current_database() as name")).rows[0].name !==
    t.name
  ) {
    await db.end();
    throw Error("Database không khớp");
  }
  console.log(process.env.DB_TARGET, t.host, t.name);
  return db;
}
export async function status(db: Client, list = migrations) {
  const exists = (
    await db.query("select to_regclass('public.flowpilot_migrations') t")
  ).rows[0].t;
  const applied = exists
    ? (await db.query("select * from public.flowpilot_migrations order by id"))
        .rows
    : [];
  if (
    applied.some(
      (r, i) =>
        list[i]?.hash !== r.hash || list[i]?.folderMillis !== Number(r.id),
    )
  )
    throw Error("Sai lịch sử migration");
  return { applied: applied.length, pending: list.length - applied.length };
}
export async function verify(db: Client) {
  const journal = JSON.parse(readFileSync(dir + "/meta/_journal.json", "utf8"));
  const snap = JSON.parse(
    readFileSync(
      dir +
        "/meta/" +
        String(journal.entries.at(-1).idx).padStart(4, "0") +
        "_snapshot.json",
      "utf8",
    ),
  );
  const cols = (
    await db.query(
      "select table_name,column_name from information_schema.columns where table_schema='public'",
    )
  ).rows;
  const objects = new Set(
    (
      await db.query(
        "select indexname n from pg_indexes where schemaname='public' union select conname from pg_constraint where connamespace='public'::regnamespace",
      )
    ).rows.map((x) => x.n),
  );
  for (const t of Object.values<any>(snap.tables)) {
    for (const k of Object.keys(t.columns))
      if (!cols.some((c) => c.table_name === t.name && c.column_name === k))
        throw Error("Thiếu " + t.name + "." + k);
    for (const kind of [
      "indexes",
      "foreignKeys",
      "checkConstraints",
      "uniqueConstraints",
    ])
      for (const k of Object.keys(t[kind] || {}))
        if (!objects.has(k.slice(0, 63))) throw Error("Thiếu " + k);
  }
}
export async function migrate(db: Client, list = migrations) {
  await db.query("select pg_advisory_lock(9249118)");
  try {
    const { applied } = await status(db, list);
    for (const m of list.slice(applied)) {
      await db.query("begin");
      try {
        await db.query(
          "create table if not exists public.flowpilot_migrations(id bigint primary key,hash text not null,created_at timestamptz default now())",
        );
        for (const sql of m.sql) await db.query(sql);
        await db.query(
          "insert into public.flowpilot_migrations(id,hash) values ($1,$2)",
          [m.folderMillis, m.hash],
        );
        await db.query("commit");
      } catch (e) {
        await db.query("rollback");
        throw e;
      }
    }
    await verify(db);
    return await status(db, list);
  } finally {
    await db.query("select pg_advisory_unlock(9249118)");
  }
}
export async function command(
  mode: Parameters<typeof target>[0],
  fn: (db: Client) => Promise<unknown>,
) {
  try {
    const db = await connect(mode);
    try {
      console.log(await fn(db));
    } finally {
      await db.end();
    }
  } catch (e: any) {
    console.error(
      "DB dừng",
      e.code ||
        (/^(Sai|Thiếu|Yêu cầu|Cần|Database)/.test(e.message)
          ? e.message
          : "Kiểm tra cấu hình"),
    );
    process.exitCode = 1;
  }
}
