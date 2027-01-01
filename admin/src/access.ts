import { jwtVerify, type JWTVerifyGetKey } from "jose";

export interface AccessSettings {
  /** Such as https://something.cloudflareaccess.com */
  teamDomain: string;
  /** Says that a token was made for this site, and not for another one behind the same sign-in. */
  audience: string;
  ownerEmail: string;
}

/**
 * Whether Cloudflare Access let the owner through. Access already stands in front of this site, so this is for the day
 * that a setting is wrong or someone finds a way around it. Anything missing or unexpected means no.
 */
export async function isOwner(request: Request, settings: Partial<AccessSettings>, keys: JWTVerifyGetKey): Promise<boolean> {
  const { teamDomain, audience, ownerEmail } = settings;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!teamDomain || !audience || !ownerEmail || !token) return false;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: teamDomain,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat"],
    });
    return typeof payload.email === "string" && payload.email.toLowerCase() === ownerEmail.toLowerCase();
  } catch {
    return false;
  }
}

/** Access only sees that a browser is signed in, not which page sent the request. So other sites' pages are refused here. */
export function isFromThisSite(request: Request): boolean {
  const site = request.headers.get("Sec-Fetch-Site");
  return (
    request.headers.get("Origin") === new URL(request.url).origin &&
    (site === null || site === "same-origin") &&
    request.headers.get("Content-Type") === "application/json"
  );
}
