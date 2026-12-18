import { createServer } from "node:http";
import { transaction } from "../../packages/db/src/client";
import { queueReady } from "../../packages/db/src/heartbeat";
import { webhook } from "./jobs";

export function workerServer() {
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "GET" && req.url === "/ready") {
      try {
        const ready = await queueReady();
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ ready }));
      } catch {
        res.writeHead(503).end();
      }
      return;
    }
    if (process.env.WORKER_ENABLED !== "true") return res.writeHead(404).end();
    try {
      if (
        req.method !== "POST" ||
        !/^\/hook\/[\w-]{8,100}$/.test(req.url || "")
      )
        return res.writeHead(404).end();
      let text = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        text += chunk;
        if (Buffer.byteLength(text) > 32768) return res.writeHead(413).end();
      }
      const ok = await transaction((db) =>
        webhook(
          db,
          req.url!.slice(6),
          text,
          String(req.headers["x-timestamp"]),
          String(req.headers["x-signature"]),
        ),
      );
      res.writeHead(ok ? 202 : 403).end();
    } catch {
      res.writeHead(400).end();
    }
  });
}
