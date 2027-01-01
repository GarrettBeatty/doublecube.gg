import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };
import * as trialEntrypoint from "./trial/worker.ts" with { type: "cf-worker" };

const database = (name: string, id: string) => bindings.d1({ name, id });
const matches = (worker: string) => bindings.durableObject({ worker, exportName: "MatchObject" });
const lobby = (worker: string) => bindings.durableObject({ worker, exportName: "LobbyObject" });

// The same databases as in site/cloudflare.config.ts
const staging = {
  STAGING_DATABASE: database("doublecube-staging", "59312e52-54f2-4941-b036-e07cfe22eab5"),
  STAGING_MATCHES: matches("doublecube-staging"),
  STAGING_LOBBY: lobby("doublecube-staging"),
};
const live = {
  LIVE_DATABASE: database("doublecube", "e5d923ec-d6ef-4bfc-b79c-27020cb78f67"),
  LIVE_MATCHES: matches("doublecube"),
  LIVE_LOBBY: lobby("doublecube"),
};

const common = {
  compatibilityDate: "2026-12-17",
  // So that the health check reaches the sites the way visitors do.
  compatibilityFlags: ["global_fetch_strictly_public"],
  previewUrls: false,
  observability: { enabled: true, redactQueryString: true, logs: { enabled: true, invocationLogs: false } },
};

/** `--mode trial` is a short-lived copy for `npm run try`. It can't reach the live site, and accepts only the test's own key. */
export default defineConfig(({ mode }) =>
  mode === "trial"
    ? {
        worker: {
          ...common,
          name: "doublecube-admin-trial",
          entrypoint: trialEntrypoint,
          workersDev: true,
          env: { ...staging, TRIAL_KEYS: bindings.secret() },
        },
      }
    : {
        worker: {
          ...common,
          name: "doublecube-admin",
          entrypoint,
          // Cloudflare Access guards this address. Any other way in would go around it.
          domains: ["admin.doublecube.gg"],
          workersDev: false,
          env: {
            ...live,
            ...staging,
            // Secret only because this repository is public. README.md says where each one comes from.
            ACCESS_TEAM_DOMAIN: bindings.secret(),
            ACCESS_AUDIENCE: bindings.secret(),
            OWNER_EMAIL: bindings.secret(),
          },
        },
      },
);
