import { Container } from "@cloudflare/containers";

export interface Env {
  GNUBG: DurableObjectNamespace<GnubgContainer>;
  /** Shared secret required in X-Gnubg-Key so only DoubleCube's Worker can call this container. */
  GNUBG_KEY: string;
}

/** One GNU Backgammon container instance. Scales to zero after 2 minutes of inactivity. */
export class GnubgContainer extends Container<Env> {
  defaultPort = 8080;
  sleepAfter = "2m";
}

const POOL_SIZE = 2;
let nextSlot = 0;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!env.GNUBG_KEY || request.headers.get("X-Gnubg-Key") !== env.GNUBG_KEY) {
      return new Response("Not found", { status: 404 });
    }
    const { pathname } = new URL(request.url);
    if (request.method !== "POST" || pathname !== "/analyze") {
      return new Response("Not found", { status: 404 });
    }
    const slot = `pool-${nextSlot++ % POOL_SIZE}`;
    const stub = env.GNUBG.getByName(slot);
    return stub.fetch(request);
  },
};
