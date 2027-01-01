import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

/** `--mode staging` is a separate copy with its own matches and players, for trying a release before it goes live. */
export default defineConfig(({ mode }) => {
  const isStaging = mode === "staging";
  const name = isStaging ? "doublecube-staging" : "doublecube";
  // Everything for pairing strangers is built. Whether doublecube.gg does it is for the owner to decide (docs/STATUS.md).
  const findOpponent = isStaging || mode === "development" ? "on" : "off";
  const limits = isStaging ? "200" : "100";
  return {
    worker: {
      name,
      entrypoint,
      compatibilityDate: "2026-12-17",
      // Lets the site Worker reach the separate doublecube-gnubg container Worker on the same account.
      compatibilityFlags: ["global_fetch_strictly_public"],
      // One address each, because browsers keep saved games separately for every address.
      domains: isStaging ? [] : ["doublecube.gg"],
      workersDev: isStaging,
      // Errors only. Every request's address would include invite codes, which let anyone take a seat.
      observability: { enabled: true, redactQueryString: true, logs: { enabled: true, invocationLogs: false } },
      assets: { runWorkerFirst: ["/api/*", "/ws/*", "/j/*", "/a/*"] },
      exports: {
        MatchObject: exports.durableObject({ storage: "sqlite" }),
        LobbyObject: exports.durableObject({ storage: "sqlite" }),
        PlayerObject: exports.durableObject({ storage: "sqlite" }),
        MatchmakerObject: exports.durableObject({ storage: "sqlite" }),
      },
      env: {
        ASSETS: bindings.assets(),
        // Its tables are in migrations/.
        DATABASE: bindings.d1(
          isStaging
            ? { name: "doublecube-staging", id: "59312e52-54f2-4941-b036-e07cfe22eab5" }
            : { name: "doublecube", id: "e5d923ec-d6ef-4bfc-b79c-27020cb78f67" },
        ),
        MATCHES: bindings.durableObject({ worker: name, exportName: "MatchObject" }),
        LOBBY: bindings.durableObject({ worker: name, exportName: "LobbyObject" }),
        PLAYERS: bindings.durableObject({ worker: name, exportName: "PlayerObject" }),
        MATCHMAKER: bindings.durableObject({ worker: name, exportName: "MatchmakerObject" }),
        FIND_OPPONENT: bindings.text(findOpponent),
        // Only on staging until the owner has approved the privacy policy (docs/STATUS.md). It also needs
        // GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, both as secrets. Without them it stays off. First apply
        // migrations/0003_sign_in.sql. Once players have signed in, don't just switch it off: deleting a profile would
        // then leave behind how they signed in.
        SIGN_IN: bindings.text(isStaging ? "on" : "off"),
        // Set by the publish workflow, see src/release-tests.ts.
        RELEASE_KEY_HASH: bindings.text(process.env.RELEASE_KEY_HASH ?? ""),
        // Per visitor address and minute
        CREATE_LIMIT: bindings.rateLimit({ namespace: `${limits}1`, simple: { limit: 10, period: 60 } }),
        LOOKUP_LIMIT: bindings.rateLimit({ namespace: `${limits}2`, simple: { limit: 80, period: 60 } }),
        ROUTINE_LIMIT: bindings.rateLimit({ namespace: `${limits}3`, simple: { limit: 600, period: 60 } }),
        HISTORY_LIMIT: bindings.rateLimit({ namespace: `${limits}4`, simple: { limit: 120, period: 60 } }),
        CRASH_LIMIT: bindings.rateLimit({ namespace: `${limits}5`, simple: { limit: 10, period: 60 } }),
        // For all visitors together, at each of Cloudflare's locations
        ALL_CRASHES_LIMIT: bindings.rateLimit({ namespace: `${limits}6`, simple: { limit: 60, period: 60 } }),
      },
    },
  };
});
