import path from "node:path";
import { config } from "dotenv";
config({
  path: path.resolve(import.meta.dirname, "../../.env.local"),
  quiet: true,
});
export default {
  devIndicators: false,
  serverExternalPackages: ["pg"],
  outputFileTracingRoot: path.resolve(import.meta.dirname, "../.."),
  experimental: { externalDir: true },
  webpack(config) {
    config.cache = false;
    config.resolve.modules.push(
      path.resolve(import.meta.dirname, "../../node_modules"),
    );
    return config;
  },
};
