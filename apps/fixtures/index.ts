import { createServer } from "node:http";
import { fixtureHandler } from "./handler";
export function server() {
  return createServer(async (req, res) => {
    try {
      let text = "";
      for await (const chunk of req) {
        text += chunk;
        if (text.length > 16000) {
          res.writeHead(413).end();
          return;
        }
      }
      const request = new Request("http://127.0.0.1" + req.url, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: text || undefined,
      });
      const response = await fixtureHandler(request);
      res
        .writeHead(response.status, Object.fromEntries(response.headers))
        .end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(400).end();
    }
  });
}
if (process.argv[1]?.endsWith("fixtures/index.ts"))
  server().listen(3000, "127.0.0.1", () =>
    console.log("Dữ liệu mẫu · http://localhost:3000"),
  );
