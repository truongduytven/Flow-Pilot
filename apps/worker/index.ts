import { config } from "dotenv";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { transaction, one } from "../../packages/db/src/client";
import { append } from "../../packages/db/src/execution";
import { execute, references } from "../../packages/engine";
import { approved, tick, claim, webhook } from "./jobs";
import { secure, notify } from "./network";
config({ path: ".env.local", quiet: true });
const owner = randomUUID();
async function job(j: any) {
  const controller = new AbortController(),
    run = j.run;
  const pulse = setInterval(() => {
    void transaction(async (db) => {
      const q = await db.query(
        "update runner_jobs set lease_until=now()+interval '45 seconds' where id=$1 and lease_owner=$2 and state='running'",
        [j.id, owner],
      );
      if (!q.rowCount) controller.abort();
      await db.query("update executions set heartbeat_at=now() where id=$1", [
        run.id,
      ]);
    }).catch(() => controller.abort());
  }, 10000);
  try {
    if (!approved(run.workflow_version_id)) throw Error("Không được duyệt");
    const { graph, env } = run.snapshot;
    if (
      env.kind === "fixture" ||
      process.env[
        "FP_TARGET_" + run.workflow_version_id.replaceAll("-", "_")
      ] !== env.base
    )
      throw Error("Sai đích");
    const secrets: Record<string, string> = {};
    for (const ref of [...references(graph), "secret.MOCK_KEY"])
      if (ref.startsWith("secret.")) {
        const name = ref.slice(7),
          v = process.env["FP_SECRET_" + name];
        if (v) secrets[name] = v;
      }
    const r = await execute(graph, env, {
      http: secure,
      signal: controller.signal,
      secrets,
      notify,
    });
    await transaction(async (db) => {
      if (
        !(await one(
          db,
          "select 1 from runner_jobs where id=$1 and lease_owner=$2 and state='running' and lease_until>now() for update",
          j.id,
          owner,
        ))
      )
        throw Error("Hết lease");
      await append(db, j.project_id, run.id, r.events, r);
      await db.query("update runner_jobs set state=$2 where id=$1", [
        j.id,
        r.status === "passed" ? "done" : "failed",
      ]);
    });
  } catch {
    await transaction(async (db) => {
      await db.query(
        "update runner_jobs set state='failed',last_error_safe='Kiểm tra cấu hình hoặc lease' where id=$1 and lease_owner=$2 and state='running'",
        [j.id, owner],
      );
      await db.query(
        "update executions set status='interrupted',finished_at=now() where id=$1 and finished_at is null",
        [j.execution_id],
      );
    });
  } finally {
    clearInterval(pulse);
  }
}
if (process.env.WORKER_ENABLED !== "true") console.log("Worker đang tắt");
else {
  createServer(async (req, res) => {
    try {
      if (
        req.method !== "POST" ||
        !/^\/hook\/[\w-]{8,100}$/.test(req.url || "")
      )
        return res.writeHead(404).end();
      let text = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        text += chunk;
        if (Buffer.byteLength(text) > 32768) return res.writeHead(413).end();
      }
      const ok = await transaction((db) =>
        webhook(
          db,
          req.url!.slice(6),
          text,
          String(req.headers["x-timestamp"]),
          String(req.headers["x-signature"]),
        ),
      );
      res.writeHead(ok ? 202 : 403).end();
    } catch {
      res.writeHead(400).end();
    }
  }).listen(8099, process.env.WEBHOOK_BIND || "127.0.0.1");
  while (true) {
    try {
      await transaction(tick);
      const j = await transaction((db) => claim(db, owner));
      if (j) await job(j);
    } catch {
      console.error("Không lấy được job. Kiểm tra DB và cấu hình.");
    }
    await wait(2500);
  }
}
