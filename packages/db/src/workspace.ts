import { type DB, one, rows, hash } from "./client";
import { fixture, environment, type Env, type Graph } from "../../contracts";
import { Fault, requireRow } from "./execution";
import { randomBytes, randomUUID } from "node:crypto";
export async function quota(db: DB, key: string, limit: number) {
  const q = await one(
    db,
    `insert into usage_counters values ($1,date_trunc('minute',now()),1,now()+interval '2 hours') on conflict(scope_key,bucket_start) do update set count=usage_counters.count+1 returning count`,
    key,
  );
  if (q.count > limit) throw new Fault("Thử lại sau một phút", 429);
}
export async function createProject(
  db: DB,
  w: string,
  name: string,
  base: string,
) {
  const p = await one(
    db,
    "insert into projects(workspace_id,name,slug) values($1,$2,$3) returning id",
    w,
    name,
    randomUUID(),
  );
  await addEnv(db, p.id, { ...fixture, base });
  return p.id as string;
}
export function envData(e: any): Env {
  return environment.parse({
    name: e.name,
    base: e.base_url,
    kind: e.kind,
    ...e.public_vars,
  });
}
export async function addEnv(db: DB, p: string, env: Env) {
  const { name, kind, base, ...vars } = env;
  return one(
    db,
    "insert into environments(project_id,name,slug,kind,base_url,public_vars,secret_names) values($1,$2,$3,$4,$5,$6,$7) returning *",
    p,
    name,
    randomUUID(),
    kind,
    base,
    vars,
    JSON.stringify(vars.mockKey ? ["MOCK_KEY"] : []),
  );
}
export async function session(
  db: DB,
  token: string,
  init: boolean,
  base: string,
) {
  const s = await one(
    db,
    `update workspace_sessions set last_seen_at=now() where token_digest=$1 and revoked_at is null and expires_at>now() returning workspace_id`,
    hash(token),
  );
  if (s) return { id: s.workspace_id as string };
  if (!init) throw new Fault("Phiên hết hạn", 401);
  const w = await one(
    db,
    "insert into workspaces(name) values('Không gian riêng') returning id",
  );
  token = randomBytes(32).toString("hex");
  await db.query(
    "insert into workspace_sessions(workspace_id,token_digest,expires_at) values($1,$2,now()+interval '90 days')",
    [w.id, hash(token)],
  );
  await createProject(db, w.id, "Dự án của tôi", base);
  return { id: w.id as string, token };
}
export async function project(db: DB, w: string, p: string) {
  return requireRow(
    await one(
      db,
      "select * from projects where workspace_id=$1 and id=$2 and archived_at is null",
      w,
      p,
    ),
  );
}
export async function state(db: DB, w: string, p?: string) {
  const projects = await rows(
    db,
    "select * from projects where workspace_id=$1 and archived_at is null order by created_at",
    w,
  );
  p = p || projects[0]?.id;
  if (!p) return { projects };
  await project(db, w, p);
  const workflows = await rows(
    db,
    "select id,name,draft_revision,updated_at from workflows where project_id=$1 and archived_at is null order by updated_at desc",
    p,
  );
  const envs = await rows(
    db,
    "select * from environments where project_id=$1 and archived_at is null order by id",
    p,
  );
  const integrations = await rows(
    db,
    "select id,origin,source_hash from integrations where project_id=$1",
    p,
  );
  const library = await rows(
    db,
    "select source_key,template,scenario_metadata,integration_id from request_templates where project_id=$1",
    p,
  );
  const schedules = await rows(
    db,
    `select s.*, v.workflow_id from schedules s
     join workflow_versions v on v.id=s.workflow_version_id
     join workflows w on w.id=v.workflow_id
     where s.project_id=$1 and w.archived_at is null`,
    p,
  );
  const jobs = await rows(
    db,
    "select state,attempts,execution_id from runner_jobs where project_id=$1 order by available_at desc limit 30",
    p,
  );
  const datasets = await rows(
    db,
    "select id,name from datasets where project_id=$1",
    p,
  );
  return {
    projects,
    p,
    workflows,
    envs: envs.map((e) => ({ id: e.id, revision: e.revision, ...envData(e) })),
    integrations,
    library,
    schedules,
    jobs,
    datasets,
  };
}
export async function archiveWorkflow(
  db: DB,
  p: string,
  id: string,
  revision?: number,
) {
  const archived = await one(
    db,
    `update workflows set archived_at=now()
     where project_id=$1 and id=$2 and archived_at is null
       and ($3::int is null or draft_revision=$3)
     returning id`,
    p,
    id,
    revision,
  );
  if (!archived)
    throw new Fault(
      "Workflow đã thay đổi hoặc đã bị xóa. Hãy tải lại danh sách.",
      409,
    );
  // Webhook configuration is read-only for flowpilot_runtime. The worker
  // checks whether the workflow is archived before accepting a webhook.
  await db.query(
    `update schedules set enabled=false where project_id=$1 and enabled
     and workflow_version_id in
       (select id from workflow_versions where project_id=$1 and workflow_id=$2)`,
    [p, id],
  );
  return archived;
}
export async function save(
  db: DB,
  p: string,
  g: Graph,
  id?: string,
  rev?: number,
) {
  if (!id)
    return one(
      db,
      "insert into workflows(project_id,name,slug,draft_graph) values($1,$2,$3,$4) returning *",
      p,
      g.name,
      randomUUID(),
      g,
    );
  const row = await one(
    db,
    "update workflows set name=$1,draft_graph=$2,draft_revision=draft_revision+1,updated_at=now() where id=$3 and project_id=$4 and draft_revision=$5 and archived_at is null returning *",
    g.name,
    g,
    id,
    p,
    rev,
  );
  if (!row)
    throw new Fault(
      "Bản nháp đã thay đổi ở tab khác. Lưu bản sao để giữ chỉnh sửa.",
      409,
    );
  return row;
}
