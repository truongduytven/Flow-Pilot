import { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import { json } from "@codemirror/lang-json";
import { X, PauseCircle, Play, Copy, CaretRight } from "@phosphor-icons/react";
import {
  type Dict,
  type Detail,
  methods,
  ports,
  isHttp,
} from "../../../packages/contracts";
import { snippets } from "../../../packages/contracts/transfer";
import { resolve, mapping } from "../../../packages/engine";
import { pretty, uid, useEditor } from "./store";
import { label, icon } from "./Canvas";
const Editor = dynamic(() => import("@uiw/react-codemirror"), { ssr: false });
export function Json({
  value,
  set,
  height = "180px",
}: {
  value: any;
  set: (v: any) => void;
  height?: string;
}) {
  const [s, change] = useState(pretty(value)),
    [error, err] = useState("");
  useEffect(() => {
    try {
      if (pretty(JSON.parse(s)) !== pretty(value)) change(pretty(value));
    } catch {}
  }, [value]);
  return (
    <div className="code">
      <Editor
        value={s}
        theme={
          typeof document !== "undefined" &&
          document.documentElement.dataset.theme === "dark"
            ? "dark"
            : "light"
        }
        extensions={[json()]}
        maxHeight={height}
        basicSetup={{ foldGutter: false, lineNumbers: false }}
        onChange={(v) => {
          change(v);
          try {
            const data = JSON.parse(v);
            set(data);
            err("");
          } catch {
            err("JSON chưa hợp lệ");
          }
        }}
      />
      {error && <span className="red">{error}</span>}
    </div>
  );
}
function fields(x: any, pre = "", depth = 0): string[] {
  if (!x || typeof x !== "object" || depth > 6) return [];
  return Object.keys(x)
    .slice(0, 50)
    .flatMap((k) => [pre + k, ...fields(x[k], pre + k + ".", depth + 1)])
    .slice(0, 100);
}
function Mapper({
  source,
  rules,
  set,
}: {
  source: any;
  rules: Dict[];
  set: (r: Dict[]) => void;
}) {
  const [from, pick] = useState(""),
    [to, dest] = useState(""),
    [op, convert] = useState("copy");
  const current = { from, to, op };
  const preview = (r: Dict) => {
    try {
      return pretty(mapping(source, [r]));
    } catch (e: any) {
      return e.message;
    }
  };
  return (
    <div className="stack">
      <h4>Ánh xạ JSON</h4>
      <div className="split">
        <div>
          <b>Nguồn</b>
          {fields(Array.isArray(source) ? source[0] : source).map((k) => (
            <button
              draggable
              key={k}
              onDragStart={(e) => e.dataTransfer.setData("field", k)}
              onClick={() => pick(k)}
              className={"full ell " + (from === k ? "sel" : "")}
            >
              {k}
            </button>
          ))}
        </div>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => pick(e.dataTransfer.getData("field"))}
        >
          <b>Đích</b>
          {rules.map((r, i) => (
            <div key={i}>
              <button onClick={() => set(rules.filter((x) => x !== r))}>
                <X />
                {r.to}
              </button>
              <pre>{preview(r)}</pre>
            </div>
          ))}
          <input
            placeholder="customer.name"
            value={to}
            onChange={(e) => dest(e.target.value)}
          />
        </div>
      </div>
      <input
        placeholder="Trường nguồn"
        value={from}
        onChange={(e) => pick(e.target.value)}
      />
      <div className="row">
        <select value={op} onChange={(e) => convert(e.target.value)}>
          {["copy", "number", "string", "boolean", "trim", "date"].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <button
          className="outline"
          disabled={!from || !to}
          onClick={() => set([...rules, current])}
        >
          Gán
        </button>
      </div>
      {from && to && <pre>{preview(current)}</pre>}
    </div>
  );
}
export function Inspector({
  tab,
  onTab,
  close,
  detail,
  base,
  run,
  disabled,
}: {
  tab: number;
  onTab: (i: number) => void;
  close: () => void;
  detail?: Detail;
  base: string;
  run: (key: string) => void;
  disabled: boolean;
}) {
  const { g, selected, patch, edit } = useEditor(),
    n = g.nodes.find((n) => n.id === selected);
  const [raw, toggle] = useState(false);
  if (!n)
    return (
      <aside className="inspector stack">
        <h3>Workflow</h3>
        <label>
          Tên workflow
          <input
            value={g.name}
            onChange={(e) => edit({ name: e.target.value })}
          />
        </label>
        <p>Chọn một bước để xem cấu hình và kết quả.</p>
        <button onClick={close}>Đóng</button>
      </aside>
    );
  const c = n.config,
    I = icon(n.type);
  const update = (p: Dict) => patch(n.id, { config: { ...c, ...p } });
  const context = detail?.context || { input: g.cases[0]?.input };
  let source: any;
  try {
    source = resolve(c.source, context);
  } catch {
    source = {};
  }
  const connect = (p: string, id: string) => {
    const edges = g.edges.filter((e) => e.source !== n.id || e.port !== p);
    if (id) edges.push({ source: n.id, port: p, target: id, id: uid() });
    edit({ edges });
  };
  return (
    <aside className="inspector">
      <div className="section row">
        <span className={"tile " + n.type}>
          <I weight="duotone" />
        </span>
        <b className="ell" title={label(n)}>
          {label(n)}
        </b>
        <span className="spacer" />
        <button
          title="Chép tên"
          onClick={() => navigator.clipboard.writeText(label(n))}
        >
          <Copy />
        </button>
        <button onClick={close} aria-label="Đóng">
          <X />
        </button>
      </div>
      <div className="tabs">
        {["Cấu hình", "Đầu vào", "Kết quả"].map((v, i) => (
          <button
            key={v}
            onClick={() => onTab(i)}
            className={i === tab ? "current" : ""}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="scroll stack" key={n.id}>
        {tab === 0 ? (
          <>
            <div className="row">
              <label>
                Tên bước
                <input
                  value={n.name || ""}
                  onChange={(e) =>
                    patch(n.id, { name: e.target.value || undefined })
                  }
                />
              </label>
              <label>
                Key
                <input
                  value={n.key}
                  onChange={(e) => patch(n.id, { key: e.target.value })}
                />
              </label>
            </div>
            {isHttp(n) && (
              <>
                <div className="row">
                  <select
                    aria-label="Method"
                    className="method"
                    value={c.method}
                    onChange={(e) => update({ method: e.target.value })}
                  >
                    {methods.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                  <input
                    className="mono"
                    aria-label="Path"
                    value={c.path || ""}
                    onChange={(e) => update({ path: e.target.value })}
                  />
                </div>
                {n.type === "mockforge" && (
                  <>
                    <label>
                      Scenario
                      <select
                        value={
                          !c.scenario
                            ? ""
                            : c.scenario === "{{case.scenario}}"
                              ? c.scenario
                              : "slug"
                        }
                        onChange={(e) =>
                          update({
                            scenario:
                              e.target.value === "slug"
                                ? "success"
                                : e.target.value,
                          })
                        }
                      >
                        <option value="">Theo cấu hình máy chủ</option>
                        <option value="{{case.scenario}}">
                          Theo ca kiểm thử
                        </option>
                        <option value="slug">Nhập slug</option>
                      </select>
                    </label>
                    {c.scenario && c.scenario !== "{{case.scenario}}" && (
                      <>
                        <input
                          list="scenarios"
                          value={c.scenario}
                          onChange={(e) => update({ scenario: e.target.value })}
                        />
                        <datalist id="scenarios">
                          {c.scenarios?.map((s: Dict) => (
                            <option key={s.slug} value={s.slug} />
                          ))}
                        </datalist>
                      </>
                    )}
                  </>
                )}
                <label>
                  Body
                  <select
                    value={c.format || "json"}
                    onChange={(e) => update({ format: e.target.value })}
                  >
                    {["json", "text", "form", "multipart"].map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <Json
                  value={c.body ?? {}}
                  set={(body) => update({ body })}
                  height="124px"
                />
                {["headers", "query"].map((k) => (
                  <details key={k}>
                    <summary>
                      <CaretRight />
                      {k === "headers" ? "Headers & xác thực" : "Query"}
                    </summary>
                    <Json value={c[k] || {}} set={(v) => update({ [k]: v })} />
                    {k === "headers" && (
                      <p>{"Dùng Bearer {{secret.TOKEN}} cho Authorization."}</p>
                    )}
                  </details>
                ))}
                <details>
                  <summary>
                    <CaretRight />
                    Mã request
                  </summary>
                  <p>
                    Mẫu cơ bản, cần điền biến, query và scenario trước khi chạy.
                  </p>
                  {Object.entries(snippets(c, base)).map(([k, s]) => (
                    <button
                      key={k}
                      onClick={() => navigator.clipboard.writeText(s)}
                    >
                      <Copy />
                      {k}
                    </button>
                  ))}
                </details>
              </>
            )}
            {n.type === "transform" && (
              <Mapper
                source={source}
                rules={c.mapping || []}
                set={(mapping) => update({ mapping })}
              />
            )}
            <details open={!isHttp(n)}>
              <summary>
                <CaretRight />
                Cấu hình JSON
              </summary>
              <Json
                value={c}
                set={(config) => {
                  if (
                    config &&
                    typeof config === "object" &&
                    !Array.isArray(config)
                  )
                    patch(n.id, { config });
                }}
                height="320px"
              />
            </details>
            {ports(n).map((p) => (
              <label key={p}>
                Nối bước · {p}
                <select
                  value={
                    g.edges.find((e) => e.source === n.id && e.port === p)
                      ?.target || ""
                  }
                  onChange={(e) => connect(p, e.target.value)}
                >
                  <option value="">Chưa nối</option>
                  {g.nodes
                    .filter(
                      (t) =>
                        t.id !== n.id && !["start", "note"].includes(t.type),
                    )
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {label(t)} · {t.id}
                      </option>
                    ))}
                </select>
              </label>
            ))}
            <div className="row">
              <button
                className={n.breakpoint ? "amber sel" : "outline"}
                onClick={() => patch(n.id, { breakpoint: !n.breakpoint })}
              >
                <PauseCircle />
                Breakpoint
              </button>
              <button
                disabled={disabled}
                className="outline"
                onClick={() => run(n.key)}
              >
                <Play />
                Chạy bước
              </button>
            </div>
          </>
        ) : tab === 1 ? (
          <>
            <h4>Input</h4>
            <pre>{pretty(detail?.input ?? context.input)}</pre>
            <h4>Context đã lọc</h4>
            <pre>{pretty(context)}</pre>
          </>
        ) : detail ? (
          <>
            <div className="row">
              <b>{detail.http ? "HTTP " + detail.http : detail.status}</b> ·{" "}
              {detail.duration} ms · {detail.bytes || 0} B
            </div>
            <p>
              {detail.source === "network"
                ? "Mạng thật"
                : detail.source === "record"
                  ? "Bản ghi"
                  : "Nội bộ"}{" "}
              · {detail.scope} · Lần {detail.attempt}
            </p>
            {detail.error && <b className="red">{detail.error}</b>}
            {detail.request && (
              <>
                <h4>Request</h4>
                <pre>{pretty(detail.request)}</pre>
              </>
            )}
            {detail.output !== undefined ? (
              <>
                <div className="row">
                  <h4>Output</h4>
                  <button className="outline" onClick={() => toggle(!raw)}>
                    {raw ? "Pretty" : "Raw"}
                  </button>
                </div>
                <pre>
                  {raw ? JSON.stringify(detail.output) : pretty(detail.output)}
                </pre>
              </>
            ) : (
              <p>Không có body trong bản ghi. Replay không gửi request.</p>
            )}
            {detail.checks.map((c, i) => (
              <div key={i} className={c.passed ? "green" : "red"}>
                {c.message}
                <pre>{pretty(c)}</pre>
              </div>
            ))}
          </>
        ) : (
          <p>Chưa có kết quả cho bước này.</p>
        )}
      </div>
    </aside>
  );
}
