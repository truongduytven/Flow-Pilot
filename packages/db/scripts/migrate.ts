import { command, migrate } from "./lib";
await command(
  process.argv.includes("--production") ? "production" : "regular",
  migrate,
);
