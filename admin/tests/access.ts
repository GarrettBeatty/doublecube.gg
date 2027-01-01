import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

export const settings = { teamDomain: "https://team.invalid", audience: "this-site", ownerEmail: "Owner@example.com" };

/** Signs tokens the way Cloudflare Access does, with keys made up for the test. */
export async function createSigner() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "key", alg: "RS256", use: "sig" }] });
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: settings.teamDomain, aud: ["this-site"], email: "owner@example.com", iat: now - 10, nbf: now - 10, exp: now + 600 };
  /** Changes to the claims of a good token. Undefined leaves one out. */
  const sign = (changes: Record<string, unknown> = {}) =>
    new SignJWT({ ...claims, ...changes }).setProtectedHeader({ alg: "RS256", kid: "key" }).sign(privateKey);
  return { keys, sign, now, publicKey };
}
