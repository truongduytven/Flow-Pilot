import { it, expect } from "vitest";
import {
  target,
  migrations,
  migrate,
  status,
  verify,
} from "../packages/db/scripts/lib";
import { Client } from "pg";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
it("chặn sai đích, thiếu URL test và prod", () => {
  const old = { ...process.env };
  try {
    process.env.EXPECTED_DB_NAME = "mismatch";
    expect(() => target("regular")).toThrow();
    delete process.env.TEST_DATABASE_URL;
    expect(() => target("test")).toThrow();
    process.env.DB_TARGET = "production";
    expect(() => target("seed")).toThrow();
    expect(() => target("test")).toThrow();
    expect(() => target("production")).toThrow();
  } finally {
    process.env = old;
  }
});
it("DB trống, khóa đồng thời, nâng cấp, rollback và chạy lại", async () => {
  const { connectionString } = target("test"),
    root = new Client({ connectionString });
  await root.connect();
  const name = "fp_" + randomBytes(6).toString("hex") + "_test";
  await root.query("create database " + name + " template template0");
  const u = new URL(connectionString);
  u.pathname = "/" + name;
  const a = new Client({ connectionString: u.href }),
    b = new Client({ connectionString: u.href });
  try {
    await Promise.all([a.connect(), b.connect()]);
    expect((await status(a)).applied).toBe(0);
    await Promise.all([migrate(a), migrate(b)]);
    await verify(a);
    await a.query("insert into workspaces(name) values ('fixture')");
    expect((await migrate(b)).pending).toBe(0);
    expect((await a.query("select * from workspaces")).rows).toHaveLength(1);
    const extra = {
      ...migrations.at(-1)!,
      folderMillis: migrations.at(-1)!.folderMillis + 1,
      hash: "test",
      sql: [readFileSync("tests/upgrade.sql", "utf8")],
    };
    await expect(
      migrate(a, [
        ...migrations,
        { ...extra, sql: [...extra.sql, "select 1/0"] },
      ]),
    ).rejects.toThrow();
    expect((await status(a)).applied).toBe(migrations.length);
    expect(
      (await a.query("select to_regclass('upgrade_test') t")).rows[0].t,
    ).toBeNull();
    await migrate(a, [...migrations, extra]);
    expect((await status(a, [...migrations, extra])).pending).toBe(0);
    await expect(status(a)).rejects.toThrow();
  } finally {
    await Promise.all([a.end(), b.end()]);
    await root.query("drop database " + name);
    await root.end();
  }
}, 40000);
