import { describe, expect, it } from "vitest";
import { MESSAGE_BURST, MessageLimit, MESSAGES_PER_SECOND, visitorOf } from "../src/limits.js";

describe("limits", () => {
  it("stops a connection that floods, and lets it go on at a normal pace", () => {
    const limit = new MessageLimit();
    const [flood, other] = [{}, {}];
    const send = (connection: object, count: number, now: number) =>
      Array.from({ length: count }, () => limit.allows(connection, now)).filter(Boolean).length;
    expect(send(flood, MESSAGE_BURST + 5, 1000)).toBe(MESSAGE_BURST);
    expect(send(other, 1, 1000)).toBe(1);
    expect(send(flood, MESSAGES_PER_SECOND + 5, 2000)).toBe(MESSAGES_PER_SECOND);
    expect(send(flood, MESSAGE_BURST + 5, 10_000_000)).toBe(MESSAGE_BURST);
  });

  it("counts a whole block of IPv6 addresses as one visitor", () => {
    expect(visitorOf("203.0.113.9")).toBe("203.0.113.9");
    expect(visitorOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
    expect(visitorOf("2001:0DB8:0001:2::6")).toBe("2001:db8:1:2");
    expect(visitorOf("2001:db8::6")).toBe("2001:db8:0:0");
    expect(visitorOf("::1")).toBe("0:0:0:0");
    expect(visitorOf("unknown")).toBe("unknown");
  });
});
