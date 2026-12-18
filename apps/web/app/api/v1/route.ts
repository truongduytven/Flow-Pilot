import { updateDraft } from "../../../../../packages/db/src/draft";
import { workerReady } from "./worker";
import { archive, importArchive } from "../../../../../packages/db/src/archive";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CronExpressionParser } from "cron-parser";
import {
  transaction,
  rows,
  one,
  hash,
} from "../../../../../packages/db/src/client";
import {
  session,
  project,
  quota,
  state,
  save,
  createProject,
  addEnv,
  envData,
} from "../../../../../packages/db/src/workspace";
import {
  Fault,
  requireRow,
  append,
  freeze,
  createExecution,
  requireWorkflow,
} from "../../../../../packages/db/src/execution";
import { compile } from "../../../../../packages/engine/compile";
import {
  graph,
  environment,
  origin,
  publicOnly,
  event,
  report,
  testCase,
  obj,
  methods,
} from "../../../../../packages/contracts";
export const runtime = "nodejs";
const id = z.uuid(),
  name = z.string().trim().min(1).max(120),
  num = z.int().nonnegative();
const body = z.object({ action: z.string(), p: id.optional() }).passthrough();
const item = z.object({
  key: z.string().max(300),
  method: z.enum(methods),
  path: z.string().max(500),
  sample: obj,
  scenarios: z.array(obj).max(50),
});
export async function POST(req: NextRequest) {
  const host = (process.env.APP_ORIGIN || req.nextUrl.origin)
    .trim()
    .replace(/\/$/, "");
  if (
    !/^https?:\/\//.test(host) ||
    req.headers.get("origin") !== host ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return NextResponse.json({ error: "ORIGIN" }, { status: 403 });
  try {
    const reader = req.body?.getReader(),
      decoder = new TextDecoder();
    let text = "",
      size = 0;
    while (reader) {
      const c = await reader.read();
      if (c.done) break;
      size += c.value.length;
      if (size > 1000000) throw new Fault("Quá dung lượng", 413);
      text += decoder.decode(c.value, { stream: true });
    }
    const b = body.parse(JSON.parse(text + decoder.decode())),
      a = b.action,
      base = host + "/fixtures/mock/insurance/dev";
    let cookie = "";
    const result = await transaction(async (db) => {
      if (a === "init")
        await quota(
          db,
          "init:" + hash(req.headers.get("x-real-ip") || "local"),
          100,
        );
      const s = await session(
        db,
        req.cookies.get("fp")?.value || "",
        a === "init",
        base,
      );
      cookie = s.token || "";
      await quota(db, s.id, 300);
      if (a === "init" || a === "list") return state(db, s.id, b.p);
      if (a === "backup") return archive(db, s.id);
      if (a === "importBackup") return importArchive(db, s.id, b.backup, base);
      if (a === "project")
        return { id: await createProject(db, s.id, name.parse(b.name), base) };
      const p = id.parse(b.p);
      await project(db, s.id, p);
      const w = () => id.parse(b.w),
        e = () => id.parse(b.e),
        runId = () => id.parse(b.run);
      const envRow = async () =>
        requireRow(
          await one(
            db,
            "select * from environments where project_id=$1 and id=$2 and archived_at is null",
            p,
            e(),
          ),
        );
      const envOf = (x: unknown) => {
        const env = environment.parse(publicOnly(x));
        origin(env.base);
        if (env.kind === "fixture" && env.base !== base)
          throw new Fault("Sai địa chỉ mẫu");
        return env;
      };
      switch (a) {
        case "rename":
          await db.query("update projects set name=$1 where id=$2", [
            name.parse(b.name),
            p,
          ]);
          return {};
        case "archiveProject":
          await db.query("update projects set archived_at=now() where id=$1", [
            p,
          ]);
          return {};
        case "updateEnvironment":
        case "environment": {
          const partial = a === "updateEnvironment";
          const env = partial
            ? envOf({
                ...envData(await envRow()),
                ...z
                  .partialRecord(environment.keyof(), z.unknown())
                  .parse(b.fields),
              })
            : envOf(b.env);
          if (b.e) {
            const { name, base, kind, ...settings } = env;
            const updated = await one(
              db,
              "update environments set name=$3,base_url=$4,kind=$5,public_vars=$6,secret_names=$7,revision=revision+1 where project_id=$1 and id=$2 and kind<>'fixture' and archived_at is null and ($8::int is null or revision=$8) returning *",
              p,
              e(),
              name,
              base,
              kind,
              settings,
              JSON.stringify(settings.mockKey ? ["MOCK_KEY"] : []),
              partial ? num.parse(b.revision) : null,
            );
            if (partial) {
              if (!updated) throw new Fault("Môi trường đã thay đổi", 409);
              return { id: updated.id, revision: updated.revision };
            }
            return requireRow(updated);
          }
          return addEnv(db, p, env);
        }
        case "archiveEnv":
          await db.query(
            "update environments set archived_at=now() where id=$1 and project_id=$2 and kind<>'fixture'",
            [e(), p],
          );
          return {};
        case "open":
          return requireWorkflow(db, p, w());
        case "archive":
          await db.query(
            "update workflows set archived_at=now() where project_id=$1 and id=$2",
            [p, w()],
          );
          return {};
        case "updateDraft":
          return updateDraft(db, p, w(), num.parse(b.revision), b.changes);
        case "save":
          return save(
            db,
            p,
            graph.parse(publicOnly(b.graph)),
            b.w ? w() : undefined,
            b.w ? num.parse(b.revision) : undefined,
          );
        case "versions":
          return {
            items: await rows(
              db,
              "select id,version_no,created_at,label,graph_hash from workflow_versions where project_id=$1 and workflow_id=$2 order by version_no desc",
              p,
              w(),
            ),
          };
        case "restore":
        case "version": {
          const v = requireRow(
            await one(
              db,
              "select * from workflow_versions where project_id=$1 and workflow_id=$2 and id=$3",
              p,
              w(),
              id.parse(b.v),
            ),
          );
          return a === "restore"
            ? save(db, p, v.graph, w(), num.parse(b.revision))
            : v;
        }
        case "freezeDraft": {
          const v = await freeze(db, p, w(), num.parse(b.revision));
          return { id: v.id, version_no: v.version_no };
        }
        case "validate":
        case "freeze":
        case "run": {
          const env = await envRow(),
            g = graph.parse(publicOnly(b.graph)),
            settings = envData(env);
          if (a !== "freeze") compile(g, settings);
          if (a === "validate") return { valid: true };
          const v = await freeze(
            db,
            p,
            w(),
            g,
            b.label ? name.parse(b.label) : "",
          );
          if (a === "freeze") return v;
          await quota(db, "run:" + s.id, 20);
          if (
            !g.cases.some((c) => c.enabled) ||
            JSON.stringify(settings).length + JSON.stringify(g).length > 750000
          )
            throw new Fault("Kiểm tra số ca và dung lượng");
          return createExecution(
            db,
            v,
            env,
            settings,
            id.parse(b.key),
            b.parent ? id.parse(b.parent) : undefined,
          );
        }
        case "batch":
        case "finish":
          return append(
            db,
            p,
            runId(),
            z.array(event).max(100).parse(b.events),
            a === "finish"
              ? report
                  .pick({ cases: true, status: true, duration: true })
                  .parse(b)
              : undefined,
          );
        case "heartbeat":
        case "cancel": {
          const status =
            a === "cancel" ? "cancelled" : b.paused ? "paused" : "running";
          return requireRow(
            await one(
              db,
              "update executions set heartbeat_at=now(),status=$3,finished_at=case when $3='cancelled' then now() end where project_id=$1 and id=$2 and runner_kind='browser' and finished_at is null returning id",
              p,
              runId(),
              status,
            ),
          );
        }
        case "history": {
          await db.query(
            "update executions set status='interrupted',finished_at=now() where project_id=$1 and runner_kind='browser' and finished_at is null and heartbeat_at<now()-interval '2 minutes'",
            [p],
          );
          return {
            items: await rows(
              db,
              `select r.id,r.started_at,r.status,r.summary,v.version_no from executions r join workflow_versions v on v.id=r.workflow_version_id where r.project_id=$1 and v.workflow_id=$2 and ($3::uuid is null or (r.started_at,r.id)<(select started_at,id from executions where project_id=$1 and id=$3)) order by started_at desc,r.id desc limit 30`,
              p,
              w(),
              b.cursor ? id.parse(b.cursor) : null,
            ),
          };
        }
        case "replay": {
          const run = requireRow(
            await one(
              db,
              "select * from executions where project_id=$1 and id=$2",
              p,
              runId(),
            ),
          );
          return {
            run,
            events: (
              await rows(
                db,
                "select payload_safe from execution_events where execution_id=$1 and seq>$2 order by seq limit 5000",
                run.id,
                num.parse(b.cursor || 0),
              )
            ).map((r) => r.payload_safe),
          };
        }
        case "dataset": {
          const cases = z.array(testCase).max(500).parse(publicOnly(b.cases));
          const d = await one(
            db,
            "insert into datasets(project_id,name,columns) values($1,$2,$3) returning id",
            p,
            name.parse(b.name),
            JSON.stringify(Object.keys(cases[0]?.input || {})),
          );
          for (const [i, c] of cases.entries())
            await db.query(
              "insert into dataset_rows(dataset_id,row_no,label,input,expected) values($1,$2,$3,$4,$5)",
              [d.id, i + 1, c.label, c.input, c.expected],
            );
          return d;
        }
        case "datasetRows":
          return {
            items: await rows(
              db,
              "select label,input,expected from dataset_rows r join datasets d on d.id=r.dataset_id where d.project_id=$1 and d.id=$2 order by row_no",
              p,
              id.parse(b.dataset),
            ),
          };
        case "preview":
        case "integrate": {
          const items = z
              .array(item)
              .min(1)
              .max(150)
              .parse(publicOnly(b.items)),
            source = name.parse(b.source),
            digest = hash(items);
          if (new Set(items.map((i) => i.key)).size !== items.length)
            throw new Fault("Trùng endpoint. Chọn lại nguồn.");
          const old = await one(
            db,
            "select * from integrations where project_id=$1 and provider='file' and origin=$2 for update",
            p,
            source,
          );
          if (a === "preview")
            return { hash: digest, previous: old?.source_hash || "" };
          if (b.hash !== digest || b.previous !== (old?.source_hash || ""))
            throw new Fault("Nguồn đã thay đổi", 409);
          await envRow();
          const integration = await one(
            db,
            `insert into integrations(project_id,environment_id,provider,origin,source_version,source_hash) values($1,$2,'file',$3,1,$4) on conflict(project_id,provider,origin) do update set source_hash=excluded.source_hash,synced_at=now() returning id`,
            p,
            e(),
            source,
            digest,
          );
          await db.query(
            "delete from request_templates where project_id=$1 and (integration_id=$2 or (integration_id is null and starts_with(source_key,$3)))",
            [p, integration.id, source + "/"],
          );
          for (const i of items)
            await db.query(
              "insert into request_templates(project_id,integration_id,source_key,method,path,template,scenario_metadata) values($1,$2,$3,$4,$5,$6,$7)",
              [
                p,
                integration.id,
                i.key,
                i.method,
                i.path,
                i,
                JSON.stringify(i.scenarios),
              ],
            );
          return integration;
        }
        case "schedule":
        case "toggle": {
          const v = id.parse(b.v);
          if (
            process.env.WORKER_ENABLED !== "true" ||
            !process.env.WORKER_VERSIONS?.split(",").includes(v)
          )
            throw new Fault("Worker chưa được duyệt", 403);
          if (a === "toggle")
            return requireRow(
              await one(
                db,
                "update schedules set enabled=not enabled where project_id=$1 and workflow_version_id=$2 and id=$3 returning *",
                p,
                v,
                id.parse(b.schedule),
              ),
            );
          const cron = name.parse(b.cron),
            tz = name.parse(b.timezone);
          const due = CronExpressionParser.parse(cron, { tz }).next().toDate();
          return one(
            db,
            "insert into schedules(project_id,workflow_version_id,environment_id,cron,timezone,enabled,next_run_at) values($1,$2,$3,$4,$5,true,$6) returning *",
            p,
            v,
            e(),
            cron,
            tz,
            due,
          );
        }
        default:
          throw new Fault("Lệnh không hợp lệ");
      }
    });
    const payload = obj.parse(result);
    if (a === "init" || a === "list") payload.worker = await workerReady();
    const res = NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
    if (cookie)
      res.cookies.set("fp", cookie, {
        httpOnly: true,
        secure: host.startsWith("https:"),
        sameSite: "lax",
        path: "/",
        maxAge: 90 * 86400,
      });
    return res;
  } catch (e: any) {
    const status =
      e instanceof Fault ? e.status : e.code === "23505" ? 409 : 400;
    return NextResponse.json(
      {
        error:
          e instanceof Fault
            ? e.message
            : e instanceof z.ZodError
              ? "Dữ liệu không hợp lệ · " + e.issues[0]?.path.join(".")
              : e.code
                ? "Lỗi dữ liệu hoặc kết nối"
                : String(e.message).slice(0, 160),
        code: "FP_" + status,
      },
      { status },
    );
  }
}
