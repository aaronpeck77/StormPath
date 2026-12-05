import { describe, expect, it } from "vitest";
import {
  DRIVE_LINE_AHEAD_M,
  DRIVE_LINE_BEHIND_M,
  normalizeStoredRouteGeometry,
  polylineLengthMeters,
  routeLineGeometryForDriveDisplay,
  ROUTE_GEOMETRY_STORAGE_VERTICES_EXTREME,
  ROUTE_GEOMETRY_STORAGE_VERTICES_LONG,
  ROUTE_GEOMETRY_STORAGE_VERTICES_ULTRA,
} from "../routeGeometry";
import {
  EXTREME_TRIP_ROUTE_M,
  isLongTripRoute,
  isUltraLongTripRoute,
  LONG_TRIP_ROUTE_M,
  ULTRA_LONG_TRIP_ROUTE_M,
} from "../../utils/dataSaver";
import type { LngLat } from "../types";

/** Synthetic cross-country-ish polyline (~350+ mi). */
function longTestRoute(vertexCount: number): LngLat[] {
  const out: LngLat[] = [];
  for (let i = 0; i < vertexCount; i++) {
    const t = i / Math.max(1, vertexCount - 1);
    out.push([-96 + t * 18, 41 - t * 8]);
  }
  return out;
}

/** Dense polyline with approximate target length in meters (north-only segments). */
function routeWithLengthM(targetM: number, vertexCount: number): LngLat[] {
  const out: LngLat[] = [[-96, 41]];
  const segM = targetM / Math.max(1, vertexCount - 1);
  const latStep = segM / 111_320;
  for (let i = 1; i < vertexCount; i++) {
    const prev = out[out.length - 1]!;
    out.push([prev[0], prev[1] + latStep]);
  }
  return out;
}

describe("ultra-long route geometry", () => {
  it("detects ultra-long threshold near 300 mi", () => {
    expect(isUltraLongTripRoute(ULTRA_LONG_TRIP_ROUTE_M - 1)).toBe(false);
    expect(isUltraLongTripRoute(ULTRA_LONG_TRIP_ROUTE_M)).toBe(true);
  });

  it("caps stored geometry vertices on ultra-long routes", () => {
    const raw = longTestRoute(8_000);
    expect(polylineLengthMeters(raw)).toBeGreaterThan(ULTRA_LONG_TRIP_ROUTE_M);
    const stored = normalizeStoredRouteGeometry(raw);
    expect(stored.length).toBeLessThanOrEqual(ROUTE_GEOMETRY_STORAGE_VERTICES_ULTRA);
    expect(stored.length).toBeGreaterThan(10);
    expect(stored[0]).toEqual(raw[0]);
    expect(stored.at(-1)).toEqual(raw.at(-1));
  });

  it("caps stored geometry on 100+ mi long trips", () => {
    const raw = routeWithLengthM(LONG_TRIP_ROUTE_M + 50_000, 6_000);
    expect(isLongTripRoute(polylineLengthMeters(raw))).toBe(true);
    expect(isUltraLongTripRoute(polylineLengthMeters(raw))).toBe(false);
    const stored = normalizeStoredRouteGeometry(raw);
    expect(stored.length).toBeLessThanOrEqual(ROUTE_GEOMETRY_STORAGE_VERTICES_LONG);
    expect(stored.length).toBeGreaterThan(10);
  });

  it("uses highest storage cap on extreme trips", () => {
    const raw = routeWithLengthM(EXTREME_TRIP_ROUTE_M + 100_000, 17_000);
    const stored = normalizeStoredRouteGeometry(raw);
    expect(stored.length).toBeLessThanOrEqual(ROUTE_GEOMETRY_STORAGE_VERTICES_EXTREME);
    expect(stored.length).toBeGreaterThan(ROUTE_GEOMETRY_STORAGE_VERTICES_ULTRA);
  }, 60_000);

  it("leaves short routes untouched", () => {
    const short: LngLat[] = [
      [-87.62, 41.88],
      [-87.5, 41.9],
      [-87.4, 41.92],
    ];
    expect(normalizeStoredRouteGeometry(short)).toEqual(short);
  });

  it("keeps detail in the ahead window but still draws a coarse tail to the pin", () => {
    const totalM = LONG_TRIP_ROUTE_M + 200_000;
    const geometry = routeWithLengthM(totalM, 12_000);
    const userAlongM = totalM * 0.4;
    const slice = routeLineGeometryForDriveDisplay(geometry, userAlongM);
    const sliceLen = polylineLengthMeters(slice);
    /* The drawn line must reach the destination — a hard stub at the ~100 mi
     * live window read as "route cut short" (build 664). */
    expect(slice.at(-1)).toEqual(geometry.at(-1));
    expect(sliceLen).toBeGreaterThan(DRIVE_LINE_AHEAD_M + DRIVE_LINE_BEHIND_M + 5000);
    /* …but vertex count stays bounded — detail window + coarse tail only. */
    expect(slice.length).toBeLessThan(12_000);
  });

  it("uses a coarse tail when along is missing instead of a continent-scale dense line", () => {
    const totalM = EXTREME_TRIP_ROUTE_M + 50_000;
    const geometry = routeWithLengthM(totalM, 8_000);
    const slice = routeLineGeometryForDriveDisplay(geometry, null);
    expect(slice[0]).toEqual(geometry[0]);
    expect(slice.at(-1)).toEqual(geometry.at(-1));
    expect(polylineLengthMeters(slice)).toBeGreaterThan(DRIVE_LINE_AHEAD_M + DRIVE_LINE_BEHIND_M);
    expect(slice.length).toBeLessThan(4_000);
  });

  it("draws full remaining leg on short trips", () => {
    const geometry: LngLat[] = [
      [-87.62, 41.88],
      [-87.5, 41.9],
      [-87.4, 41.92],
      [-87.3, 41.94],
    ];
    const totalM = polylineLengthMeters(geometry);
    const userAlongM = totalM * 0.25;
    const slice = routeLineGeometryForDriveDisplay(geometry, userAlongM);
    expect(polylineLengthMeters(slice)).toBeCloseTo(totalM - userAlongM + DRIVE_LINE_BEHIND_M, -1);
  });
});
