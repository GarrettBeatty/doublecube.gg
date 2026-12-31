import { DurableObject } from "cloudflare:workers";
import { PresenceCounter } from "../../server/src/presence.js";

const PRESENCE_KEY = "presence";
const SAVE_DELAY_MS = 5_000;

/** The one place that knows how many people are around. */
export class LobbyObject extends DurableObject {
  private readonly presence: PresenceCounter;
  private isSaving = false;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.presence = new PresenceCounter(ctx.storage.kv.get<[string, number][]>(PRESENCE_KEY));
  }

  count(): number {
    return this.presence.count(Date.now());
  }

  checkIn(session: string): number {
    this.saveSoon();
    return this.presence.checkIn(session, Date.now());
  }

  /**
   * Cloudflare clears the memory of an object that has nothing to do for about ten seconds. Waiting a moment before
   * saving keeps it to one write for everybody who checks in meanwhile, and the pending timer keeps the memory alive.
   */
  private saveSoon(): void {
    if (this.isSaving) return;
    this.isSaving = true;
    setTimeout(() => {
      this.isSaving = false;
      this.ctx.storage.kv.put(PRESENCE_KEY, this.presence.save());
    }, SAVE_DELAY_MS);
  }
}
