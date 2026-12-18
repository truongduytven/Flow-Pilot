import { z } from "zod";
const store = globalThis as typeof globalThis & {
  customers?: Map<string, { name: string; expires: number }>;
};
const customers = (store.customers ??= new Map());
const claim = z.object({ policyNo: z.string(), amount: z.number().optional() });
export async function fixtureHandler(req: Request) {
  const url = new URL(req.url),
    path = url.pathname.replace(/^\/fixtures\/mock\/insurance\/dev\//, "");
  const json = (body: unknown, status = 200) =>
    Response.json(body, {
      status,
      headers: { "Cache-Control": "no-store", "X-Fixture": "FlowPilot" },
    });
  if (req.headers.has("x-mock-key") && req.headers.get("x-mock-key") !== "demo")
    return json({ code: "INVALID_KEY" }, 401);
  const scenario = req.headers.get("x-mock-scenario");
  if (Number(req.headers.get("content-length")) > 16000) return json({}, 413);
  const data = await req.json().catch(() => null);
  if (path === "claims" && req.method === "POST") {
    if (scenario === "server-error") return json({ code: "SERVER_ERROR" }, 500);
    const p = claim.safeParse(data);
    if (!p.success) return json({ code: "POLICY_REQUIRED" }, 422);
    if (p.data.policyNo === "HD-LOCK")
      return json({ success: false, code: "E001" });
    if (p.data.policyNo === "HD-DUP")
      return json({ code: "DUPLICATE_CLAIM" }, 409);
    return json(
      {
        success: true,
        data: { id: crypto.randomUUID(), amount: p.data.amount },
      },
      201,
    );
  }
  if (path === "login" && req.method === "POST")
    return json({ user: "demo", success: true });
  if (path === "retry")
    return json({ success: true }, req.headers.has("x-demo-retry") ? 200 : 503);
  if (path === "health") return json({ ok: true });
  for (const [id, c] of customers)
    if (c.expires < Date.now()) customers.delete(id);
  if (path === "customers") {
    if (req.method === "GET")
      return json({
        page: Number(url.searchParams.get("page") || 1),
        items: ["An", "Bình"],
      });
    if (
      req.method === "POST" &&
      z.uuid().safeParse(data?.id).success &&
      !customers.has(data.id) &&
      customers.size < 1000
    ) {
      customers.set(data.id, { name: "An", expires: Date.now() + 300000 });
      return json({ id: data.id, name: "An" }, 201);
    }
  }
  const id = path.split("/")[1],
    record = customers.get(id);
  if (/^customers\/[a-f0-9-]+$/.test(path) && record) {
    if (req.method === "DELETE") {
      customers.delete(id);
      return new Response(null, { status: 204 });
    }
    if (req.method === "PATCH" && data?.name === "Minh") record.name = "Minh";
    return json({ id, name: record.name });
  }
  return json({ code: "NOT_FOUND" }, 404);
}
