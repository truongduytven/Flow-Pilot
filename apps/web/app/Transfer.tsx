import { changedFields } from "../../../packages/contracts/updates";
import { useState } from "react";
import {
  bundle,
  graph,
  environment,
  fixture,
  publicOnly,
  report,
  type Dict,
  type Env,
  type Graph,
  type Report,
} from "../../../packages/contracts";
import {
  collection,
  template,
  exportCollection,
  sync,
} from "../../../packages/contracts/transfer";
import { diff, format } from "../../../packages/engine/report";
import { addNode } from "./Canvas";
import { dataset } from "./files";
import { download, pretty, useEditor } from "./store";
import { Json } from "./Inspector";
type Props = {
  call: (a: string, b?: Dict) => Promise<Dict>;
  env: Env;
  info: Dict;
  result?: Report;
  loadReport: (r: Report) => void;
  create: (g: Graph) => Promise<void>;
  refresh: () => void;
  close: () => void;
  error: (e: any) => void;
};
export function Transfer({
  call,
  env,
  info,
  result,
  loadReport,
  create,
  refresh,
  close,
  error,
}: Props) {
  const { g, edit } = useEditor(),
    [preview, show] = useState<Dict>(),
    [raw, text] = useState(""),
    [index, pick] = useState(0),
    [checked, choose] = useState<number[]>([]);
  const [keep, save] = useState(false);
  async function parseFile(file: File) {
    try {
      if (file.size > 800000) throw Error("File vượt 800 KB");
      if (/\.(xlsx|csv)$/i.test(file.name)) {
        show({ cases: await dataset(file) });
        return;
      }
      const s = await file.text();
      text(s);
      if (file.name.endsWith(".json")) {
        const x = JSON.parse(s);
        if (Array.isArray(x)) {
          show({ cases: await dataset(file) });
          return;
        }
        if (x.kind === "flowpilot-workspace") {
          show({ backup: publicOnly(x) });
          return;
        }
        if (x.graph) {
          show({ pack: bundle.parse(publicOnly(x)) });
          return;
        }
        if (x.nodes) {
          show({
            pack: { graph: graph.parse(publicOnly(x)), environments: {} },
          });
          return;
        }
        if (x.events) {
          show({ result: report.parse(x) });
          return;
        }
      }
      await read(s);
    } catch (e) {
      error(e);
    }
  }
  async function read(s: string, envId?: string) {
    try {
      const data = collection(s, envId),
        p = await call("preview", data);
      const prev = info.library
        .filter((i: Dict) => i.source_key.startsWith(data.source + "/"))
        .map((i: Dict) => i.template);
      show({ ...data, ...p, diff: diff(prev, data.items), envId });
      pick(0);
      choose(data.items.map((_, i) => i));
    } catch (e) {
      error(e);
    }
  }
  async function commit() {
    try {
      if (!preview) return;
      if (preview.backup) {
        await call("importBackup", { backup: preview.backup });
      } else if (preview.pack) {
        for (const v of Object.values<Env>(preview.pack.environments))
          if (v.kind !== "fixture")
            await call("environment", { env: v, e: undefined });
        await create(preview.pack.graph);
      } else if (preview.result) loadReport(preview.result);
      else if (preview.cases) {
        if (keep)
          await call("dataset", {
            cases: preview.cases,
            name: "Dataset " + new Date().toLocaleString("vi"),
          });
        edit({ cases: preview.cases });
      } else {
        await call("integrate", {
          items: preview.items,
          source: preview.source,
          hash: preview.hash,
          previous: preview.previous,
        });
        edit({ nodes: sync(g, preview.items, preview.source) });
        preview.items.forEach((i: any, j: number) => {
          if (
            checked.includes(j) &&
            !g.nodes.some((n) => n.config.sourceKey === i.key)
          )
            addNode(
              preview.source.startsWith("mock/") ? "mockforge" : "http",
              template(i),
            );
        });
      }
      refresh();
      close();
    } catch (e) {
      error(e);
    }
  }
  return (
    <>
      <h4>Nhập hoặc đồng bộ từ file</h4>
      <p>
        FlowPilot, MockForge, OpenAPI, Postman, Bruno, báo cáo JSON hoặc dataset
        CSV, JSON, XLSX. Chỉ nhập dữ liệu giả.
      </p>
      <input
        type="file"
        accept=".json,.yaml,.yml,.bru,.csv,.xlsx"
        onChange={(e) => {
          if (e.target.files?.[0]) void parseFile(e.target.files[0]);
        }}
      />
      {preview && (
        <>
          {preview.items ? (
            <>
              <b>{preview.source}</b>
              <p>{preview.notes.join(" ")}</p>
              {!!preview.envs.length && (
                <select onChange={(e) => read(raw, e.target.value)}>
                  {preview.envs.map((v: Dict) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              )}
              {preview.items.map((i: Dict, j: number) => (
                <div key={i.key} className="row">
                  <input
                    type="checkbox"
                    checked={checked.includes(j)}
                    onChange={() =>
                      choose(
                        checked.includes(j)
                          ? checked.filter((k) => k !== j)
                          : [...checked, j],
                      )
                    }
                  />
                  <button onClick={() => pick(j)}>
                    {i.method} {i.path}
                  </button>
                </div>
              ))}
              <pre>{pretty(preview.items[index])}</pre>
              <h4>Thay đổi</h4>
              <pre>{preview.diff.join("\n") || "Không có thay đổi"}</pre>
              <p>
                Đồng bộ toàn bộ thư viện và thêm các bước đã chọn. Template phản
                hồi chỉ dùng xem trước.
              </p>
            </>
          ) : preview.cases ? (
            <>
              <b>{preview.cases.length} hàng</b>
              <pre>{pretty(preview.cases.slice(0, 3))}</pre>
              <label>
                <input
                  type="checkbox"
                  checked={keep}
                  onChange={(e) => save(e.target.checked)}
                />{" "}
                Lưu dataset mẫu riêng
              </label>
            </>
          ) : (
            <pre>{pretty(preview).slice(0, 1500)}</pre>
          )}
          <button className="primary" onClick={commit}>
            Xác nhận nhập
          </button>
        </>
      )}
      {info.datasets.map((d: Dict) => (
        <button
          key={d.id}
          onClick={async () => {
            const { items } = await call("datasetRows", { dataset: d.id });
            show({
              cases: items.map((r: Dict) => ({
                ...r,
                enabled: true,
                scenario: "",
              })),
            });
          }}
        >
          {d.name}
        </button>
      ))}
      <h4>Sao lưu</h4>
      <button
        className="outline"
        onClick={async () => {
          try {
            download("workspace.json", pretty(await call("backup")));
          } catch (e) {
            error(e);
          }
        }}
      >
        Tải cấu hình đã lưu của workspace
      </button>
      <p>
        Bản sao gồm các nháp đã lưu, môi trường, thư viện và dataset. Khi nhập,
        mỗi dự án thành một bản độc lập. Lịch chạy và webhook cần duyệt lại.
      </p>
      <h4>Xuất workflow</h4>
      <div className="row wrap">
        <button
          className="outline"
          onClick={() => {
            try {
              const environments = Object.fromEntries(
                info.envs.map((v: Env, i: number) => [
                  v === env ? "mock" : "env" + i,
                  v.kind === "fixture" ? fixture : v,
                ]),
              );
              download(
                "workflow.flowpilot.json",
                pretty(
                  bundle.parse(
                    publicOnly({ schemaVersion: 1, graph: g, environments }),
                  ),
                ),
              );
            } catch (e) {
              error(e);
            }
          }}
        >
          FlowPilot JSON
        </button>
        {[false, true].map((b) => (
          <button
            key={String(b)}
            className="outline"
            onClick={() =>
              download(
                b ? "requests.bru" : "postman.json",
                exportCollection(g, env.base, b),
              )
            }
          >
            {b ? "Bruno" : "Postman"}
          </button>
        ))}
      </div>
      <p>
        Postman và Bruno chỉ xuất method, URL, body. Dùng JSON FlowPilot với CLI
        để giữ logic và các ca.
      </p>
      {result && (
        <>
          <h4>Xuất báo cáo</h4>
          <div className="row wrap">
            {["json", "csv", "html", "junit"].map((k) => (
              <button
                className="outline"
                key={k}
                onClick={() =>
                  download(
                    "report." + (k === "junit" ? "xml" : k),
                    format(result, k),
                  )
                }
              >
                {k.toUpperCase()}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
export function Environment({
  call,
  env,
  done,
  secrets,
  error,
}: {
  call: Props["call"];
  env: Env & { id?: string; revision?: number };
  done: (id: string, item?: Dict) => void;
  secrets: Dict;
  error: Props["error"];
}) {
  const [draft, set] = useState<Env>(
    env.kind === "fixture"
      ? { ...fixture, kind: "mock", name: "MockForge", base: "" }
      : env,
  );
  const [path, change] = useState("/health"),
    [status, msg] = useState(""),
    [key, pick] = useState("MOCK_KEY");
  const patch = (d: Partial<Env>) => set({ ...draft, ...d });
  const save = async (update = false) => {
    try {
      const data = environment.parse(publicOnly(draft));
      const fields = changedFields(env, data);
      if (update && !Object.keys(fields).length) return done(env.id!, env);
      const r = update
        ? await call("updateEnvironment", { fields, revision: env.revision })
        : await call("environment", { env: data, e: undefined });
      done(r.id, { ...data, id: r.id, revision: r.revision });
    } catch (e) {
      error(e);
    }
  };
  return (
    <>
      <p>Đích hiện tại · {env.base}</p>
      <div className="row">
        <label>
          Tên
          <input
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <label>
          Loại
          <select
            value={draft.kind}
            onChange={(e) => patch({ kind: e.target.value as Env["kind"] })}
          >
            <option value="mock">MockForge</option>
            <option value="dev">DEV</option>
            <option value="uat">UAT</option>
          </select>
        </label>
      </div>
      <label>
        Base URL
        <input
          value={draft.base}
          placeholder="https://mock.example.com/mock/insurance/dev"
          onChange={(e) => patch({ base: e.target.value })}
        />
      </label>
      {draft.kind === "mock" ? (
        <>
          <p>
            Workspace dùng chung. Chỉ gửi dữ liệu giả. Cần route /claims và bật
            override để dùng slug. Header yêu cầu không chứng minh rule đã khớp.
          </p>
          <label>
            <input
              type="checkbox"
              checked={draft.mockKey}
              onChange={(e) => patch({ mockKey: e.target.checked })}
            />{" "}
            Gửi X-Mock-Key
          </label>
        </>
      ) : (
        <p>Sẽ bỏ cả hai header MockForge.</p>
      )}
      <h4>Biến công khai</h4>
      <Json value={draft.vars} set={(vars) => patch({ vars })} />
      <h4>Secret tạm thời · chỉ ở tab này</h4>
      <div className="row">
        <input value={key} onChange={(e) => pick(e.target.value)} />
        <input
          key={key}
          type="password"
          autoComplete="off"
          placeholder="Giá trị"
          onChange={(e) => {
            if (/^\w+$/.test(key) && key !== "__proto__")
              secrets[draft.base + "#" + key] = e.target.value;
          }}
        />
      </div>
      <div className="row">
        <input value={path} onChange={(e) => change(e.target.value)} />
        <button
          className="outline"
          onClick={async () => {
            try {
              const u = new URL(draft.base.replace(/\/$/, "") + path);
              if (
                !path.startsWith("/") ||
                u.origin !== new URL(draft.base).origin ||
                !/^https?:$/.test(u.protocol)
              )
                throw Error();
              const r = await fetch(u, {
                credentials: "omit",
                redirect: "error",
                referrerPolicy: "no-referrer",
              });
              msg("HTTP " + r.status);
            } catch {
              msg("Kiểm tra URL, Network, CORS hoặc dùng CLI");
            }
          }}
        >
          Thử GET
        </button>
      </div>
      {status}
      <div className="row">
        <button className="primary" onClick={() => save()}>
          Thêm môi trường
        </button>
        {env.kind !== "fixture" && (
          <>
            <button className="outline" onClick={() => save(true)}>
              Cập nhật
            </button>
            <button
              onClick={async () => {
                await call("archiveEnv");
                done("");
              }}
            >
              Lưu trữ
            </button>
          </>
        )}
      </div>
    </>
  );
}
