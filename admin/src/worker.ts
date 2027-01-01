import { createRemoteJWKSet, type JWTVerifyGetKey } from "jose";
import type { LobbyObject } from "../../site/src/lobby-object.ts";
import type { MatchObject } from "../../site/src/match-object.ts";
import { handle } from "./app.ts";

interface Env {
  LIVE_DATABASE: D1Database;
  LIVE_MATCHES: DurableObjectNamespace<MatchObject>;
  LIVE_LOBBY: DurableObjectNamespace<LobbyObject>;
  STAGING_DATABASE: D1Database;
  STAGING_MATCHES: DurableObjectNamespace<MatchObject>;
  STAGING_LOBBY: DurableObjectNamespace<LobbyObject>;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUDIENCE?: string;
  OWNER_EMAIL?: string;
}

/** Kept between requests, because it remembers the keys it fetched. */
let keys: JWTVerifyGetKey | null = null;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { ACCESS_TEAM_DOMAIN: teamDomain, ACCESS_AUDIENCE: audience, OWNER_EMAIL: ownerEmail } = env;
    if (teamDomain) keys ??= createRemoteJWKSet(new URL("/cdn-cgi/access/certs", teamDomain));
    return handle(request, {
      settings: { teamDomain, audience, ownerEmail },
      keys: keys ?? (() => Promise.reject(new Error("Access isn't set up."))),
      places: {
        live: { database: env.LIVE_DATABASE, matches: env.LIVE_MATCHES, lobby: env.LIVE_LOBBY, address: "https://doublecube.gg" },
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
