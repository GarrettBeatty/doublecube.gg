import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "doublecube",
    entrypoint,
    compatibilityDate: "2026-12-17",
    domains: ["doublecube.gg"],
    assets: { runWorkerFirst: ["/Build/*.br"] },
    env: { ASSETS: bindings.assets() },
  },
});
