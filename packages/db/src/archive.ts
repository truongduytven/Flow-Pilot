import { z } from "zod";
import { type DB, rows, one } from "./client";
import { createProject, addEnv, envData, save } from "./workspace";
import {
  graph,
  environment,
  origin,
  publicOnly,
  testCase,
  methods,
  obj,
} from "../../contracts";
const title = z.string().min(1).max(120);
export const backup = z.object({
  schemaVersion: z.literal(1),
  kind: z.literal("flowpilot-workspace"),
  projects: z
    .array(
      z.object({
        name: title,
        workflows: z.array(graph).max(100),
        envs: z.array(environment).max(40),
        datasets: z
          .array(z.object({ name: title, cases: z.array(testCase).max(500) }))
          .max(50),
        library: z
          .array(
            z.object({
              key: z.string().max(300),
              method: z.enum(methods),
              path: z.string().max(500),
              sample: obj,
              scenarios: z.array(obj).max(50),
            }),
          )
          .max(150),
      }),
    )
    .min(1)
    .max(50),
});
export async function archive(db: DB, workspace: string) {
  const projects = await rows(
    db,
    "select id,name from projects where workspace_id=$1 and archived_at is null order by created_at",
    workspace,
  );
  const out = [];
  for (const { id, name } of projects) {
    const workflows = (
      await rows(
        db,
        "select draft_graph from workflows where project_id=$1 and archived_at is null",
        id,
      )
    ).map((r) => r.draft_graph);
    const envs = (
      await rows(
        db,
        "select * from environments where project_id=$1 and archived_at is null and kind<>'fixture'",
        id,
      )
    ).map(envData);
    const library = (
      await rows(
        db,
        "select template from request_templates where project_id=$1",
        id,
      )
    ).map((i) => i.template);
    const datasets = await rows(
      db,
      `select d.name,jsonb_agg(jsonb_build_object('label',r.label,'input',r.input,'expected',r.expected) order by r.row_no) as cases from datasets d join dataset_rows r on r.dataset_id=d.id where d.project_id=$1 group by d.id`,
      id,
    );
    out.push({ name, workflows, envs, library, datasets });
  }
  return backup.parse(
    publicOnly({
      schemaVersion: 1,
      kind: "flowpilot-workspace",
      projects: out,
    }),
  );
}
export async function importArchive(
  db: DB,
  w: string,
  raw: unknown,
  base: string,
) {
  const data = backup.parse(publicOnly(raw));
  const ids: string[] = [];
  for (const item of data.projects) {
    const p = await createProject(db, w, item.name, base);
    ids.push(p);
    for (const env of item.envs) {
      origin(env.base);
      if (env.kind !== "fixture") await addEnv(db, p, env);
    }
    for (const g of item.workflows) await save(db, p, g);
    for (const t of item.library)
      await db.query(
        "insert into request_templates(project_id,source_key,method,path,template,scenario_metadata) values($1,$2,$3,$4,$5,$6)",
        [p, t.key, t.method, t.path, t, JSON.stringify(t.scenarios)],
      );
    for (const d of item.datasets) {
      const row = await one(
        db,
        "insert into datasets(project_id,name) values($1,$2) returning id",
        p,
        d.name,
      );
      for (const [i, c] of d.cases.entries())
        await db.query(
          "insert into dataset_rows(dataset_id,row_no,label,input,expected) values($1,$2,$3,$4,$5)",
          [row.id, i + 1, c.label, c.input, c.expected],
        );
    }
  }
  return { ids };
}
