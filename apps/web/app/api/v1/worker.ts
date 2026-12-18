import { queueReady } from "../../../../../packages/db/src/heartbeat";

// Only invoked by the Node route handler, after releasing its DB connection.
export async function workerReady() {
  if (process.env.WORKER_ENABLED !== "true") return false;
  const base = process.env.WORKER_URL;
  try {
    // The standalone pnpm/Compose setup shares the queue's database directly.
    if (!base) return !process.env.VERCEL && (await queueReady());
    const url = new URL("ready", base.endsWith("/") ? base : base + "/");
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    return response.ok && (await response.json()).ready === true;
  } catch {
    // Browser Runner is independent of the optional background service.
    return false;
  }
}
