import { parseCode } from "../../../server/src/api";

/** What an address such as /j/ABCD2345/2 is about, or null for every other one. */
export function readLink(path: string): { code: string; number: number } | null {
  const [, code, number] = /\/j\/([^/?#]+)(?:\/(\d+))?\/?$/.exec(path) ?? [];
  const parsed = code && parseCode(code);
  return parsed ? { code: parsed, number: Number(number ?? 0) } : null;
}
