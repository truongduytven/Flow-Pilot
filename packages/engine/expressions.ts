import { unsafe, type Dict } from "../contracts";
const token = /\{\{\s*([\w.-]+)(?:\s*\?\?\s*([^{}]*))?\s*\}\}/g;
export function get(x: any, path: string) {
  for (let k of path.split(".")) {
    if (unsafe(k)) throw Error("Đường dẫn bị cấm");
    if (x == null || !Object.hasOwn(x, k)) {
      const match =
        x &&
        Object.keys(Object(x)).find((h) => h.toLowerCase() === k.toLowerCase());
      if (!match || !path.toLowerCase().includes("headers.")) return undefined;
      k = match;
    }
    x = x[k];
  }
  return x;
}
export function resolve(v: any, ctx: Dict, encode = false): any {
  if (Array.isArray(v)) return v.map((a) => resolve(a, ctx));
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v).map(([k, a]) => [k, resolve(a, ctx)]),
    );
  if (typeof v !== "string") return v;
  const read = (p: string, f?: string) => {
    const val = get(ctx, p);
    if (val !== undefined) return val;
    if (f !== undefined) return JSON.parse(f);
    throw Error("Thiếu biến " + p);
  };
  const m = [...v.matchAll(token)];
  if (m.length === 1 && m[0][0] === v && !encode) return read(m[0][1], m[0][2]);
  return v.replace(token, (_, p, f) => {
    const val = String(read(p, f));
    return encode ? encodeURIComponent(val) : val;
  });
}
export function convert(x: any, op: string, arg?: any): any {
  if (Array.isArray(x) && op !== "join")
    return x.map((item) => convert(item, op, arg));
  if (x === undefined) throw Error("Thiếu trường");
  if (!op || op === "copy") return x;
  if (
    op === "number" &&
    (typeof x === "number" || (typeof x === "string" && x.trim())) &&
    Number.isFinite(Number(x))
  )
    return Number(x);
  if (op === "trim" && typeof x === "string") return x.trim();
  if (op === "string" && x != null) return String(x);
  if (op === "boolean" && [true, false, "true", "false"].includes(x))
    return String(x) === "true";
  if (
    op === "date" &&
    typeof x === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().startsWith(x)
  )
    return x.split("-").reverse().join("/");
  if (op === "join" && Array.isArray(x)) return x.join(arg ?? "");
  if (op === "concat" && typeof x === "string") return x + String(arg);
  if (typeof x === "number" && typeof arg === "number") {
    const n: Dict = { add: x + arg, sub: x - arg, mul: x * arg, div: x / arg };
    if (Number.isFinite(n[op])) return n[op];
  }
  throw Error("Không thể chuyển sang " + op);
}
export function mapping(source: any, rules: Dict[]): any {
  if (Array.isArray(source)) return source.map((x) => mapping(x, rules));
  const out: Dict = {};
  for (const r of rules) {
    const keys = r.to.split(".");
    if (keys.length > 16 || keys.some((k: string) => !k || unsafe(k)))
      throw Error("Sai trường đích");
    let p = out;
    for (const k of keys.slice(0, -1)) p = p[k] ??= {};
    const value = get(source, r.from);
    p[keys.at(-1)] = r.children
      ? mapping(value, r.children)
      : convert(value, r.op, r.arg);
  }
  return out;
}
export function compare(a: any, op: string, b: any): boolean {
  switch (op) {
    case "exists":
      return a !== undefined;
    case "null":
      return a === null;
    case "empty":
      return (
        a === "" ||
        (Array.isArray(a) && !a.length) ||
        (a !== null && typeof a === "object" && !Object.keys(a).length)
      );
    case "contains":
      return typeof a === "string" && typeof b === "string"
        ? a.includes(b)
        : Array.isArray(a) && a.includes(b);
    case "type":
      return (
        (a === null ? "null" : Array.isArray(a) ? "array" : typeof a) === b
      );
    case "eq":
      return (
        a === b ||
        (a != null &&
          b != null &&
          typeof a === "object" &&
          typeof b === "object" &&
          Array.isArray(a) === Array.isArray(b) &&
          Object.keys(a).length === Object.keys(b).length &&
          Object.keys(a).every(
            (k) => Object.hasOwn(b, k) && compare(a[k], "eq", b[k]),
          ))
      );
    case "neq":
      return !compare(a, "eq", b);
    case "lt":
    case "gt":
    case "lte":
    case "gte":
      return (
        typeof a === typeof b &&
        ["string", "number"].includes(typeof a) &&
        { lt: a < b, gt: a > b, lte: a <= b, gte: a >= b }[op]
      );
    default:
      throw Error("Phép so sánh không hợp lệ");
  }
}
export function rule(r: Dict, ctx: Dict): boolean {
  if (r.and) return r.and.every((p: Dict) => rule(p, ctx));
  if (r.or) return r.or.some((p: Dict) => rule(p, ctx));
  const a =
    r.op === "exists" && typeof r.left === "string" && r.left.startsWith("{{")
      ? get(ctx, r.left.slice(2, -2))
      : resolve(r.left, ctx);
  return !!compare(a, r.op, resolve(r.right, ctx));
}
export const references = (v: any) =>
  [...JSON.stringify(v).matchAll(token)]
    .filter((m) => m[2] === undefined)
    .map((m) => m[1]);
