/** Cloudflare Durable Object location hints. */
export type LocationHint = "wnam" | "enam" | "sam" | "weur" | "eeur" | "apac" | "oc" | "afr" | "me";

/** The subset of request.cf needed to pick a coarse region, without keeping coordinates or cities. */
export interface RequestRegion {
  continent?: string;
  longitude?: string;
}

/** Coarse Cloudflare location hint derived from request.cf, or undefined when unknown. */
export function hintFromCf(cf?: RequestRegion): LocationHint | undefined {
  if (!cf) return undefined;
  const lon = cf.longitude ? Number(cf.longitude) : Number.NaN;
  switch (cf.continent) {
    case "NA":
      return !Number.isNaN(lon) && lon < -98 ? "wnam" : "enam";
    case "SA":
      return "sam";
    case "EU":
      return !Number.isNaN(lon) && lon > 18 ? "eeur" : "weur";
    case "AS":
      return !Number.isNaN(lon) && lon < 65 ? "me" : "apac";
    case "OC":
      return "oc";
    case "AF":
      return "afr";
    default:
      return undefined;
  }
}

const VALID_HINTS = new Set<LocationHint>(["wnam", "enam", "sam", "weur", "eeur", "apac", "oc", "afr", "me"]);

const MIDPOINTS: Record<string, LocationHint> = {
  "afr:wnam": "enam",
  "apac:enam": "wnam",
  "apac:weur": "eeur",
  "eeur:sam": "enam",
  "eeur:wnam": "enam",
  "enam:oc": "wnam",
  "me:wnam": "enam",
  "oc:weur": "eeur",
  "sam:weur": "enam",
  "weur:wnam": "enam",
};

/** Picks one Durable Object location hint for two players, or undefined when neither is known. */
export function chooseLocationHint(regions?: readonly (string | undefined)[]): LocationHint | undefined {
  const known = (regions ?? []).filter((r): r is LocationHint => VALID_HINTS.has(r as LocationHint));
  if (known.length === 0) return undefined;
  if (known.length === 1 || known[0] === known[1]) return known[0];
  return MIDPOINTS[[known[0], known[1]].sort().join(":")] ?? known[0];
}
