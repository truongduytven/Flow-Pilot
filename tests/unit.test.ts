import { describe, it, expect, vi } from "vitest";
import {
  graph,
  fixture,
  bundle,
  type Dict,
  type Step,
  publicOnly,
} from "../packages/contracts";
import { templates, claims } from "../packages/contracts/templates";
import {
  execute,
  compile,
  resolve,
  mapping,
  get,
  rule,
  convert,
  Debugger,
  request,
  adapter,
} from "../packages/engine";
import { format, diff, metadata } from "../packages/engine/report";
import {
  collection,
  appendTemplates,
  template,
} from "../packages/contracts/transfer";
import { signed } from "../apps/worker/jobs";
import { notify, permittedAddress } from "../apps/worker/network";
import { createHmac } from "node:crypto";
import sample from "../examples/claims.flowpilot.json";
const http = async () => ({
  status: 201,
  body: { data: { id: "id", amount: 1250000 } },
  bytes: 0,
  headers: {},
});
function make(nodes: [string, Step["type"], Dict?][], edges: string[]) {
  return graph.parse({
    schemaVersion: 1,
    name: "test",
    cases: [{ label: "test", input: {} }],
    nodes: nodes.map(([key, type, config = {}]) => ({
      id: key,
      key,
      type,
      config,
      position: { x: 0, y: 0 },
    })),
    edges: edges.map((e, i) => {
      const [source, target, port = "next"] = e.split(" ");
      return { id: "e" + i, source, target, port };
    }),
  });
}
describe("graph", () => {
  it("roundtrip", () => expect(bundle.parse(sample).graph).toEqual(claims));
  it("chu trình, key, port, thiếu biến", () => {
    for (const change of [
      (g: any) => (g.edges[0].port = "wrong"),
      (g: any) => (g.edges[2].target = "start"),
      (g: any) => (g.nodes[1].key = "start"),
      (g: any) => (g.nodes[1].config.body = "{{input.missing}}"),
      (g: any) => (g.nodes[1].config.path = "//evil.org"),
    ]) {
      const g = structuredClone(claims);
      change(g);
      expect(() => compile(g, fixture)).toThrow();
    }
  });
  it("If chỉ chạy nhánh đúng, merge, fallback", async () => {
    const g = make(
      [
        ["a", "start"],
        ["b", "if", { left: 1, op: "eq", right: 1 }],
        ["c", "log"],
        ["d", "log"],
        ["e", "merge"],
        ["f", "end"],
      ],
      ["a b", "b c true", "b d false", "c e", "d e", "e f"],
    );
    const r = await execute(g, fixture, { http });
    expect(r.status).toBe("passed");
    expect(r.events.find((e) => e.key === "d")?.status).toBe("skipped");
    g.nodes.at(-1)!.config.value = "{{d.value}}";
    expect(() => compile(g, fixture)).toThrow();
    g.nodes.at(-1)!.config.value = "{{d.value ?? null}}";
    expect(compile(g, fixture).order).toHaveLength(6);
  });
  it("song song và biến độc lập", async () => {
    const g = make(
      [
        ["a", "start"],
        ["b", "parallel", { branches: ["x", "y"], merge: "e" }],
        ["c", "set", { name: "x", value: 1 }],
        ["d", "set", { name: "x", value: 2 }],
        ["e", "merge"],
        ["f", "end"],
      ],
      ["a b", "b c x", "b d y", "c e", "d e", "e f"],
    );
    let output: any;
    const r = await execute(g, fixture, {
      http,
      emit: (e) => {
        if (e.key === "e") output = e.output;
      },
    });
    expect(r.status).toBe("passed");
    expect(output.x.variables.x).toBe(1);
    expect(output.y.variables.x).toBe(2);
  });
  it("loop lồng, giới hạn", async () => {
    const g = make(
      [
        ["a", "start"],
        ["b", "loop", { items: [1, 2] }],
        ["c", "loop", { items: [3, 4] }],
        ["d", "log", { value: "{{loop.item}}" }],
        ["e", "end"],
        ["f", "end"],
        ["z", "end"],
      ],
      ["a b", "b c body", "b z", "c d body", "c e", "d f"],
    );
    expect(
      (await execute(g, fixture, { http })).events.filter((e) => e.key === "d"),
    ).toHaveLength(4);
    g.nodes[1].config.items = Array(101).fill(0);
    expect((await execute(g, fixture, { http })).status).toBe("failed");
  });
  it("abort, deadline", async () => {
    const g = make(
      [
        ["a", "start"],
        ["b", "delay", { ms: 5000 }],
        ["c", "end"],
      ],
      ["a b", "b c"],
    );
    const abort = new AbortController();
    const p = execute(g, fixture, { http, signal: abort.signal });
    setTimeout(() => abort.abort(), 10);
    expect((await p).status).toBe("cancelled");
    expect(
      (await execute(g, { ...fixture, timeout: 100 }, { http })).status,
    ).toBe("timed_out");
  });
  it("debug không gửi lặp", async () => {
    const debug = new Debugger(),
      send = vi.fn(async () => ({ ...(await http()), status: 200 })),
      g = structuredClone(templates.login);
    g.nodes[1].breakpoint = true;
    let times = 0;
    debug.onPause = () => debug.resume({}, times++ === 0);
    expect((await execute(g, fixture, { http: send, debug })).status).toBe(
      "passed",
    );
    expect(times).toBe(2);
    expect(send).toHaveBeenCalledOnce();
  });
  it("giữ số 0, false, null, Unicode và kiểm tra kiểu", () => {
    for (const v of [0, false, null, "", "Hồ sơ", [false]])
      expect(resolve("{{input.x}}", { input: { x: v } })).toEqual(v);
    expect(
      get({ headers: { "content-type": "json" } }, "headers.Content-Type"),
    ).toBe("json");
    expect(() => convert("", "number")).toThrow();
    expect(() => convert("2025-02-29", "date")).toThrow();
    expect(
      mapping({ customer: { dob: "2000-01-01" }, premium: "0" }, [
        { from: "customer.dob", to: "birth", op: "date" },
        { from: "premium", to: "value", op: "number" },
      ]),
    ).toEqual({ birth: "01/01/2000", value: 0 });
    expect(
      rule(
        {
          or: [
            { and: [{ left: 0, op: "eq", right: "0" }] },
            { left: null, op: "null" },
          ],
        },
        {},
      ),
    ).toBe(true);
    expect(() => get({}, "constructor")).toThrow();
  });
  it("giữ prefix và chặn header ngoài MockForge", () => {
    const n = structuredClone(claims.nodes[1]);
    n.config.path = "/claims/{{input.id}}";
    const r = request(
      n,
      { ...fixture, kind: "dev" },
      { input: { id: "a/b" }, case: { scenario: "success" } },
      "id",
    );
    expect(r.url).toBe(fixture.base + "/claims/a%2Fb");
    expect(r.headers).toEqual({});
  });
  it("không gửi lại POST, tách lỗi mạng, JSON và lọc secret", async () => {
    const send = vi.fn(async () => {
      throw Error("CORS");
    });
    const g = structuredClone(templates.login);
    g.nodes[1].config.retries = 3;
    g.nodes[1].config.headers = { Authorization: "Bearer {{secret.KEY}}" };
    const logs: any[] = [];
    const r = await execute(g, fixture, {
      http: send,
      secrets: { KEY: "UNIQUE_MARKER" },
      emit: (e) => logs.push(e),
    });
    expect(send).toHaveBeenCalledOnce();
    expect(r.events[1].http).toBeUndefined();
    expect(JSON.stringify(logs)).not.toContain("UNIQUE_MARKER");
    expect(() => publicOnly({ authorization: "UNIQUE_MARKER" })).toThrow();
    expect(format(r, "junit")).toContain("<failure");
    expect(metadata(r.events[1]).error).toBe("Bước lỗi");
    const bad = adapter(
      async () =>
        new Response("{", { headers: { "Content-Type": "application/json" } }),
    );
    await expect(
      bad(
        { url: fixture.base, method: "GET", headers: {}, format: "json" },
        new AbortController().signal,
      ),
    ).rejects.toThrow("JSON");
  });
  it("đồng bộ, diff, không chạy template", () => {
    const data = collection(
      JSON.stringify({
        schemaVersion: 1,
        project: {
          slug: "test",
          envs: [{ id: "e", slug: "dev" }],
          routes: [
            {
              id: "x",
              path: "/claims",
              method: "POST",
              sample: { body: "{}" },
              configs: {
                e: {
                  cases: [
                    { on: true, status: 201, slug: "ok", body: "{{uuid}}" },
                  ],
                },
              },
            },
          ],
        },
      }),
    );
    expect(data.items[0].scenarios[0].body).toBe("{{uuid}}");
    const g = structuredClone(claims);
    g.nodes[1].config = template(data.items[0]);
    g.nodes[1].config.path = "/custom";
    const before = structuredClone(g.nodes);
    expect(appendTemplates(g, data.items)).toEqual(before);
    expect(appendTemplates(g, [])).toEqual(before);
    const next = appendTemplates(g, [
      { ...data.items[0], key: "mock/test/dev/y" },
    ]);
    expect(next.slice(0, -1)).toEqual(before);
    expect(next.at(-1)?.config.path).toBe("/claims");
    expect(
      diff([{ id: 1, t: 2 }, { id: 2 }], [{ id: 2 }, { id: 1 }], ["t"], "id"),
    ).toEqual([]);
  });
  it("worker giới hạn IP, webhook và đích thông báo giả", async () => {
    for (const addr of [
      "127.0.0.1",
      "10.1.1.1",
      "169.254.169.254",
      "::1",
      "::ffff:127.0.0.1",
    ])
      expect(permittedAddress(addr)).toBe(false);
    const time = String(Math.floor(Date.now() / 1000)),
      sig = createHmac("sha256", "mock")
        .update(time + ".{}")
        .digest("hex");
    expect(signed("{}", time, sig, "mock")).toBe(true);
    expect(signed("{}", "1000000000", sig, "mock")).toBe(false);
    vi.stubEnv("TELEGRAM_TOKEN", "demo");
    vi.stubEnv("TELEGRAM_CHAT", "demo");
    const post = vi.fn(async () => new Response("ok"));
    await notify({ caseNo: 1, steps: 3 }, post);
    expect(post).toHaveBeenCalledOnce();
    vi.unstubAllEnvs();
  });
});
it("chặn secret trong path kể cả placeholder có khoảng trắng", () => {
  const g = structuredClone(claims);
  g.nodes[1].config.path = "/{{ secret.X }}";
  expect(() => compile(g, fixture)).toThrow("secret");
});
it("import API và roundtrip Postman/Bruno cơ bản", async () => {
  const { exportCollection, snippets } =
    await import("../packages/contracts/transfer");
  const open = collection(
    'openapi: 3.0.0\ninfo: { title: test }\npaths:\n  /items:\n    get:\n      responses:\n        "200": { description: ok }',
  );
  expect(open.items[0].method).toBe("GET");
  for (const bruno of [true, false])
    expect(
      collection(exportCollection(claims, "https://test.example", bruno))
        .items[0].path,
    ).toBe("/claims");
  const s = snippets(
    {
      method: "GET",
      headers: { Authorization: "Bearer {{secret.KEY}}" },
      path: "/items",
    },
    "https://test.example",
  );
  expect(s.curl).toContain("FP_SECRET_KEY");
  expect(s.fetch).toContain("process.env.FP_SECRET_KEY");
});

it("HTTP worker khi tắt vẫn báo trạng thái và từ chối webhook", async () => {
  const { workerServer } = await import("../apps/worker/handler");
  const server = workerServer();
  vi.stubEnv("WORKER_ENABLED", "false");
  try {
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string") throw Error("Thiếu port test");
    const base = "http://127.0.0.1:" + address.port;
    const result = await fetch(base + "/ready");
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ ready: false });
    expect(
      (await fetch(base + "/hook/private-test", { method: "POST" })).status,
    ).toBe(404);
  } finally {
    server.close();
    vi.unstubAllEnvs();
  }
});
