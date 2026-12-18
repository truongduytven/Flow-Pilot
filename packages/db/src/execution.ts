import { type DB, one, rows, hash } from "./client";
import {
  version,
  event,
  type Env,
  type Graph,
  type Report,
  type Event,
} from "../../contracts";
import { metadata, summary } from "../../engine/report";
export class Fault extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function requireRow<T>(x: T | undefined) {
  if (!x) throw new Fault("Không tìm thấy tài nguyên", 404);
  return x;
}
export async function freeze(
  db: DB,
  project: string,
  wid: string,
  source: Graph | number,
  label = "",
) {
  const row = await requireWorkflow(db, project, wid);
  if (typeof source === "number" && source !== row.draft_revision)
    throw new Fault("Bản nháp đã thay đổi ở tab khác.", 409);
  const g = typeof source === "number" ? row.draft_graph : source;
  const digest = hash(g);
  return (
    (await one(
      db,
      "select * from workflow_versions where workflow_id=$1 and graph_hash=$2",
      wid,
      digest,
    )) ||
    (await one(
      db,
      `insert into workflow_versions(project_id,workflow_id,graph,graph_hash,label,schema_version,version_no)
 select $1,$2,$3,$4,$5,1,coalesce(max(version_no),0)+1 from workflow_versions where workflow_id=$2 returning *`,
      project,
      wid,
      g,
      digest,
      label,
    ))
  );
}
export async function requireWorkflow(db: DB, p: string, w: string) {
  return requireRow(
    await one(
      db,
      "select * from workflows where project_id=$1 and id=$2 and archived_at is null for update",
      p,
      w,
    ),
  );
}
export async function createExecution(
  db: DB,
  v: any,
  e: any,
  env: Env,
  key: string,
  parent?: string,
  runner = "browser",
  trigger = "manual",
) {
  const g: Graph = v.graph,
    p = v.project_id;
  if (parent)
    requireRow(
      await one(
        db,
        "select id from executions where project_id=$1 and id=$2",
        p,
        parent,
      ),
    );
  const snap = { graph: g, env, hash: v.graph_hash };
  const run = await one(
    db,
    `insert into executions(project_id,workflow_version_id,environment_id,parent_execution_id,runner_kind,trigger_kind,status,snapshot,engine_version,client_run_key)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning id`,
    p,
    v.id,
    e.id,
    parent,
    runner,
    trigger,
    runner === "browser" ? "running" : "queued",
    snap,
    version,
    key,
  );
  if (!run)
    return {
      ...(await one(
        db,
        "select id from executions where project_id=$1 and client_run_key=$2",
        p,
        key,
      )),
      duplicate: true,
    };
  let i = 0;
  for (const c of g.cases.filter((x) => x.enabled))
    await db.query(
      "insert into execution_cases(execution_id,case_no,label,redacted_input,expected,status) values($1,$2,$3,'{}',$4,'queued')",
      [
        run.id,
        ++i,
        c.label,
        typeof c.expected.status === "number"
          ? { status: c.expected.status }
          : {},
      ],
    );
  return { ...run, snapshot: snap };
}
export const terminal = [
  "passed",
  "failed",
  "timed_out",
  "cancelled",
  "interrupted",
];
export async function append(
  db: DB,
  p: string,
  id: string,
  batch: Event[],
  finish?: Pick<Report, "cases" | "status" | "duration">,
) {
  const run = requireRow(
    await one(
      db,
      "select status,snapshot from executions where id=$1 and project_id=$2 for update",
      id,
      p,
    ),
  );
  const done = terminal.includes(run.status);
  const cases = await rows(
    db,
    "select id from execution_cases where execution_id=$1 order by case_no",
    id,
  );
  let last = Number(
    (
      await one(
        db,
        "select coalesce(max(seq),0) n from execution_events where execution_id=$1",
        id,
      )
    ).n,
  );
  for (const raw of batch) {
    const e = metadata(event.parse(raw)),
      cid = cases[e.caseNo - 1]?.id;
    if (
      !cid ||
      !run.snapshot.graph.nodes.some((n: any) => n.key === e.key) ||
      JSON.stringify(raw).length > 32000 ||
      !/^[\w/.[\]-]+$/.test(e.scope)
    )
      throw new Fault("Event sai");
    if (e.seq <= last) {
      const same = await one(
        db,
        "select 1 from execution_events where execution_id=$1 and seq=$2 and payload_safe=$3::jsonb",
        id,
        e.seq,
        e,
      );
      if (!same) throw new Fault("Sequence xung đột", 409);
      continue;
    }
    if (done || e.seq !== ++last)
      throw new Fault("Sai thứ tự event hoặc run đã kết thúc", 409);
    await db.query(
      "insert into execution_events(execution_id,seq,event_type,payload_safe) values($1,$2,'step',$3)",
      [id, last, e],
    );
    const step = await one(
      db,
      `insert into execution_steps(case_id,node_key,scope_path,attempt,status,http_status,duration_ms,request_summary,response_summary,error_code,finished_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()) returning id`,
      cid,
      e.key,
      e.scope,
      e.attempt,
      e.status,
      e.http,
      e.duration,
      { source: e.source },
      { bytes: e.bytes },
      e.error,
    );
    for (const [i, check] of e.checks.entries())
      await db.query(
        "insert into assertion_results(step_id,rule_key,passed,expected_safe,actual_safe,message) values($1,$2,$3,$4,$5,$6)",
        [
          step.id,
          String(i),
          check.passed,
          JSON.stringify(check.expected),
          JSON.stringify(check.actual),
          check.message,
        ],
      );
  }
  if (finish && !done) {
    if (
      !terminal.includes(finish.status) ||
      finish.cases.length !== cases.length
    )
      throw new Fault("Kết quả sai");
    const events = (
      await rows(
        db,
        "select payload_safe from execution_events where execution_id=$1 order by seq",
        id,
      )
    ).map((r) => r.payload_safe);
    const result = summary({ ...finish, schemaVersion: 1, events });
    for (const [i, c] of cases.entries())
      await db.query(
        "update execution_cases set status=$2,finished_at=now() where id=$1",
        [c.id, finish.cases[i]],
      );
    await db.query(
      "update executions set status=$2,finished_at=now(),summary=$3 where id=$1",
      [id, finish.status, { ...result, cases: finish.cases }],
    );
  }
  return { cursor: last };
}
