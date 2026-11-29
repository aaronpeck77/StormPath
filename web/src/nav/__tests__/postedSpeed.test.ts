import { describe, expect, it } from "vitest";
import { mapboxMaxSpeedToMph, postedSpeedMphAt } from "../postedSpeed";
import type { NavRoute } from "../types";

describe("mapboxMaxSpeedToMph", () => {
  it("parses mph and km/h", () => {
    expect(mapboxMaxSpeedToMph({ speed: 55, unit: "mph" })).toBe(55);
    expect(mapboxMaxSpeedToMph({ speed: 90, unit: "km/h" })).toBe(56);
  });

  it("returns null for unknown, unlimited, or missing unit", () => {
    expect(mapboxMaxSpeedToMph("unknown")).toBeNull();
    expect(mapboxMaxSpeedToMph({ unlimited: true })).toBeNull();
    expect(mapboxMaxSpeedToMph(null)).toBeNull();
    expect(mapboxMaxSpeedToMph({ speed: 70 })).toBeNull();
  });
});

describe("postedSpeedMphAt", () => {
  const route: Pick<NavRoute, "postedSpeedSamples"> = {
    postedSpeedSamples: [
      { alongMeters: 0, mph: 35 },
      { alongMeters: 500, mph: 55 },
      { alongMeters: 2000, mph: 65 },
    ],
  };

  it("returns limit for the active segment", () => {
    expect(postedSpeedMphAt(route, 0)).toBe(35);
    expect(postedSpeedMphAt(route, 499)).toBe(35);
    expect(postedSpeedMphAt(route, 500)).toBe(55);
    expect(postedSpeedMphAt(route, 1500)).toBe(55);
    expect(postedSpeedMphAt(route, 2500)).toBe(65);
  });

  it("returns null when route has no samples", () => {
    expect(postedSpeedMphAt(undefined, 100)).toBeNull();
    expect(postedSpeedMphAt({}, 100)).toBeNull();
  });

  it("never forward-fills a stale limit across unknown coverage (build-564 regression)", () => {
    /* Highway 55 annotated, then coverage goes unknown entering town — the sign
     * must blank, not hold 55 through the whole 30 zone. */
    const gappy: Pick<NavRoute, "postedSpeedSamples"> = {
      postedSpeedSamples: [
        { alongMeters: 0, mph: 55 },
        { alongMeters: 1000, mph: 0 },
        { alongMeters: 3000, mph: 30 },
      ],
    };
    expect(postedSpeedMphAt(gappy, 500)).toBe(55);
    expect(postedSpeedMphAt(gappy, 1500)).toBeNull();
    expect(postedSpeedMphAt(gappy, 2999)).toBeNull();
    expect(postedSpeedMphAt(gappy, 3000)).toBe(30);
  });

  it("blanks when the route STARTS in unknown coverage", () => {
    const startsUnknown: Pick<NavRoute, "postedSpeedSamples"> = {
      postedSpeedSamples: [
        { alongMeters: 0, mph: 0 },
        { alongMeters: 800, mph: 45 },
      ],
    };
    expect(postedSpeedMphAt(startsUnknown, 0)).toBeNull();
    expect(postedSpeedMphAt(startsUnknown, 400)).toBeNull();
    expect(postedSpeedMphAt(startsUnknown, 800)).toBe(45);
  });
});
