import { command } from "./lib";
import { cleanup } from "../src/cleanup";
await command(
  process.argv.includes("--production") ? "production" : "regular",
  (db) =>
    cleanup(
      db,
      !process.argv.includes("--apply") || process.argv.includes("--dry-run"),
    ),
);
