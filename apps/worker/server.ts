import { config } from "dotenv";
import { workerServer } from "./handler";

// vercel dev launches this entrypoint from apps/worker. Production uses project env.
if (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "development") {
  config({ path: "../../.env.local", quiet: true });
}
workerServer().listen(Number(process.env.PORT || 8099));
