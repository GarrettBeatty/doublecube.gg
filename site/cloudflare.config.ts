import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "doublecube",
    entrypoint,
    compatibilityDate: "2026-12-17",
    domains: ["doublecube.gg"],
    // Also at doublecube.<account>.workers.dev, for when the domain has trouble. Off unless asked for.
    workersDev: true,
    assets: { runWorkerFirst: ["/Build/*.br", "/api/*", "/ws/*", "/j/*"] },
    exports: {
      MatchObject: exports.durableObject({ storage: "sqlite" }),
      LobbyObject: exports.durableObject({ storage: "sqlite" }),
      PlayerObject: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      MATCHES: bindings.durableObject({ worker: "doublecube", exportName: "MatchObject" }),
      LOBBY: bindings.durableObject({ worker: "doublecube", exportName: "LobbyObject" }),
      PLAYERS: bindings.durableObject({ worker: "doublecube", exportName: "PlayerObject" }),
      // Per visitor address and minute
      CREATE_LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 10, period: 60 } }),
      LOOKUP_LIMIT: bindings.rateLimit({ namespace: "1002", simple: { limit: 40, period: 60 } }),
      ROUTINE_LIMIT: bindings.rateLimit({ namespace: "1003", simple: { limit: 600, period: 60 } }),
    },
  },
});
