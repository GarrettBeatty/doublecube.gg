import { describe, expect, it } from "vitest";
import { chooseLocationHint, hintFromCf } from "../../site/src/location.js";

describe("location hints", () => {
  it("maps Cloudflare continents and longitudes to coarse Durable Object hints", () => {
    expect(hintFromCf(undefined)).toBeUndefined();
    expect(hintFromCf({})).toBeUndefined();
    expect(hintFromCf({ continent: "NA", longitude: "-122.4" })).toBe("wnam");
    expect(hintFromCf({ continent: "NA", longitude: "-80.2" })).toBe("enam");
    expect(hintFromCf({ continent: "NA" })).toBe("enam");
    expect(hintFromCf({ continent: "SA", longitude: "-46.6" })).toBe("sam");
    expect(hintFromCf({ continent: "EU", longitude: "-0.1" })).toBe("weur");
    expect(hintFromCf({ continent: "EU", longitude: "24.9" })).toBe("eeur");
    expect(hintFromCf({ continent: "AS", longitude: "55.3" })).toBe("me");
    expect(hintFromCf({ continent: "AS", longitude: "139.7" })).toBe("apac");
    expect(hintFromCf({ continent: "OC", longitude: "151.2" })).toBe("oc");
    expect(hintFromCf({ continent: "AF", longitude: "18.4" })).toBe("afr");
  });

  it("picks a shared hint, a midpoint for distant pairs, or undefined when unknown", () => {
    expect(chooseLocationHint(undefined)).toBeUndefined();
    expect(chooseLocationHint([undefined, undefined])).toBeUndefined();
    expect(chooseLocationHint(["unknown", undefined])).toBeUndefined();
    expect(chooseLocationHint(["enam", undefined])).toBe("enam");
    expect(chooseLocationHint([undefined, "weur"])).toBe("weur");
    expect(chooseLocationHint(["enam", "enam"])).toBe("enam");
    expect(chooseLocationHint(["wnam", "weur"])).toBe("enam");
    expect(chooseLocationHint(["weur", "wnam"])).toBe("enam");
    expect(chooseLocationHint(["enam", "apac"])).toBe("wnam");
    expect(chooseLocationHint(["wnam", "enam"])).toBe("wnam");
  });
});
