import Ajv from "ajv";
import {
  type Graph,
  type Env,
  type Step,
  type Dict,
  type Detail,
  type Event,
  type Report,
  mask,
  sensitive,
  event,
  isHttp,
  isWrite,
} from "../contracts";
import { get, mapping, resolve, rule, compare, convert } from "./expressions";
import { compile } from "./compile";
import { request, type Http } from "./http";
export * from "./compile";
export * from "./expressions";
export * from "./http";
type Hooks = {
  http: Http;
  now?: () => number;
  id?: () => string;
  secrets?: Record<string, string>;
  signal?: AbortSignal;
  emit?: (event: Detail) => void;
  active?: (key: string) => void;
  storage?: (key: string, blob: Blob) => void;
  notify?: (summary: Dict) => Promise<void>;
  debug?: Debugger;
  allowRetryWrites?: boolean;
  only?: string;
  from?: string;
  context?: Dict;
};
export class Debugger {
  paused = false;
  waiting = false;
  private release?: () => void;
  private single = false;
  private chain = Promise.resolve();
  onPause?: (n: Step, ctx: Dict) => void;
  pause() {
    this.paused = true;
  }
  resume(patch: Dict = {}, step = false) {
    this.single = step;
    this.paused = false;
    this.patch = patch;
    this.release?.();
  }
  private patch: Dict = {};
  async before(n: Step, ctx: Dict, signal: AbortSignal, show: () => Dict) {
    const previous = this.chain;
    let unlock!: () => void;
    this.chain = new Promise<void>((r) => (unlock = r));
    await previous;
    try {
      if (this.paused || n.breakpoint) {
        this.waiting = true;
        await new Promise<void>((r) => {
          const done = () => {
            signal.removeEventListener("abort", done);
            r();
          };
          this.release = done;
          signal.addEventListener("abort", done, { once: true });
          if (signal.aborted) done();
          else this.onPause?.(n, show());
        });
        this.release = undefined;
        this.waiting = false;
        Object.assign(ctx.variables, this.patch);
        this.patch = {};
      }
      this.paused = this.single;
      this.single = false;
    } finally {
      unlock();
    }
  }
}
export async function concurrent<T>(
  items: T[],
  limit: number,
  fn: (item: T, i: number) => Promise<void>,
) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const j = i++;
        await fn(items[j], j);
      }
    }),
  );
}
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((ok, fail) => {
    signal.throwIfAborted();
    const stop = () => {
      clearTimeout(timer);
      fail(Error("Đã dừng"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      ok();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
function validate(schema: Dict, value: any) {
  if (
    JSON.stringify(schema).length > 10000 ||
    /"(pattern|patternProperties|\\?\$ref|\\?\$dynamicRef|format|uniqueItems)"/.test(
      JSON.stringify(schema),
    )
  )
    throw Error("Schema ngoài phạm vi an toàn");
  const ajv = new Ajv({
    strict: false,
    ownProperties: true,
    validateFormats: false,
  });
  if (!ajv.validate(schema, value)) throw Error(ajv.errorsText());
}
export async function execute(
  input: Graph,
  environment: Env,
  h: Hooks,
): Promise<Report> {
  const env = structuredClone(environment),
    secret = h.secrets || {},
    plan = compile(structuredClone(input), env, secret),
    { g, next, order } = plan;
  const cases = g.cases.filter((c) => c.enabled);
  if (!cases.length) throw Error("Chưa chọn ca");
  const now = h.now || Date.now,
    uid = h.id || (() => crypto.randomUUID()),
    begin = now();
  const events: Event[] = [],
    results: Report["cases"] = cases.map(() => "skipped");
  const deadline = new AbortController(),
    signal = AbortSignal.any([
      deadline.signal,
      ...(h.signal ? [h.signal] : []),
    ]);
  let paused = 0,
    tick = begin,
    count = 0,
    slots = env.parallel,
    stop = false;
  const waiters: (() => void)[] = [];
  async function send(...args: Parameters<Http>) {
    if (!slots) await new Promise<void>((r) => waiters.push(r));
    else slots--;
    try {
      args[1].throwIfAborted();
      return await h.http(...args);
    } finally {
      const w = waiters.shift();
      if (w) w();
      else slots++;
    }
  }
  const timer = setInterval(() => {
    const t = now();
    if (h.debug?.waiting) paused += t - tick;
    tick = t;
    if (t - begin - paused >= env.timeout) deadline.abort();
  }, 25);
  function publish(d: Detail) {
    d.seq = events.length + 1;
    const clean = event.parse(d);
    events.push(clean);
    h.emit?.(d);
  }
  const limited = (v: any) =>
    JSON.stringify(v)?.length > 100000 ? "[Dữ liệu lớn]" : v;
  try {
    await concurrent(cases, g.concurrency, async (tc, index) => {
      if (signal.aborted || stop) return;
      const owned = new Map<string, string>();
      const caseNo = index + 1,
        visited = new Set<string>(),
        privateValues = Object.values(secret);
      const clean = (v: any) => mask(v, privateValues, g.redact);
      function protectResponse(value: unknown, path = "") {
        if (!value || typeof value !== "object") return;
        for (const [k, v] of Object.entries(value)) {
          if (
            typeof v === "string" &&
            v &&
            (sensitive.test(k) ||
              g.redact.some((item) => item === k || item === path + k))
          ) {
            if (privateValues.length >= 128)
              throw Error("Quá nhiều trường nhạy cảm");
            if (!privateValues.includes(v)) privateValues.push(v);
          } else if (v && typeof v === "object")
            protectResponse(v, path + k + ".");
        }
      }
      const context: Dict = {
        env: { ...env.vars, BASE_URL: env.base },
        input: { ...plan.start.config.defaults, ...tc.input },
        case: tc,
        variables: {},
        ...h.context,
        secret,
      };
      const run = async (
        first: Step | undefined,
        ctx: Dict,
        scope: string,
        until?: string,
        local = signal,
      ): Promise<Dict> => {
        let n = first;
        while (n && n.id !== until) {
          local.throwIfAborted();
          if (++count > 1000) throw Error("Giới hạn 1.000 bước");
          const step: Step = n,
            c = step.config;
          await h.debug?.before(step, ctx, local, () =>
            clean({ ...ctx, secret: undefined }),
          );
          local.throwIfAborted();
          visited.add(step.key);
          h.active?.(step.key);
          ctx.system = { uuid: uid(), timestamp: now() };
          const writing = isWrite(step),
            retry = writing
              ? c.idempotent && h.allowRetryWrites
                ? c.retries || 0
                : 0
              : (c.retries ?? (isHttp(step) && !c.expect ? 1 : 0));
          let target = next(step.id),
            port = "next",
            attempt = 0,
            output: any = {},
            fail = false;
          const idem = uid();
          while (true) {
            const start = now(),
              d: Detail = {
                id: uid(),
                seq: 0,
                caseNo,
                scope,
                key: step.key,
                attempt: ++attempt,
                status: "passed",
                duration: 0,
                checks: [],
                at: start,
                source: isHttp(step) ? "network" : "local",
                input: clean(limited(ctx.input)),
                context: clean(limited({ ...ctx, secret: undefined })),
              };
            let again = false;
            const check = (
              actual: any,
              op: string,
              expected: any,
              label: string,
            ) => {
              const passed = compare(actual, op, expected),
                status = label === "status";
              const message = passed
                ? label + " đúng"
                : status
                  ? "Mong đợi HTTP " + expected + ", nhận HTTP " + actual
                  : label + " không khớp";
              d.checks.push({
                passed,
                message: String(clean(message)).slice(0, 256),
                expected: clean(expected),
                actual: clean(limited(actual)),
              });
              if (!passed) {
                fail = true;
                d.error ??= String(clean(message)).slice(0, 256);
              }
            };
            try {
              switch (step.type) {
                case "start":
                  if (c.schema) validate(c.schema, ctx.input);
                  output = ctx.input;
                  break;
                case "end":
                  output = c.value ? resolve(c.value, ctx) : ctx.variables;
                  break;
                case "mockforge":
                case "http":
                case "retry": {
                  const spec = request(step, env, ctx, idem);
                  if (
                    step.type === "retry" &&
                    env.kind === "fixture" &&
                    attempt > 1
                  )
                    spec.headers["x-demo-retry"] = "1";
                  if (
                    c.createdBy &&
                    (!owned.has(c.createdBy) ||
                      owned.get(c.createdBy) !== ctx[c.createdBy]?.body?.id ||
                      !ctx[c.createdBy]?.body?.id ||
                      !spec.url.endsWith("/" + ctx[c.createdBy].body.id) ||
                      ctx[c.createdBy].status !== 201)
                  )
                    throw Error("Không xác định bản ghi đã tạo");

                  if (
                    privateValues.some(
                      (v) =>
                        v &&
                        (spec.url.includes(v) ||
                          spec.url.includes(encodeURIComponent(v))),
                    )
                  )
                    throw Error("Không gửi secret trong URL");
                  d.request = clean(spec);
                  const abort = new AbortController(),
                    timeout = setTimeout(
                      () => abort.abort(),
                      Math.min(60000, Math.max(1, c.timeoutMs ?? 10000)),
                    );
                  try {
                    output = await send(
                      spec,
                      AbortSignal.any([local, abort.signal]),
                    );
                  } catch (err: any) {
                    if (abort.signal.aborted) d.status = "timed_out";
                    again = attempt <= retry && !local.aborted;
                    throw Error(
                      abort.signal.aborted
                        ? "Quá thời gian"
                        : local.aborted
                          ? "Đã dừng"
                          : writing
                            ? "Chưa rõ kết quả ghi. Kiểm tra máy chủ."
                            : err.message?.startsWith("JSON")
                              ? err.message
                              : "Lỗi mạng, DNS hoặc CORS. Kiểm tra Network hoặc dùng CLI.",
                    );
                  } finally {
                    clearTimeout(timeout);
                  }
                  if (
                    spec.method === "POST" &&
                    output.status === 201 &&
                    spec.body?.id === ctx.system.uuid &&
                    output.body?.id === spec.body.id
                  )
                    owned.set(step.key, spec.body.id);
                  protectResponse(output.body, "body.");
                  d.http = output.status;
                  d.bytes = output.bytes;
                  output.duration = now() - start;
                  if (output.binary) h.storage?.(d.id, output.binary);
                  const handled =
                    target && ["assert", "if", "switch"].includes(target.type);
                  if (c.expect !== undefined)
                    check(
                      output.status,
                      "eq",
                      resolve(c.expect, ctx),
                      "status",
                    );
                  else if (
                    !handled &&
                    (output.status < 200 || output.status >= 300)
                  ) {
                    d.error = "HTTP " + output.status;
                    fail = true;
                  }
                  if (
                    [408, 429, 502, 503, 504].includes(output.status) &&
                    attempt <= retry &&
                    (fail || c.retries > 0) &&
                    c.expect !== output.status
                  ) {
                    again = true;
                    d.error = "HTTP " + output.status;
                  }
                  break;
                }
                case "assert": {
                  if (c.response) {
                    const response = ctx[c.response],
                      expected = resolve(c.expected, ctx);
                    for (const [path, v] of Object.entries<any>(expected))
                      check(
                        get(response, path),
                        v?.exists ? "exists" : v?.op || "eq",
                        v?.op ? v.value : v,
                        path,
                      );
                    if (
                      !Object.hasOwn(expected, "status") &&
                      (response.status < 200 || response.status >= 300)
                    )
                      check(response.status, "eq", 200, "status");
                  } else
                    check(
                      resolve(c.left, ctx),
                      c.op,
                      resolve(c.right, ctx),
                      c.left || "Giá trị",
                    );
                  output = { checks: d.checks };
                  break;
                }
                case "schema":
                  validate(c.schema, resolve(c.value, ctx));
                  output = { valid: true };
                  break;
                case "if":
                  port = String(rule(c, ctx));
                  break;
                case "switch":
                  port =
                    c.rules.find((r: Dict) => rule(r, ctx))?.port || "default";
                  break;
                case "set":
                case "extract":
                  output = {
                    value: convert(
                      resolve(c.value, ctx),
                      c.op,
                      resolve(c.arg, ctx),
                    ),
                  };
                  if (step.type === "set") ctx.variables[c.name] = output.value;
                  break;
                case "transform":
                  output = mapping(resolve(c.source, ctx), c.mapping);
                  break;
                case "filter":
                  output = resolve(c.items, ctx).filter(
                    (item: any, index: number) =>
                      rule(c.rule, { ...ctx, loop: { item, index } }),
                  );
                  break;
                case "delay":
                  await sleep(
                    Math.min(300000, Math.max(0, Number(resolve(c.ms, ctx)))),
                    local,
                  );
                  break;
                case "parallel": {
                  const branches: Dict = {},
                    controller = new AbortController(),
                    errors: string[] = [];
                  await concurrent<string>(
                    c.branches,
                    env.parallel,
                    async (k) => {
                      if (controller.signal.aborted) return;
                      try {
                        const child = await run(
                          next(step.id, k),
                          { ...ctx, variables: { ...ctx.variables } },
                          scope + "/" + k,
                          c.merge,
                          AbortSignal.any([local, controller.signal]),
                        );
                        branches[k] = {
                          variables: child.variables,
                          ...Object.fromEntries(
                            Object.entries(child).filter(([k]) => !(k in ctx)),
                          ),
                        };
                      } catch {
                        errors.push(k);
                        branches[k] = { failed: true };
                        if (c.mode === "fail-fast") controller.abort();
                      }
                    },
                  );
                  if (errors.length && c.mode !== "allSettled")
                    throw Error("Nhánh lỗi " + errors.join(", "));
                  output = Object.fromEntries(
                    c.branches.map((k: string) => [k, branches[k]]),
                  );
                  ctx.branches = output;
                  target = plan.byId.get(c.merge);
                  break;
                }
                case "merge":
                  output = ctx.branches || {};
                  break;
                case "loop": {
                  const items = resolve(c.items, ctx);
                  if (!Array.isArray(items) || items.length > 100)
                    throw Error("Loop cần mảng tối đa 100 phần tử");
                  const values: Dict[] = [],
                    errors: number[] = [];
                  await concurrent(
                    items,
                    Math.min(env.parallel, Math.max(1, c.parallel || 1)),
                    async (item, i) => {
                      if (local.aborted) return;
                      try {
                        const child = await run(
                          next(step.id, "body"),
                          {
                            ...ctx,
                            variables: { ...ctx.variables },
                            loop: { item, index: i },
                          },
                          scope + "/" + step.key + "[" + i + "]",
                          target?.id,
                          local,
                        );
                        values[i] = child.variables;
                      } catch {
                        errors.push(i);
                      }
                    },
                  );
                  if (errors.length)
                    throw Error("Vòng lặp lỗi " + errors.join(", "));
                  output = values;
                  break;
                }
                case "file":
                  output = ctx.input;
                  break;
                case "notification":
                  if (!h.notify) throw Error("Cần worker đã duyệt");
                  await h.notify({ caseNo, steps: visited.size });
                  break;
                case "report":
                  output = { caseNo, steps: visited.size };
                  break;
                case "log":
                  output = clean(resolve(c.value, ctx));
                  break;
              }
              if (JSON.stringify(output)?.length > 4000000)
                throw Error("Output quá lớn");
              const { raw: _raw, binary: _bin, ...rest } = output || {};
              d.output = clean(limited(isHttp(step) ? rest : output));
            } catch (e: any) {
              fail = true;
              d.error = String(clean(e.message || "Lỗi bước")).slice(0, 250);
            }
            d.duration = Math.max(0, Math.round(now() - start));
            if (local.aborted) {
              d.status = deadline.signal.aborted ? "timed_out" : "cancelled";
              fail = true;
            } else if ((again || fail) && d.status === "passed")
              d.status = "failed";
            publish(d);
            if (!again || local.aborted) break;
            fail = false;
            await sleep(
              Math.min(
                10000,
                (c.backoff || 150) * 2 ** (attempt - 1) + Math.random() * 80,
              ),
              local,
            );
          }
          if (fail) throw Error("Bước lỗi");
          if (isHttp(step)) {
            const { raw: _raw, binary: _binary, ...fields } = output;
            output = fields;
          }
          ctx[step.key] = output;
          if (h.only) break;
          n = port === "next" ? target : next(step.id, port);
        }
        return ctx;
      };
      try {
        const first =
          h.only || h.from
            ? order.find((t) => t.key === (h.only || h.from))
            : plan.start;
        if (!first) throw Error("Không tìm thấy node");
        await run(first, context, "root");
        results[index] = "passed";
      } catch {
        results[index] = signal.aborted
          ? deadline.signal.aborted
            ? "timed_out"
            : "cancelled"
          : "failed";
        if (g.stopOnFailure) stop = true;
      }
      for (const n of order)
        if (!visited.has(n.key))
          publish({
            id: uid(),
            seq: 0,
            caseNo,
            scope: "root",
            key: n.key,
            attempt: 1,
            status: "skipped",
            duration: 0,
            checks: [],
            at: now(),
            source: "local",
          });
    });
  } finally {
    clearInterval(timer);
  }
  return {
    schemaVersion: 1,
    status: deadline.signal.aborted
      ? "timed_out"
      : signal.aborted
        ? "cancelled"
        : results.includes("failed")
          ? "failed"
          : "passed",
    duration: now() - begin,
    events,
    cases: results,
  };
}
