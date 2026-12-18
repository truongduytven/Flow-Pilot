import { command, migrate, migrations } from "./lib";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
const config = "packages/db/drizzle.config.ts";
execFileSync("pnpm", ["exec", "drizzle-kit", "check", "--config=" + config], {
  stdio: "inherit",
});
const tmp = mkdtempSync(".drift-");
try {
  const out = join(tmp, "drizzle"),
    cfg = join(tmp, "drizzle.config.ts");
  cpSync("packages/db/drizzle", out, { recursive: true });
  writeFileSync(
    cfg,
    readFileSync(config, "utf8").replace("./packages/db/drizzle", "./" + out),
  );
  execFileSync("pnpm", ["exec", "drizzle-kit", "generate", "--config=" + cfg], {
    stdio: ["ignore", "inherit", "inherit"],
    timeout: 30000,
  });
  const generated = JSON.parse(
    readFileSync(join(out, "meta/_journal.json"), "utf8"),
  );
  if (generated.entries.length !== migrations.length)
    throw Error("Schema đã đổi nhưng chưa sinh migration");
} finally {
  rmSync(tmp, { recursive: true });
}
await command("test", migrate);
