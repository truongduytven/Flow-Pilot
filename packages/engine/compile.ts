import {
  graph,
  methods,
  ports,
  isHttp,
  origin,
  publicOnly,
  unsafe,
  type Env,
  type Graph,
} from "../contracts";
import { get, references } from "./expressions";
export function compile(
  input: Graph,
  env: Env,
  secrets?: Record<string, string>,
) {
  const g = graph.parse(publicOnly(input));
  origin(env.base);
  const ns = g.nodes.filter((n) => n.type !== "note"),
    byId = new Map(ns.map((n) => [n.id, n])),
    keys = new Set(["case", "variables", "input", "env", "system", "secret"]);
  if (
    ns.filter((n) => n.type === "start").length !== 1 ||
    !ns.some((n) => n.type === "end")
  )
    throw Error("Cần một Start và ít nhất một End");
  const start = ns.find((n) => n.type === "start")!;
  const successors = (id: string) => g.edges.filter((e) => e.source === id);
  const incoming = (id: string) => g.edges.filter((e) => e.target === id);
  if (
    new Set(g.nodes.map((n) => n.id)).size !== g.nodes.length ||
    new Set(g.edges.map((n) => n.id)).size !== g.edges.length
  )
    throw Error("Trùng ID");
  for (const e of g.edges)
    if (
      !byId.has(e.target) ||
      !byId.has(e.source) ||
      !ports(byId.get(e.source)!).includes(e.port)
    )
      throw Error("Dây nối hoặc cổng không hợp lệ");
  for (const n of ns) {
    const c = n.config,
      p = ports(n);
    if (keys.has(n.key) || unsafe(n.key)) throw Error("Trùng key " + n.key);
    keys.add(n.key);
    if (c.removed) throw Error("Endpoint đã bị xóa " + n.key);
    if (
      new Set(p).size !== p.length ||
      p.some(
        (k) =>
          typeof k !== "string" ||
          unsafe(k) ||
          !k ||
          successors(n.id).filter((e) => e.port === k).length !== 1,
      )
    )
      throw Error("Kiểm tra cổng ra của " + n.key);
    if (
      n.type === "parallel" &&
      (!c.merge || p.length < 2 || byId.get(c.merge)?.type !== "merge")
    )
      throw Error("Parallel cần 2 nhánh và ID Merge");
    if (n.type === "merge" && incoming(n.id).length < 2)
      throw Error("Merge cần ít nhất hai nhánh");
    if (isHttp(n)) {
      if (
        !methods.includes(c.method) ||
        typeof c.path !== "string" ||
        !/^\/(?!\/)/.test(c.path) ||
        /[?#\\]|%2e|\.\./i.test(c.path)
      )
        throw Error("Method hoặc path không hợp lệ " + n.key);
      if (
        c.retries !== undefined &&
        (!Number.isInteger(c.retries) || c.retries < 0 || c.retries > 4)
      )
        throw Error("Giới hạn retry là 4");
    }
    const { headers, ...rest } = c;
    if (
      /\{\{\s*secret\b/.test(JSON.stringify(rest)) ||
      (headers && !isHttp(n) && /\{\{\s*secret\b/.test(JSON.stringify(headers)))
    )
      throw Error("Chỉ dùng secret trong headers");
    if (
      headers &&
      (!isHttp(n) ||
        typeof headers !== "object" ||
        Array.isArray(headers) ||
        Object.values(headers).some((v) => typeof v !== "string"))
    )
      throw Error("Headers phải là object chuỗi");
    if (
      headers &&
      Object.keys(headers).some((k) =>
        /^(cookie|set-cookie|host|x-mock-key|x-mock-scenario|origin|proxy-.*)$/i.test(
          k,
        ),
      )
    )
      throw Error("Header do runner quản lý");
  }
  const order = [start],
    seen = new Set<string>(),
    available = new Map<string, Set<string>>();
  for (const n of order) {
    if (seen.has(n.id)) throw Error("Chu trình không hợp lệ");
    seen.add(n.id);
    const parents = incoming(n.id).map((e) => {
      const parent = new Set(available.get(e.source));
      if (byId.get(e.source)?.type === "loop" && e.port === "body")
        parent.add("loop");
      return parent;
    });
    const defined = new Set(
      [...(parents[0] || [])].filter((k) => parents.every((p) => p.has(k))),
    );
    const config = { ...n.config };
    delete config.scenarios;
    for (const ref of references(config)) {
      const [k, ...rest] = ref.split("."),
        path = rest.join(".");
      if (
        (k === "env" &&
          path !== "BASE_URL" &&
          get(env.vars, path) === undefined) ||
        (k === "secret" && secrets && !secrets[path]) ||
        (k === "variables" && !defined.has("variables." + rest[0])) ||
        (k === "input" &&
          path &&
          n.config.op !== "exists" &&
          g.cases
            .filter((c) => c.enabled)
            .some(
              (c) =>
                get({ ...start.config.defaults, ...c.input }, path) ===
                undefined,
            )) ||
        (!["input", "secret", "system", "env", "case", "variables"].includes(
          k,
        ) &&
          !defined.has(k) &&
          !(k === "loop" && n.type === "filter"))
      )
        throw Error("Thiếu biến hoặc nhánh chưa chạy " + ref + " · " + n.key);
    }
    if (
      n.type === "assert" &&
      n.config.response &&
      !defined.has(n.config.response)
    )
      throw Error("Chưa có response " + n.config.response);
    defined.add(n.key);
    if (n.type === "set") {
      if (typeof n.config.name !== "string" || unsafe(n.config.name))
        throw Error("Tên biến bị cấm");
      defined.add("variables." + n.config.name);
    }
    available.set(n.id, defined);
    for (const e of successors(n.id)) {
      if (
        incoming(e.target).every((p) => seen.has(p.source)) &&
        !order.some((s) => s.id === e.target)
      )
        order.push(byId.get(e.target)!);
    }
  }
  if (seen.size !== ns.length || incoming(start.id).length)
    throw Error("Node cô lập hoặc có chu trình");
  for (const n of ns.filter((t) => t.type === "parallel")) {
    const reaches = new Set([n.config.merge]);
    for (const t of [...order].reverse())
      if (
        successors(t.id).length &&
        successors(t.id).every((e) => reaches.has(e.target))
      )
        reaches.add(t.id);
    if (!reaches.has(n.id)) throw Error("Nhánh không đến Merge");
  }
  return {
    g,
    order,
    start,
    byId,
    next: (id: string, port = "next") =>
      byId.get(successors(id).find((e) => e.port === port)?.target || ""),
  };
}
