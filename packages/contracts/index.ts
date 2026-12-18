import { z } from "zod";
export type Dict = Record<string, any>;
export const types = [
  "start",
  "http",
  "mockforge",
  "assert",
  "schema",
  "if",
  "switch",
  "filter",
  "extract",
  "set",
  "transform",
  "parallel",
  "merge",
  "loop",
  "delay",
  "retry",
  "log",
  "file",
  "report",
  "schedule",
  "webhook",
  "notification",
  "end",
  "note",
] as const;
export const methods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;
export const states = [
  "queued",
  "running",
  "paused",
  "passed",
  "failed",
  "cancelled",
  "timed_out",
  "interrupted",
  "skipped",
] as const;
export const obj = z.record(z.string(), z.any());
const name = z.string().trim().min(1).max(120);
export const key = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/);
export const node = z.object({
  id: name,
  key,
  type: z.enum(types),
  name: name.optional(),
  position: z.object({ x: z.number(), y: z.number() }),
  config: obj,
  group: name.optional(),
  breakpoint: z.boolean().optional(),
});
export type Step = z.infer<typeof node>;
export const testCase = z.object({
  label: name,
  input: obj,
  expected: obj.default({}),
  enabled: z.boolean().default(true),
  scenario: z.string().max(80).default(""),
});
export type Case = z.infer<typeof testCase>;
export const graph = z.object({
  schemaVersion: z.literal(1),
  name,
  nodes: z.array(node).max(150),
  edges: z
    .array(z.object({ id: name, source: name, target: name, port: name }))
    .max(400),
  cases: z.array(testCase).max(500).default([]),
  concurrency: z.int().min(1).max(5).default(1),
  stopOnFailure: z.boolean().default(false),
  redact: z.array(name).default([]),
});
export type Graph = z.infer<typeof graph>;
export const environment = z.object({
  name,
  kind: z.enum(["fixture", "mock", "dev", "uat"]),
  base: z.string().max(500),
  vars: obj.default({}),
  mockKey: z.boolean().default(false),
  timeout: z.int().min(100).max(300000).default(300000),
  parallel: z.int().min(1).max(5).default(5),
});
export type Env = z.infer<typeof environment>;
export const bundle = z.object({
  schemaVersion: z.literal(1),
  graph,
  environments: z.record(key, environment),
});
export const check = z.object({
  passed: z.boolean(),
  message: z.string().max(256),
  expected: z.unknown().optional(),
  actual: z.unknown().optional(),
});
export const event = z.object({
  seq: z.int().min(1).max(5000),
  id: z.uuid(),
  caseNo: z.int().min(1).max(500),
  key,
  scope: z.string().max(512),
  attempt: z.int().min(1).max(5),
  status: z.enum(states),
  duration: z.int().min(0).max(3600000),
  http: z.int().min(100).max(599).optional(),
  bytes: z.int().min(0).optional(),
  checks: z.array(check).max(100),
  error: z.string().max(256).optional(),
  at: z.number(),
  source: z.enum(["network", "local", "record"]),
});
export type Event = z.infer<typeof event>;
export type Detail = Event & {
  input?: unknown;
  request?: Dict;
  output?: any;
  context?: Dict;
};
export const report = z.object({
  schemaVersion: z.literal(1),
  status: z.enum(states),
  duration: z.number().nonnegative(),
  events: z.array(event).max(5000),
  cases: z.array(z.enum(states)).max(500),
});
export type Report = z.infer<typeof report>;
export const version = "1.0.0";
export const sensitive =
  /authorization|cookie|x-mock-key|password|passphrase|access.?token|refresh.?token|api.?key|^token$|private.?key|client.?secret|^secret$/i;
export const unsafe = (k: string) =>
  ["__proto__", "constructor", "prototype", "toString", "valueOf"].includes(k);
export function safeTree(x: any, depth = 0) {
  if (depth > 28) throw Error("Dữ liệu quá sâu");
  if (x && typeof x === "object")
    for (const [k, v] of Object.entries(x)) {
      if (unsafe(k)) throw Error("Tên trường bị cấm");
      safeTree(v, depth + 1);
    }
}
export function mask(
  x: any,
  values: string[] = [],
  paths: string[] = [],
  prefix = "",
): any {
  if (typeof x === "string")
    return values.filter(Boolean).reduce((s, v) => s.replaceAll(v, "•••"), x);
  if (Array.isArray(x))
    return x.map((v, i) => mask(v, values, paths, prefix + i + "."));
  if (!x || typeof x !== "object") return x;
  return Object.fromEntries(
    Object.entries(x)
      .filter(([k, v]) => !unsafe(k) && v !== undefined)
      .map(([k, v]) => [
        k,
        sensitive.test(k) || paths.includes(prefix + k) || paths.includes(k)
          ? "•••"
          : mask(v, values, paths, prefix + k + "."),
      ]),
  );
}
export function publicOnly(x: any) {
  safeTree(x);
  const restricted = Array.isArray(x?.redact)
    ? x.redact
        .filter((v: unknown) => typeof v === "string")
        .map((v: string) => v.split(".").at(-1))
    : [];
  const walk = (v: any) => {
    if (v && typeof v === "object")
      for (const [k, a] of Object.entries(v)) {
        if (
          (sensitive.test(k) || restricted.includes(k)) &&
          a !== "•••" &&
          !(
            typeof a === "string" &&
            /^(Bearer |Basic )?\{\{secret\.\w+\}\}$/.test(a)
          )
        )
          throw Error("Chỉ dùng tham chiếu secret trong header");
        walk(a);
      }
  };
  walk(x);
  if (new TextEncoder().encode(JSON.stringify(x)).length > 700000)
    throw Error("Vượt giới hạn dữ liệu");
  return x;
}
export function origin(base: string) {
  const u = new URL(base);
  if (
    !/^https?:$/.test(u.protocol) ||
    base.includes("\\") ||
    u.username ||
    u.password ||
    u.search ||
    u.hash
  )
    throw Error("Base URL không hợp lệ");
  return u.origin;
}
export const fixture: Env = environment.parse({
  name: "Dữ liệu mẫu",
  kind: "fixture",
  base: "http://localhost:3000/fixtures/mock/insurance/dev",
});
export const titles: Record<Step["type"], string> = {
  start: "Bắt đầu",
  end: "Kết thúc",
  http: "HTTP Request",
  mockforge: "MockForge",
  assert: "Kiểm tra",
  schema: "JSON Schema",
  if: "Nếu / Khác",
  switch: "Phân nhánh",
  filter: "Lọc",
  set: "Đặt biến",
  extract: "Trích xuất",
  transform: "Ánh xạ JSON",
  parallel: "Song song",
  merge: "Hợp nhất",
  loop: "Vòng lặp",
  delay: "Chờ",
  retry: "Thử lại",
  file: "File",
  report: "Báo cáo",
  log: "Ghi log",
  schedule: "Lịch chạy",
  webhook: "Webhook",
  notification: "Thông báo",
  note: "Ghi chú",
};
export const defaults: Partial<Record<Step["type"], Dict>> = {
  http: {
    method: "GET",
    path: "/customers",
    headers: {},
    query: {},
    timeoutMs: 5000,
  },
  mockforge: {
    method: "POST",
    path: "/claims",
    scenario: "",
    body: "{{input}}",
  },
  assert: { left: "{{input}}", op: "exists" },
  schema: { value: "{{input}}", schema: { type: "object" } },
  if: { left: "{{input}}", op: "exists" },
  switch: { rules: [{ port: "a", left: "{{input}}", op: "exists" }] },
  parallel: { branches: ["a", "b"], mode: "all" },
  delay: { ms: 500 },
  loop: { items: "{{input.items}}", parallel: 1 },
  transform: { source: "{{input}}", mapping: [] },
  set: { name: "total", value: 0 },
  extract: { value: "{{input}}" },
  filter: { items: [], rule: { left: "{{loop.item}}", op: "exists" } },
  retry: { method: "GET", path: "/retry", retries: 2 },
  log: { value: "{{input}}" },
  note: { text: "Ghi chú" },
};
export function ports(n: Step): string[] {
  switch (n.type) {
    case "end":
    case "note":
      return [];
    case "parallel":
      return Array.isArray(n.config.branches) ? n.config.branches : [];
    case "switch":
      return [
        ...(Array.isArray(n.config.rules)
          ? n.config.rules.map((r: Dict) => r?.port)
          : []),
        "default",
      ];
    case "if":
      return ["true", "false"];
    case "loop":
      return ["body", "next"];
    default:
      return ["next"];
  }
}
export const isHttp = (n: Step) =>
  ["http", "mockforge", "retry"].includes(n.type);
export const isWrite = (n: Step) =>
  isHttp(n) && !["GET", "HEAD", "OPTIONS"].includes(n.config.method);
