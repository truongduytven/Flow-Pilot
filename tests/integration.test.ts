import { draftDiff } from "../packages/contracts/updates";
import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import { server } from "../apps/fixtures";
import { type AddressInfo } from "node:net";
import { fixture } from "../packages/contracts";
import { templates, claims } from "../packages/contracts/templates";
import { execute, adapter } from "../packages/engine";
import { Pool } from "pg";
import { target, connect, migrate } from "../packages/db/scripts/lib";
import { transaction, one } from "../packages/db/src/client";
import {
  createProject,
  save,
  session,
  project,
  envData,
} from "../packages/db/src/workspace";
import { freeze, createExecution, append } from "../packages/db/src/execution";
import { cleanup } from "../packages/db/src/cleanup";
import { claim, tick, webhook } from "../apps/worker/jobs";
import { createHmac, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { POST } from "../apps/web/app/api/v1/route";
const httpServer = server(),
  pool = new Pool({ connectionString: target("test").connectionString }),
  env = { ...fixture };
beforeAll(async () => {
  await new Promise<void>((r) => httpServer.listen(0, "127.0.0.1", r));
  env.base =
    "http://127.0.0.1:" +
    (httpServer.address() as AddressInfo).port +
    "/fixtures/mock/insurance/dev";
  const db = await connect("test");
  try {
    await migrate(db);
  } finally {
    await db.end();
  }
});
afterAll(async () => {
  httpServer.close();
  await pool.end();
  vi.unstubAllEnvs();
});
describe("HTTP thật", () => {
  it("init chấp nhận APP_ORIGIN có dấu / cuối và vẫn chặn origin khác", async () => {
    const origin = "https://flowpilot.example";
    const init = (from: string) =>
      POST(
        new NextRequest(origin + "/api/v1", {
          method: "POST",
          headers: { origin: from, "content-type": "application/json" },
          body: JSON.stringify({ action: "init" }),
        }),
      );
    vi.stubGlobal("fpPool", pool);
    vi.stubEnv("WORKER_ENABLED", "false");
    try {
      for (const configured of [origin, origin + "/", undefined]) {
        vi.stubEnv("APP_ORIGIN", configured);
        const res = await init(origin);
        expect(res.status).toBe(200);
        expect((await res.json()).envs[0].base).toBe(
          origin + "/fixtures/mock/insurance/dev",
        );
        expect((await init(origin + ".other.example")).status).toBe(403);
      }
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  function apiSession() {
    const origin = "http://localhost:3000";
    vi.stubGlobal("fpPool", pool);
    vi.stubEnv("APP_ORIGIN", origin);
    vi.stubEnv("WORKER_ENABLED", "false");
    let cookie = "";
    const post = async (action: string, data: object = {}, status = 200) => {
      const res = await POST(
        new NextRequest(origin + "/api/v1", {
          method: "POST",
          headers: { origin, cookie, "content-type": "application/json" },
          body: JSON.stringify({ action, ...data }),
        }),
      );
      if (res.cookies.has("fp")) cookie = "fp=" + res.cookies.get("fp")!.value;
      const body = await res.json();
      expect(res.status, JSON.stringify(body.error)).toBe(status);
      return body;
    };
    return post;
  }
  it("xóa đúng phiên bản nháp, tắt lịch và webhook riêng của workflow đó", async () => {
    const post = apiSession();
    try {
      const { p, envs } = await post("init");
      const e = envs[0].id;
      const create = async () => {
        const row = await post("save", { p, graph: claims });
        const target = { p, w: row.id, revision: row.draft_revision };
        const { id: v } = await post("freezeDraft", target);
        await pool.query(
          "insert into schedules(project_id,workflow_version_id,environment_id,cron,timezone,enabled) values($1,$2,$3,'0 8 * * *','UTC',true)",
          [p, v, e],
        );
        await pool.query(
          "insert into webhook_triggers(project_id,workflow_version_id,environment_id,public_id,signing_secret_ref,enabled) values($1,$2,$3,$4,'TEST',true)",
          [p, v, e, randomUUID()],
        );
        return { ...target, v };
      };
      const removed = await create(),
        kept = await create();
      await post(
        "archive",
        { ...removed, revision: removed.revision + 1 },
        409,
      );
      expect((await post("list", { p })).schedules).toHaveLength(2);
      await post("archive", removed);
      await post("open", removed, 404);
      await post("archive", removed, 409);
      const after = await post("list", { p });
      expect(after.workflows).toEqual([
        expect.objectContaining({ id: kept.w }),
      ]);
      expect(after.schedules).toEqual([
        expect.objectContaining({ workflow_id: kept.w, enabled: true }),
      ]);
      const result = await pool.query(
        "select workflow_version_id from schedules where project_id=$1 and enabled",
        [p],
      );
      expect(result.rows).toEqual([{ workflow_version_id: kept.v }]);
      vi.stubEnv("WORKER_ENABLED", "true");
      vi.stubEnv("WORKER_VERSIONS", removed.v);
      vi.stubEnv("FP_HOOK_TEST", "secret");
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = createHmac("sha256", "secret")
        .update(ts + ".{}")
        .digest("hex");
      await transaction(async (db) => {
        const trigger = await one(
          db,
          "select public_id,enabled from webhook_triggers where workflow_version_id=$1",
          removed.v,
        );
        expect(trigger.enabled).toBe(true);
        expect(await webhook(db, trigger.public_id, "{}", ts, sig)).toBe(false);
      }, pool);
      await post(
        "schedule",
        { ...removed, e, cron: "0 8 * * *", timezone: "UTC" },
        404,
      );
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it("nhập chỉ thêm, xóa đúng bộ sưu tập đã xác nhận, sao lưu giữ nhóm", async () => {
    const post = apiSession();
    try {
      const { p, envs } = await post("init");
      const e = envs[0].id;
      const source = "openapi/orders";
      const endpoint = (key: string, path: string) => ({
        key: source + "/" + key,
        method: "GET",
        path,
        sample: { note: "old" },
        scenarios: [],
      });
      const a = endpoint("a", "/a"),
        b = endpoint("b", "/b"),
        c = endpoint("c", "/c");
      const preview = async (items: object[], origin = source) => {
        const data = { p, e, source: origin, items };
        return { ...data, ...(await post("preview", data)) };
      };
      const first = await preview([a, b]);
      const saved = await post("integrate", first);
      const old = (await post("list", { p })).integrations[0];
      const second = await preview([{ ...a, path: "/changed", sample: {} }, c]);
      expect(second.skipped).toEqual([a.key]);
      expect((await post("integrate", second)).added).toEqual([c.key]);
      await post("integrate", second, 409);
      expect((await post("integrate", await preview([a, b, c]))).added).toEqual(
        [],
      );
      await post(
        "removeCollection",
        { p, collection: saved.id, previous: old.source_hash },
        409,
      );
      const other = endpoint("sub/d", "/d");
      await post("integrate", await preview([other], source + "/sub"));
      const state = await post("list", { p });
      expect(state.library.map((i: any) => i.template)).toEqual(
        expect.arrayContaining([a, b, c, other]),
      );
      expect(state.library).toHaveLength(4);
      const backup = await post("backup");
      const copy = await post("importBackup", { backup });
      const restored = await post("list", { p: copy.ids[0] });
      expect(restored.integrations).toHaveLength(2);
      expect(restored.library).toHaveLength(4);
      const previous = state.integrations.find(
        (i: any) => i.id === saved.id,
      ).source_hash;
      await post(
        "removeCollection",
        { p: copy.ids[0], collection: saved.id, previous },
        409,
      );
      await post("removeCollection", { p, collection: saved.id, previous });
      expect(
        (await post("list", { p })).library.map((i: any) => i.template),
      ).toEqual([other]);
      expect((await post("list", { p: copy.ids[0] })).library).toHaveLength(4);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it("lưu từng phần, kiểm tra revision và giữ nguyên dữ liệu khác", async () => {
    const post = apiSession();
    try {
      const { p } = await post("init");
      const row = await post("save", { p, graph: claims });
      const w = row.id,
        revision = row.draft_revision;
      const edited = structuredClone(claims);
      edited.cases[2].enabled = false;
      const changes = draftDiff(row.draft_graph, edited);
      expect(changes).toEqual([
        { section: "cases", index: 2, fields: { enabled: false } },
      ]);
      const saved = await post("updateDraft", { p, w, revision, changes });
      expect(saved.draft_revision).toBe(revision + 1);
      expect(saved).not.toHaveProperty("draft_graph");
      await post("updateDraft", { p, w, revision, changes }, 409);
      await post("freezeDraft", { p, w, revision }, 409);
      const current = { p, w, revision: revision + 1 };
      await post(
        "updateDraft",
        {
          ...current,
          changes: [
            {
              section: "nodes",
              index: 1,
              fields: { config: { password: "x" } },
            },
          ],
        },
        400,
      );
      await post(
        "updateDraft",
        {
          ...current,
          changes: [{ section: "cases", index: 99, fields: { enabled: true } }],
        },
        400,
      );
      const frozen = await post("freezeDraft", current);
      expect((await post("version", { p, w, v: frozen.id })).graph).toEqual(
        edited,
      );
      const mixed = structuredClone(edited);
      mixed.name = "Tên mới";
      mixed.nodes[1].position.x = 88;
      mixed.edges.pop();
      mixed.cases.splice(1, 1);
      await post("updateDraft", {
        ...current,
        changes: draftDiff(edited, mixed),
      });
      expect((await post("open", { p, w })).draft_graph).toEqual(mixed);
      const revision2 = revision + 2;
      const renamed = await post("updateDraft", {
        p,
        w,
        revision: revision2,
        changes: [{ section: "settings", fields: { name: "Đổi tên" } }],
      });
      expect(renamed.name).toBe("Đổi tên");
      mixed.name = renamed.name;
      const next = structuredClone(mixed);
      next.nodes[1].config.path = "/example";
      const configChanges = draftDiff(mixed, next);
      expect(configChanges).toEqual([
        {
          section: "nodes",
          index: 1,
          fields: { config: { path: "/example" } },
        },
      ]);
      await post("updateDraft", {
        p,
        w,
        revision: renamed.draft_revision,
        changes: configChanges,
      });
      expect((await post("open", { p, w })).draft_graph).toEqual(next);
      const env = await post("environment", {
        p,
        env: {
          ...fixture,
          kind: "dev",
          base: "https://example.org",
          vars: { a: 1 },
        },
      });
      const fields = {
        p,
        e: env.id,
        revision: env.revision,
        fields: { name: "New" },
      };
      await post("updateEnvironment", fields);
      await post("updateEnvironment", fields, 409);
      expect((await post("list", { p })).envs).toContainEqual(
        expect.objectContaining({ id: env.id, name: "New", vars: { a: 1 } }),
      );
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it("5 ca, key sai, header từng request, DEV", async () => {
    const send = adapter(),
      headers: any[] = [],
      g = structuredClone(claims);
    g.cases.forEach((c) => (c.enabled = true));
    const r = await execute(g, env, {
      http: (spec, s) => {
        headers.push(spec.headers);
        return send(spec, s);
      },
    });
    expect(r.cases).toEqual(Array(5).fill("passed"));
    expect(r.events.filter((e) => e.http).map((e) => e.http)).toEqual([
      201, 422, 500, 200, 409,
    ]);
    expect(headers.map((h) => h["x-mock-scenario"])).toEqual([
      "success",
      undefined,
      "server-error",
      undefined,
      undefined,
    ]);
    const bad = await execute(
      g,
      { ...env, kind: "mock", mockKey: true },
      { http: send, secrets: { MOCK_KEY: "bad" } },
    );
    expect(bad.events[1].http).toBe(401);
    const dev = await execute(claims, { ...env, kind: "dev" }, { http: send });
    expect(dev.cases[2]).toBe("failed");
  });
  for (const k of ["crud", "retry", "login", "pages"])
    it(k, async () => {
      const r = await execute(templates[k], env, { http: adapter() });
      expect(r.status).toBe("passed");
      if (k === "crud")
        expect(r.events.filter((e) => e.http).map((e) => e.http)).toEqual([
          201, 200, 200, 200, 204, 404,
        ]);
      if (k === "retry")
        expect(r.events.filter((e) => e.http).map((e) => e.attempt)).toEqual([
          1, 2,
        ]);
    });
});
it("transaction, version, FK, idempotency, retention, lease và webhook", async () => {
  const tx = <T>(fn: Parameters<typeof transaction<T>>[0]) =>
    transaction(fn, pool);
  const data = await tx(async (db) => {
    const s = await session(db, "", true, env.base);
    const p = (
      await one(db, "select id from projects where workspace_id=$1", s.id)
    ).id;
    const q = await createProject(db, s.id, "second", env.base);
    const e = await one(
      db,
      "select * from environments where project_id=$1",
      p,
    );
    const w = await save(db, p, claims),
      v = await freeze(db, p, w.id, claims);
    const r = await createExecution(db, v, e, envData(e), "run1");
    const dupe = await createExecution(db, v, e, envData(e), "run1");
    expect(dupe.id).toBe(r.id);
    return { p, q, w, e, v, id: r.id };
  });
  const { p, q, e, v, id, w } = data;
  await expect(tx((db) => project(db, randomUUID(), p))).rejects.toThrow();
  await expect(tx((db) => save(db, p, claims, w.id, 9))).rejects.toThrow();
  await expect(
    tx((db) =>
      db.query(
        "insert into schedules(project_id,workflow_version_id,environment_id,cron,timezone,enabled) values($1,$2,$3,$4,$5,true)",
        [q, v.id, e.id, "* * * * *", "UTC"],
      ),
    ),
  ).rejects.toMatchObject({ code: "23503" });
  const r = await execute(claims, env, { http: adapter() });
  await tx((db) => append(db, p, id, r.events, r));
  await tx((db) => append(db, p, id, r.events, r));
  await expect(
    tx((db) => append(db, p, id, [{ ...r.events[0], duration: 99999 }])),
  ).rejects.toThrow();
  await expect(
    tx((db) =>
      append(db, p, id, [{ ...r.events[0], seq: r.events.length + 1 }]),
    ),
  ).rejects.toThrow();
  await tx(async (db) => {
    expect(
      (
        await one(
          db,
          "select count(*)::int n from execution_events where execution_id=$1",
          id,
        )
      ).n,
    ).toBe(12);
    await db.query(
      "update executions set started_at=now()-interval '32 days',finished_at=now()-interval '31 days' where id=$1",
      [id],
    );
  });
  const db = await pool.connect();
  try {
    expect((await cleanup(db, true)).expired).toBeGreaterThan(0);
    expect(
      await one(db, "select id from executions where id=$1", id),
    ).toBeTruthy();
    await cleanup(db, false);
    expect(
      await one(db, "select id from executions where id=$1", id),
    ).toBeUndefined();
  } finally {
    db.release();
  }
  vi.stubEnv("WORKER_ENABLED", "true");
  vi.stubEnv("WORKER_VERSIONS", v.id);
  vi.stubEnv("FP_HOOK_TEST", "secret");
  const hook = randomUUID(),
    ts = String(Math.floor(Date.now() / 1000)),
    sig = createHmac("sha256", "secret")
      .update(ts + ".{}")
      .digest("hex");
  await tx(async (db) => {
    await db.query(
      "insert into webhook_triggers(project_id,workflow_version_id,environment_id,public_id,signing_secret_ref,enabled) values($1,$2,$3,$4,'TEST',true)",
      [p, v.id, e.id, hook],
    );
    expect(await webhook(db, hook, "{}", ts, sig)).toBe(true);
    expect(await webhook(db, hook, "{}", ts, sig)).toBe(false);
  });
  const taken = await Promise.all([
    tx((db) => claim(db, "a")),
    tx((db) => claim(db, "b")),
  ]);
  expect(taken.filter(Boolean)).toHaveLength(1);
  await tx(async (db) => {
    await db.query(
      "update runner_jobs set lease_until=now()-interval '1 second' where project_id=$1",
      [p],
    );
    await tick(db);
    expect(
      (await one(db, "select state from runner_jobs where project_id=$1", p))
        .state,
    ).toBe("interrupted");
    await db.query(
      "insert into schedules(project_id,workflow_version_id,environment_id,cron,timezone,enabled) values($1,$2,$3,'0 8 * * *','Asia/Ho_Chi_Minh',true)",
      [p, v.id, e.id],
    );
  });
  await Promise.all([tx(tick), tx(tick)]);
  await tx(async (db) => {
    expect(
      (
        await one(
          db,
          "select count(*)::int n from runner_jobs where project_id=$1",
          p,
        )
      ).n,
    ).toBe(2);
    await db.query(
      "update runner_jobs set state='done' where project_id=$1 and state='queued'",
      [p],
    );
    await db.query("update schedules set enabled=false where project_id=$1", [
      p,
    ]);
  });
});
it("sao lưu cấu hình độc lập, loại token và chặn lộ secret qua dữ liệu dẫn xuất", async () => {
  const { archive, importArchive } = await import("../packages/db/src/archive");
  const marker = "FP_TEST_MARKER_926";
  const g = structuredClone(templates.login);
  g.nodes[1].config.headers = { Authorization: "Bearer {{secret.KEY}}" };
  g.nodes.at(-1)!.config.value = "{{login.body.accessToken}}";
  const details: any[] = [];
  const run = await execute(g, env, {
    secrets: { KEY: marker },
    http: async () => ({
      body: { accessToken: marker + "-response" },
      status: 200,
      headers: {},
      bytes: 50,
    }),
    emit: (d) => details.push(d),
  });
  expect(run.status).toBe("passed");
  expect(JSON.stringify(details)).not.toContain(marker);
  await transaction(async (db) => {
    const s = await session(db, "", true, env.base),
      q = await session(db, "", true, env.base);
    const p = (
      await one(db, "select id from projects where workspace_id=$1", s.id)
    ).id;
    const w = await save(db, p, g),
      v = await freeze(db, p, w.id, g);
    const e = await one(
      db,
      "select * from environments where project_id=$1",
      p,
    );
    const execution = await createExecution(
      db,
      v,
      e,
      envData(e),
      "secret-test",
    );
    await append(db, p, execution.id, run.events, run);
    const payload = await one(
      db,
      "select json_agg(payload_safe) as items from execution_events where execution_id=$1",
      execution.id,
    );
    const data = await archive(db, s.id);
    expect(JSON.stringify([data, payload, execution.snapshot])).not.toContain(
      marker,
    );
    expect(JSON.stringify(data)).not.toContain(s.token!);
    const { ids } = await importArchive(db, q.id, data, env.base);
    expect(ids[0]).not.toEqual(p);
    expect((await archive(db, q.id)).projects.at(-1)?.workflows[0]).toEqual(g);
  }, pool);
});
