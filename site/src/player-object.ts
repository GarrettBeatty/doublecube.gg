import { DurableObject } from "cloudflare:workers";
import { PlayerRecord, type SavedPlayer, unknownPlayer } from "../../server/src/players.js";
import type { SeatGrant } from "../../server/src/protocol.js";

const PLAYER_KEY = "player";

/** One player on Cloudflare. Its name is the player's ID. */
export class PlayerObject extends DurableObject {
  private player: PlayerRecord | null;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    const saved = ctx.storage.kv.get<SavedPlayer>(PLAYER_KEY);
    this.player = saved ? new PlayerRecord(saved) : null;
  }

  create(secretHash: string): void {
    if (this.player) throw new Error("This player already exists.");
    this.player = PlayerRecord.create(secretHash, Date.now());
    this.store();
  }

  /** Returns null when there is no such player, or the secret is wrong. */
  seats(secretHash: string): SeatGrant[] | null {
    return this.player?.seats(secretHash) ?? null;
  }

  addSeat(seat: SeatGrant): void {
    if (!this.player) throw unknownPlayer();
    this.player.addSeat(seat, Date.now());
    this.store();
  }

  addDevice(secretHash: string): void {
    if (!this.player) throw unknownPlayer();
    this.player.addDevice(secretHash);
    this.store();
  }

  dropSeats(seatTokens: string[]): void {
    this.player?.dropSeats(seatTokens);
    this.store();
  }

  newMatches(): number {
    return this.player?.newMatches(Date.now()) ?? 0;
  }

  /** Afterwards, this is no different from a player who never existed. */
  async delete(): Promise<void> {
    this.player = null;
    await this.ctx.storage.deleteAll();
  }

  private store(): void {
    if (this.player) this.ctx.storage.kv.put(PLAYER_KEY, this.player.save());
  }
}
