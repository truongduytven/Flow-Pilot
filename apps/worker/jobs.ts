import { heartbeat } from "../../packages/db/src/heartbeat";
import { type DB, rows, one, hash } from "../../packages/db/src/client";
import { createExecution } from "../../packages/db/src/execution";
import { envData } from "../../packages/db/src/workspace";
import { CronExpressionParser } from "cron-parser";
import { createHmac, timingSafeEqual } from "node:crypto";
export const approved = (v: string) =>
  process.env.WORKER_ENABLED === "true" &&
  process.env.WORKER_VERSIONS?.split(",").includes(v);
export async function enqueue(
  db: DB,
  trigger: any,
  key: string,
  kind = "schedule",
) {
  if (!approved(trigger.workflow_version_id))
    throw Error("Chưa duyệt phiên bản");
  const v = await one(
    db,
    "select v.* from workflow_versions v join workflows w on w.id=v.workflow_id join projects p on p.id=v.project_id where w.archived_at is null and p.archived_at is null and v.id=$1 and v.project_id=$2",
    trigger.workflow_version_id,
    trigger.project_id,
  );
  const e = await one(
    db,
    "select * from environments where id=$1 and project_id=$2 and archived_at is null",
    trigger.environment_id,
    trigger.project_id,
  );
  if (!e || !v) throw Error("Sai môi trường");
  const r = await createExecution(
    db,
    v,
    e,
    envData(e),
    key,
    undefined,
    "worker",
    kind,
  );
  if (r.duplicate) return false;
  await db.query(
    "insert into runner_jobs(project_id,execution_id,dedupe_key,state,attempts,max_attempts) values($1,$2,$3,'queued',0,1) on conflict do nothing",
    [trigger.project_id, r.id, key],
  );
  return true;
}
export async function tick(db: DB) {
  await heartbeat(db);
  await db.query(`with lost as (update runner_jobs set state='interrupted' where state='running' and lease_until<now() returning execution_id)
 update executions set status='interrupted',finished_at=now() where id in (select execution_id from lost) and finished_at is null`);
  const due = await rows(
    db,
    "select * from schedules where enabled and next_run_at<=now() order by next_run_at limit 20 for update skip locked",
  );
  for (const s of due) {
    if (!approved(s.workflow_version_id)) continue;
    const next = CronExpressionParser.parse(s.cron, { tz: s.timezone })
      .next()
      .toDate();
    await enqueue(db, s, s.id + "@" + s.next_run_at.toISOString());
    await db.query(
      "update schedules set last_run_at=now(),next_run_at=$2 where id=$1",
      [s.id, next],
    );
  }
}
export async function claim(db: DB, owner: string) {
  const j = await one(
    db,
    `update runner_jobs set state='running',attempts=attempts+1,lease_owner=$1,lease_until=now()+interval '45 seconds' where id=(select id from runner_jobs where state='queued' and available_at<=now() and attempts<max_attempts order by available_at limit 1 for update skip locked) returning *`,
    owner,
  );
  if (j) {
    const run = await one(
      db,
      "update executions set status='running',heartbeat_at=now() where id=$1 and status='queued' returning *",
      j.execution_id,
    );
    return { ...j, run };
  }
}
export function signed(
  body: string,
  time: string,
  signature: string,
  secret: string,
) {
  if (
    !secret ||
    Buffer.byteLength(body) > 32768 ||
    !/^\d{10}$/.test(time) ||
    Math.abs(Date.now() / 1000 - Number(time)) > 300 ||
    !/^([a-f0-9]{64})$/.test(signature)
  )
    return false;
  return timingSafeEqual(
    createHmac("sha256", secret)
      .update(time + "." + body)
      .digest(),
    Buffer.from(signature, "hex"),
  );
}
export async function webhook(
  db: DB,
  id: string,
  body: string,
  time: string,
  sig: string,
) {
  const t = await one(
    db,
    `select t.* from webhook_triggers t
     join workflow_versions v on v.id=t.workflow_version_id and v.project_id=t.project_id
     join workflows w on w.id=v.workflow_id
     where t.public_id=$1 and t.enabled and w.archived_at is null`,
    id,
  );
  if (
    !t ||
    !signed(
      body,
      time,
      sig,
      process.env["FP_HOOK_" + t.signing_secret_ref] || "",
    )
  )
    return false;
  return enqueue(db, t, "hook:" + hash(id + sig), "webhook");
}
