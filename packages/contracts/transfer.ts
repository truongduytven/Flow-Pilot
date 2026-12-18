import { parse } from "yaml";
import {
  mask,
  methods,
  safeTree,
  type Dict,
  type Graph,
  sensitive,
} from "./index";
export type Item = {
  key: string;
  method: string;
  path: string;
  sample: Dict;
  scenarios: Dict[];
};
const clean = (v: any) => mask(v);
function json(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
export function collection(text: string, choice = "") {
  if (text.length > 800000) throw Error("File quá lớn");
  const items: Item[] = [],
    notes = ["Bỏ qua script, khóa, bảo mật, tham chiếu và tham số nâng cao."],
    envs: Dict[] = [];
  let source = "collection";
  const add = (
    id: string,
    method: string,
    path: string,
    sample: Dict = {},
    scenarios: Dict[] = [],
  ) => {
    if (!methods.includes(method.toUpperCase() as any)) {
      notes.push("Bỏ qua " + method);
      return;
    }
    path = path.replace(/^https?:\/\/[^/]+|^\{\{[\w.-]+\}\}/, "").split("?")[0];
    const key = source + "/" + id;
    if (items.some((i) => i.key === key)) throw Error("Endpoint mơ hồ " + id);
    items.push({
      key,
      method: method.toUpperCase(),
      path,
      sample: clean(sample),
      scenarios: clean(scenarios),
    });
  };
  if (/^\s*meta\s*\{/m.test(text)) {
    source = "bruno";
    const parts = text.split(/(?=^meta\s*\{)/m);
    for (const part of parts) {
      const m = part.match(
        /^(get|put|post|patch|delete|options|head)\s*\{[^}]*?url:\s*(\S+)/im,
      );
      if (m)
        add(m[1] + m[2], m[1], m[2], {
          body: json(part.match(/body:json\s*\{([\s\S]*?)\n\}/)?.[1] || ""),
        });
    }
  } else {
    const doc = parse(text, { maxAliasCount: 0, schema: "core" });
    safeTree(doc);
    if (doc.schemaVersion === 1 && doc.project) {
      const p = doc.project;
      envs.push(
        ...p.envs.map((e: Dict) => ({ id: e.id, name: e.name, slug: e.slug })),
      );
      const env = envs.find((e) => e.id === choice) || envs[0];
      source = "mock/" + p.slug + "/" + env.slug;
      for (const r of p.routes) {
        const cfg = r.configs[env.id];
        if (!cfg) continue;
        if (!cfg.override) notes.push(r.path + " · Máy chủ chưa bật override");
        const headers = Object.fromEntries(
          Object.entries(r.sample.headers || {}).filter(
            ([k]) =>
              !sensitive.test(k) && k.toLowerCase() !== "x-mock-scenario",
          ),
        );
        add(
          r.id,
          r.method,
          r.path,
          {
            body: json(r.sample.body),
            headers,
            query: r.sample.query,
            params: r.sample.params,
          },
          cfg.cases
            .filter((c: Dict) => c.on)
            .map((c: Dict) => ({
              slug: c.slug,
              status: c.status,
              delay: [c.min, c.max],
              body: json(c.body),
              template: c.template,
              expect: c.status,
            })),
        );
      }
    } else if (doc.openapi || doc.swagger) {
      source = "openapi/" + (doc.info?.title || "api");
      for (const [path, ops] of Object.entries<any>(doc.paths))
        for (const [method, op] of Object.entries<any>(ops)) {
          add(
            op.operationId || method + path,
            method,
            path,
            { body: op.requestBody?.content?.["application/json"]?.example },
            Object.keys(op.responses || {})
              .filter((k) => /^\d{3}$/.test(k))
              .map((k) => ({ status: +k })),
          );
        }
    } else if (doc.item) {
      source = "postman/" + doc.info?.name;
      const walk = (list: Dict[]) => {
        for (const i of list)
          if (i.item) walk(i.item);
          else if (i.request) {
            const r = i.request;
            add(i.id || i.name, r.method, r.url.raw || r.url, {
              body: json(r.body?.raw || ""),
            });
          }
      };
      walk(doc.item);
    }
  }
  if (!items.length) throw Error("Không có endpoint phù hợp");
  return { source, envs, items, notes };
}
export function template(i: Item) {
  const text = JSON.stringify(i.sample);
  return {
    sourceKey: i.key,
    method: i.method,
    path: i.path.replace(
      /:(\w+)|\{(\w+)\}/g,
      (_, a, b) => "{{input." + (a || b) + "}}",
    ),
    ...(text.includes("{{") ? {} : i.sample),
    scenario: "",
    scenarios: i.scenarios.map((s) => ({ slug: s.slug, status: s.status })),
  };
}
export function appendTemplates(g: Graph, items: Item[]) {
  const keys = new Set(g.nodes.map((n) => n.config.sourceKey));
  const nodes = [...g.nodes];
  const x = Math.max(0, ...nodes.map((n) => n.position.x)) + 260;
  let y = 80;
  for (const item of items) {
    if (keys.has(item.key)) continue;
    keys.add(item.key);
    const id = crypto.randomUUID(),
      type = item.key.startsWith("mock/") ? "mockforge" : "http";
    nodes.push({
      id,
      key: type + "_" + id.slice(0, 8),
      type,
      config: template(item),
      position: { x, y },
    });
    y += 156;
  }
  return nodes;
}

export function snippets(c: Dict, base: string) {
  c = {
    ...c,
    body: mask(c.body),
    headers: Object.fromEntries(
      Object.entries(c.headers || {}).map(([k, v]) => [
        k,
        sensitive.test(k) &&
        !/^(Bearer |Basic )?\{\{secret\.\w+\}\}$/.test(String(v))
          ? "•••"
          : v,
      ]),
    ),
  };
  const url = base.replace(/\/$/, "") + c.path;
  const quote = (x: string) => "'" + x.replaceAll("'", "'\\''") + "'";
  const body = c.body !== undefined ? JSON.stringify(c.body) : undefined;
  const headers = {
    ...c.headers,
    ...(body ? { "Content-Type": "application/json" } : {}),
  };
  const options = { method: c.method, headers, body };
  const js = (x: any) =>
    JSON.stringify(x, null, 2).replace(
      /"((?:Bearer |Basic )?)\{\{secret\.(\w+)\}\}"/g,
      '"$1" + process.env.FP_SECRET_$2',
    );
  return {
    fetch: "await fetch(" + JSON.stringify(url) + ", " + js(options) + ")",
    axios:
      "await axios(" +
      js({ url, method: c.method, headers, data: c.body }) +
      ")",
    curl:
      "curl -X " +
      quote(String(c.method)) +
      " " +
      quote(url) +
      " " +
      Object.entries(headers)
        .map(
          ([k, v]) =>
            "-H " +
            quote(k + ": " + v).replace(
              /\{\{secret\.(\w+)\}\}/g,
              "'\"$FP_SECRET_$1\"'",
            ),
        )
        .join(" ") +
      (body ? " --data " + quote(body) : ""),
  };
}
export function exportCollection(g: Graph, base: string, bruno = false) {
  g = mask(g, [], g.redact);
  const requests = g.nodes.filter((n) =>
    ["http", "retry", "mockforge"].includes(n.type),
  );
  if (bruno)
    return requests
      .map(
        ({ key, config: c }) =>
          "meta {\n  name: " +
          key +
          "\n  type: http\n}\n" +
          c.method.toLowerCase() +
          " {\n  url: " +
          base +
          c.path +
          "\n  body: json\n}\nbody:json {\n" +
          JSON.stringify(c.body ?? {}) +
          "\n}",
      )
      .join("\n");
  return JSON.stringify(
    {
      info: {
        name: g.name,
        schema:
          "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
      },
      item: requests.map((n) => ({
        name: n.key,
        request: {
          method: n.config.method,
          url: base + n.config.path,
          body: { mode: "raw", raw: JSON.stringify(n.config.body ?? {}) },
        },
      })),
    },
    null,
    2,
  );
}
