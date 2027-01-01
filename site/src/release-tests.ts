import { type Directory, identify } from "../../server/src/api.js";
import { hashSecret } from "../../server/src/players.js";
import { removeGame } from "./archive.js";

/**
 * Every release plays a game on the site it has just published, and takes it out of the database again, so that it isn't
 * counted: DELETE /api/games/{id}, as a player who was in the game, with the release's key in X-Release-Key.
 *
 * Each release makes a new key and publishes only its hash, so the key is lost when the release ends. A site published
 * without one removes nothing. Returns null for any other request, which then gets the same answer as if this didn't exist.
 */
export async function removeTestGame(request: Request, keyHash: string, directory: Directory, database: D1Database): Promise<Response | null> {
  const gameId = /^\/api\/games\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1];
  const key = request.headers.get("X-Release-Key");
  if (request.method !== "DELETE" || !gameId || !key || !keyHash || (await hashSecret(key)) !== keyHash) return null;
  const player = await identify(request, directory).catch(() => null);
  if (!player) return null;
  await removeGame(database, player.id, decodeURIComponent(gameId));
  return Response.json({});
}
