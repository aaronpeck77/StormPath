import { describe, expect, it } from "vitest";
import {
  runTripRefresh,
  shouldRunTripRefresh,
  TRIP_REFRESH_COOLDOWN_MS,
} from "../tripRefresh";

describe("runTripRefresh", () => {
  it("wakes the stuck pieces and restarts guidance last", () => {
    const order: string[] = [];
    runTripRefresh({
      resyncCamera: () => order.push("camera"),
      bumpMapFit: () => order.push("fit"),
      refreshTraffic: () => order.push("traffic"),
      refreshForecast: () => order.push("forecast"),
      restartGuidance: () => order.push("guidance"),
    });
    expect(order).toEqual(["camera", "fit", "traffic", "forecast", "guidance"]);
  });

  it("ignores a second tap while Core is still coming back", () => {
    expect(shouldRunTripRefresh(null, 1_000)).toBe(true);
    expect(shouldRunTripRefresh(1_000, 1_000 + TRIP_REFRESH_COOLDOWN_MS - 1)).toBe(false);
    expect(shouldRunTripRefresh(1_000, 1_000 + TRIP_REFRESH_COOLDOWN_MS)).toBe(true);
  });
});
