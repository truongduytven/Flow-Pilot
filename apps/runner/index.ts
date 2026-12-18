import { readFileSync, statSync } from "node:fs";
import { bundle, origin, isWrite, publicOnly } from "../../packages/contracts";
import { adapter, execute, compile, references } from "../../packages/engine";
import { format } from "../../packages/engine/report";
const [cmd, file, ...args] = process.argv.slice(2);
function opt(k: string) {
  const i = args.indexOf("--" + k);
  return i < 0 ? undefined : args[i + 1];
}
async function main() {
  if (!cmd || cmd === "help" || cmd === "--help") {
    console.log(
      "flowpilot validate|dry-run|run FILE --env mock [--report json|html|csv|junit] [--confirm-write ORIGIN]",
    );
    return;
  }
  if (!["run", "validate", "dry-run"].includes(cmd))
    throw Error("Lệnh không hợp lệ");
  if (statSync(file).size > 1000000) throw Error("File quá lớn");
  const { graph, environments } = bundle.parse(
    publicOnly(JSON.parse(readFileSync(file, "utf8"))),
  );
  const env = environments[opt("env") || "mock"],
    host = origin(env.base);
  compile(graph, env);
  if (cmd !== "run") {
    console.log("Hợp lệ", host, graph.nodes.map((n) => n.key).join(" → "));
    return;
  }
  const demo =
    env.base === "http://localhost:3000/fixtures/mock/insurance/dev" &&
    env.kind === "fixture";
  if (!demo && !process.env.FLOWPILOT_ORIGINS?.split(",").includes(host))
    throw Error("Cần FLOWPILOT_ORIGINS");
  if (!demo && graph.nodes.some(isWrite) && opt("confirm-write") !== host)
    throw Error("Xác nhận ghi bằng --confirm-write " + host);
  const secrets: Record<string, string> = {};
  for (const ref of [...references(graph), "secret.MOCK_KEY"])
    if (ref.startsWith("secret.")) {
      const k = ref.slice(7);
      if (process.env["FP_SECRET_" + k])
        secrets[k] = process.env["FP_SECRET_" + k]!;
    }
  const http = adapter();
  const result = await execute(graph, env, {
    secrets,
    http: (r, s) => {
      if (
        new URL(r.url).origin !== host ||
        !(
          process.env.FLOWPILOT_METHODS ||
          "GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS"
        )
          .split(",")
          .includes(r.method)
      )
        throw Error("Đích bị chặn");
      return http(r, s);
    },
  });
  console.log(format(result, opt("report") || "json"));
  process.exitCode = result.status === "passed" ? 0 : 1;
}
main().catch((e) => {
  console.error(
    "Cấu hình không hợp lệ",
    /^(Cần |Xác nhận|Thiếu biến)/.test(e.message)
      ? e.message
      : "Kiểm tra file và môi trường",
  );
  process.exitCode = 2;
});
