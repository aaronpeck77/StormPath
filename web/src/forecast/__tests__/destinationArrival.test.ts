import { describe, it, expect } from "vitest";
import { deriveDestinationArrival } from "../destinationArrival";
import type { RouteForecast, RouteHourlyInterval } from "../../services/tomorrowIo";

function iv(over: Partial<RouteHourlyInterval>): RouteHourlyInterval {
  return {
    etaMinutes: 60,
    lat: 39.7,
    lng: -89.6,
    tempF: 43,
    precipIntensityMmh: 0,
    precipProbability: 0,
    windSpeedMph: 8,
    windGustMph: 12,
    weatherCode: 1000,
    wetRoadMm: 0,
    ...over,
  };
}

function forecast(intervals: RouteHourlyInterval[]): RouteForecast {
  return { fetchedAt: Date.now(), intervals };
}

describe("deriveDestinationArrival", () => {
  it("answers from the final (max-eta) interval", () => {
    const m = deriveDestinationArrival({
      forecast: forecast([iv({ etaMinutes: 30, tempF: 50 }), iv({ etaMinutes: 120, tempF: 43 })]),
      destinationLabel: "Springfield, IL",
      etaMinutes: 120,
    });
    expect(m).not.toBeNull();
    expect(m!.tempF).toBe(43);
    expect(m!.destinationLabel).toBe("Springfield, IL");
    expect(m!.arriveClockLabel).toMatch(/\d{1,2}:\d{2}/);
  });

  it("returns null without forecast coverage or a label", () => {
    expect(deriveDestinationArrival({ forecast: null, destinationLabel: "X", etaMinutes: 60 })).toBeNull();
    expect(
      deriveDestinationArrival({ forecast: forecast([iv({})]), destinationLabel: "", etaMinutes: 60 })
    ).toBeNull();
  });

  it("refuses to label a short corridor as the destination", () => {
    // Corridor ends at 20 min but the trip is 3 hours — not the destination.
    const m = deriveDestinationArrival({
      forecast: forecast([iv({ etaMinutes: 20 })]),
      destinationLabel: "Denver, CO",
      etaMinutes: 180,
    });
    expect(m).toBeNull();
  });

  it("accepts corridor coverage within slack of the trip eta", () => {
    const m = deriveDestinationArrival({
      forecast: forecast([iv({ etaMinutes: 100 })]),
      destinationLabel: "Denver, CO",
      etaMinutes: 120,
    });
    expect(m).not.toBeNull();
  });

  it("only surfaces wind when it matters to a driver", () => {
    const calm = deriveDestinationArrival({
      forecast: forecast([iv({ windSpeedMph: 6, windGustMph: 9 })]),
      destinationLabel: "X",
      etaMinutes: 60,
    });
    expect(calm!.windLine).toBeNull();
    const gusty = deriveDestinationArrival({
      forecast: forecast([iv({ windSpeedMph: 14, windGustMph: 28 })]),
      destinationLabel: "X",
      etaMinutes: 60,
    });
    expect(gusty!.windLine).toBe("Wind 14 mph · gusts 28 mph");
  });

  it("uses driver-facing winter wording for icy codes", () => {
    const m = deriveDestinationArrival({
      forecast: forecast([iv({ weatherCode: 6001 })]),
      destinationLabel: "X",
      etaMinutes: 60,
    });
    expect(m!.headline).toMatch(/freezing rain/i);
  });
});
