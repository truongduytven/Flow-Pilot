import { origin, type Dict, type Env, type Step, safeTree } from "../contracts";
import { resolve } from "./expressions";
export type RequestSpec = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: any;
  format: string;
};
export type Http = (
  r: RequestSpec,
  s: AbortSignal,
) => Promise<{
  body: any;
  status: number;
  headers: Record<string, string>;
  bytes: number;
  raw?: string;
  binary?: Blob;
}>;
export function request(n: Step, env: Env, ctx: Dict, id: string): RequestSpec {
  const c = n.config,
    base = env.base.replace(/\/+$/, ""),
    path = resolve(c.path, ctx, true);
  const u = new URL(base + path);
  if (
    u.origin !== origin(base) ||
    !u.href.startsWith(base + "/") ||
    /\/\.\.?(\/|$)/.test(path)
  )
    throw Error("URL ngoài phạm vi");
  for (const [k, v] of Object.entries(resolve(c.query || {}, ctx)))
    u.searchParams.append(k, String(v));
  const headers = new Headers(resolve(c.headers || {}, ctx));
  headers.delete("X-Mock-Key");
  headers.delete("X-Mock-Scenario");
  if (n.type === "mockforge" && ["mock", "fixture"].includes(env.kind)) {
    const scenario = resolve(c.scenario, ctx);
    if (scenario) headers.set("X-Mock-Scenario", scenario);
    if (env.kind === "mock" && env.mockKey) {
      if (!ctx.secret.MOCK_KEY) throw Error("Thiếu MOCK_KEY");
      headers.set("X-Mock-Key", ctx.secret.MOCK_KEY);
    }
  }
  if (c.idempotent) headers.set("Idempotency-Key", id);
  return {
    url: u.href,
    method: c.method,
    headers: Object.fromEntries(headers),
    body: ["GET", "HEAD"].includes(c.method) ? undefined : resolve(c.body, ctx),
    format: c.format || "json",
  };
}
export function adapter(send: typeof fetch = fetch): Http {
  return async (r, signal) => {
    const headers = new Headers(r.headers);
    let body: BodyInit | undefined;
    if (r.body !== undefined) {
      if (r.format === "form") body = new URLSearchParams(r.body);
      else if (r.format === "multipart") {
        const form = new FormData();
        for (const [k, v] of Object.entries(r.body))
          form.append(k, v as string);
        body = form;
        headers.delete("content-type");
      } else if (r.format === "text") body = String(r.body);
      else {
        body = JSON.stringify(r.body);
        if (!headers.has("content-type"))
          headers.set("content-type", "application/json");
      }
    }
    const res = await send(r.url, {
      method: r.method,
      body,
      headers,
      signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    const reader = res.body?.getReader(),
      chunks: Uint8Array<ArrayBuffer>[] = [];
    let bytes = 0;
    while (reader) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > 2097152) {
        await reader.cancel();
        throw Error("Response vượt 2 MB");
      }
      chunks.push(new Uint8Array(chunk.value));
    }
    const type = res.headers.get("content-type") || "",
      data = new Blob(chunks, { type });
    const raw = await data.text(),
      json = /json/i.test(type);
    let value: any = raw;
    if (json && raw) {
      try {
        value = JSON.parse(raw);
      } catch {
        throw Error("JSON phản hồi không hợp lệ");
      }
      safeTree(value);
    }
    return {
      status: res.status,
      bytes,
      headers: Object.fromEntries(
        [...res.headers].filter(([k]) =>
          /^(content-type|content-length|date|x-request-id|x-mock-scenario|etag|cache-control|retry-after)$/i.test(
            k,
          ),
        ),
      ),
      body: value,
      raw,
      ...(!json && !/text/.test(type) && bytes ? { binary: data } : {}),
    };
  };
}
