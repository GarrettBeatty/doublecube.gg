import { Capacitor } from "@capacitor/core";
import { parseCode } from "../../../server/src/api";

/** What an address such as /j/ABCD2345/2 is about, or null for every other one. */
export function readLink(path: string): { code: string; number: number } | null {
  const [, code, number] = /\/j\/([^/?#]+)(?:\/(\d+))?\/?$/.exec(path) ?? [];
  const parsed = code && parseCode(code);
  return parsed ? { code: parsed, number: Number(number ?? 0) } : null;
}

/** The link that this page was opened with. */
export const currentLink = () => readLink(location.pathname) ?? readLink(`/j/${new URLSearchParams(location.search).get("match")}`);

/** Where a match, or one of its games, opens in this game. The phone apps have only one page, and no /j/. */
export function matchAddress(code: string, number = 0, isReview = false): string {
  const path = number ? `${code}/${number}` : code;
  if (Capacitor.isNativePlatform()) return `${location.pathname}?match=${path}${isReview ? "&review=1" : ""}`;
  return `/j/${path}${isReview ? "?review=1" : ""}`;
}

/** Another mode of this game, such as "?mode=opponent". */
export const boardAddress = (query: string) => (location.pathname.startsWith("/j/") ? "/board" : location.pathname) + query;
