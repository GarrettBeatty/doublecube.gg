import { createLocalJWKSet } from "jose";
import type { LobbyObject } from "../../site/src/lobby-object.ts";
import type { MatchObject } from "../../site/src/match-object.ts";
import { handle } from "../src/app.ts";

interface Env {
  STAGING_DATABASE: D1Database;
  STAGING_MATCHES: DurableObjectNamespace<MatchObject>;
  STAGING_LOBBY: DurableObjectNamespace<LobbyObject>;
  /** The public half of a key that run.mjs makes for one trial. */
  TRIAL_KEYS: string;
}

/** The dashboard with staging only, and a made-up sign-in. It exists for the minute that `npm run try` takes. */
export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, {
      settings: { teamDomain: "https://trial.invalid", audience: "trial", ownerEmail: "owner@trial.invalid" },
      keys: createLocalJWKSet(JSON.parse(env.TRIAL_KEYS)),
      places: {
        staging: {
          database: env.STAGING_DATABASE,
          matches: env.STAGING_MATCHES,
          lobby: env.STAGING_LOBBY,
          address: "https://doublecube-staging.beatty.workers.dev",
        },
      },
    });
  },
};
