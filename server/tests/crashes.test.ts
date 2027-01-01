import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { describeCrash, MAX_CRASH_BYTES } from "../src/crashes.js";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";

describe("a crash in the log", () => {
  it("says what happened, where, and in which game and browser", () => {
    const stack = "at Update (https://doublecube.gg/Build/WebGL.framework.js.br:10:203)\nat https://doublecube.gg/Build/WebGL.wasm.br:wasm-function[12]:0x4a2";
    expect(describeCrash({ message: "RuntimeError: unreachable", stack, version: "0.1.0+c71bcdf", isLoading: true }, IPHONE)).toBe(
      "Browser crash while loading, game 0.1.0+c71bcdf, Safari 27 on iPhone: RuntimeError: unreachable | " +
        "at Update (WebGL.framework.js.br:10:203) | at WebGL.wasm.br:wasm-function[12]:0x4a2",
    );
    expect(describeCrash({ message: "Oops" }, `${WINDOWS} Edg/150.0.0.0`)).toBe(
      "Browser crash while playing, game of unknown version, Edge 150 on Windows: Oops",
    );
    expect(describeCrash({ message: "Oops" }, WINDOWS)).toContain("Chrome 150 on Windows");
    expect(describeCrash({ message: "Oops" }, "curl\nsecret")).toContain("unknown browser on an unknown system: Oops");
  });

  it.each([
    ["an invite code", "No match ABC234 here", "ABC234"],
    ["an invite link", "at https://doublecube.gg/play?invite=abc234:70:5", "abc234"],
    ["the path of an invite link", "GET /j/abc234 failed", "abc234"],
    ["the path of a match", "wss://doublecube.gg/ws/match/ABC234 closed", "ABC234"],
    ["a seat token", "seat 0b7e1c9a-1111-4222-8333-123456789abc is gone", "0b7e1c9a"],
    ["a hash", `hash ${"0a1b".repeat(16)}`, "0a1b"],
    ["a name in quotes", 'Can\'t parse {"playerName":"Garrett"}', "Garrett"],
    ["a name whose quote was cut off", "Can't draw 'Garre", "Garre"],
    ["an email address", "for someone@example.com", "someone"],
    ["an internet address", "from 203.0.113.9", "203.0"],
  ])("leaves out %s", (_, text, secret) => {
    const line = describeCrash({ message: text, stack: text }, IPHONE);
    expect(line).not.toContain(secret);
  });

  it("stays one short line, whatever is sent", () => {
    const line = describeCrash({ message: "a\nFake entry\u2028\u001b[31m", stack: "b ".repeat(2000), version: "1\n2" }, IPHONE);
    expect(line).not.toMatch(/[\n\u2028\u001b]/);
    expect(line.length).toBeLessThan(2000);
    for (const message of [undefined, 5, "", " "]) expect(() => describeCrash({ message }, IPHONE)).toThrow();
  });
});

describe("the script on the game's page", () => {
  class HTMLScriptElement {
    constructor(public src: string) {}
  }

  function openPage(origin = "https://doublecube.gg", globals = {}) {
    const listeners: Record<string, (event: object) => void> = {};
    const reports: { message: string; stack: string; version: string; isLoading: boolean }[] = [];
    const addresses: string[] = [];
    const board: { firstChild: object | null } = { firstChild: null };
    const page = {
      HTMLScriptElement,
      URL,
      Error,
      location: { origin },
      document: { currentScript: { dataset: { commit: "+abc" } }, getElementById: () => board },
      console: { error: () => {} } as { error(...values: unknown[]): void },
      addEventListener: (name: string, listener: (event: object) => void) => (listeners[name] = listener),
      fetch: async (address: string, { body }: { body: string }) => {
        expect(body.length).toBeLessThanOrEqual(MAX_CRASH_BYTES);
        addresses.push(address);
        reports.push(JSON.parse(body));
      },
      ...globals,
    };
    runInNewContext(readFileSync(new URL("../../site/crashes.js", import.meta.url), "utf8"), page);
    return { page, listeners, reports, addresses, board };
  }

  it("reports errors while loading and while playing", () => {
    const { page, listeners, reports, board } = openPage();
    listeners.error({ target: new HTMLScriptElement("https://doublecube.gg/assets/board-1a2b.js") });
    board.firstChild = {};
    page.console.error("TypeError: Oops\n  at update (board.js:1:20)\n");
    expect(reports).toMatchObject([
      { message: "Couldn't load board-1a2b.js", version: "board+abc", isLoading: true },
      { message: "TypeError: Oops", stack: "  at update (board.js:1:20)", isLoading: false },
    ]);
  });

  it("reports to doublecube.gg from the phone apps, which have no server at their own address", () => {
    for (const origin of ["capacitor://localhost", "https://localhost"]) {
      const { listeners, reports, addresses } = openPage(origin, { Capacitor: { isNativePlatform: () => true } });
      listeners.error({ target: new HTMLScriptElement(`${origin}/assets/board-1a2b.js`) });
      expect(reports).toMatchObject([{ message: "Couldn't load board-1a2b.js", version: "app+abc" }]);
      expect(addresses).toEqual(["https://doublecube.gg/api/crashes"]);
    }
    const { page, addresses } = openPage();
    page.console.error("Oops");
    expect(addresses).toEqual(["/api/crashes"]);
  });

  it("never sends the part of an address that holds an invite code", () => {
    const { listeners, reports } = openPage();
    const error = Object.assign(new Error("Oops"), { stack: "Error: Oops\nat https://doublecube.gg/play?invite=ABC234:70:5" });
    listeners.error({ error });
    expect(reports).toMatchObject([{ message: "Error: Oops", stack: "\nat https://doublecube.gg/play:70:5" }]);
  });

  it("reports each error once, and only a few", () => {
    const { page, listeners, reports } = openPage();
    const error = new Error("first");
    listeners.unhandledrejection({ reason: error });
    page.console.error(error);
    expect(reports).toHaveLength(1);
    for (let i = 0; i < 20; i++) page.console.error(`problem ${i} ${"x ".repeat(9000)}\n${"y ".repeat(9000)}`);
    expect(reports).toHaveLength(5);
  });

  it("ignores extensions, other sites' scripts, and downloads broken off by leaving", () => {
    const { listeners, reports } = openPage();
    listeners.unhandledrejection({ reason: Object.assign(new Error("a"), { stack: "at chrome-extension://abc/x.js:1:1" }) });
    listeners.error({ target: new HTMLScriptElement("https://example.com/ad.js") });
    listeners.error({ message: "Script error.", filename: "" });
    listeners.pagehide({});
    listeners.unhandledrejection({ reason: new Error("b") });
    expect(reports).toEqual([]);
  });
});
