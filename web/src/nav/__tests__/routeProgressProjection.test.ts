import { describe, expect, it } from "vitest";
import { closestAlongRouteMeters, projectAlongRouteContinuous } from "../routeGeometry";
import type { LngLat } from "../types";

/**
 * The false-arrival geometry. Bill's bent route home (shaping stop Nov 30):
 * a rectangular loop whose final leg crosses the first leg. Driving the first
 * leg through the crossing, GPS jitter of a few meters can land nearer the
 * FINAL leg — the naive whole-line scan then jumps progress ~10km forward,
 * remaining collapses, and the app announces arrival halfway through the trip.
 *
 * Layout (Illinois lat ~40): east 4km, north 3km, west 4km, south through the
 * crossing at (-89.004, 40.000) down to the destination.
 */
function crossingLoopGeometry(): LngLat[] {
  return [
    [-89.02, 40.0], // start west of the crossing
    [-88.96, 40.0], // east end of leg 1 (~4.1km)
    [-88.96, 40.027], // north ~3km
    [-89.004, 40.027], // west ~3.7km
    [-89.004, 39.99], // south THROUGH the crossing at y=40.0 to destination
  ];
}

describe("naive projection jumps at self-crossings (false-arrival repro)", () => {
  it("whole-line scan jumps ~10km forward on GPS jitter near the crossing", () => {
    const g = crossingLoopGeometry();
    /* Driver is truly on leg 1 just east of the crossing; GPS noise pushes the
     * fix ~15m north — now closer to the final south leg (8.5m) than to his own. */
    const jittered: LngLat = [-89.0039, 40.000135];
    const proj = closestAlongRouteMeters(jittered, g);
    /* Naive scan picks the final leg — along in the ~11km range instead of ~1.4km.
     * This is the jump that collapsed remaining-distance and cried arrival. */
    expect(proj.alongMeters).toBeGreaterThan(9000);
  });

  it("continuous projection stays on the driver's real leg at the same spot", () => {
    const g = crossingLoopGeometry();
    const jittered: LngLat = [-89.0039, 40.000135];
    const proj = projectAlongRouteContinuous(jittered, g, 1400);
    expect(proj.continuous).toBe(true);
    expect(proj.alongMeters).toBeLessThan(2500);
    expect(proj.alongMeters).toBeGreaterThan(1000);
  });

  it("reseeds globally when the driver genuinely is far from the anchor (rejoin/reroute)", () => {
    const g = crossingLoopGeometry();
    /* Driver really is near the destination while the anchor says trip start —
     * a legitimate jump (rejoin far ahead) must still resolve globally. */
    const nearEnd: LngLat = [-89.004, 39.992];
    const proj = projectAlongRouteContinuous(nearEnd, g, 1400);
    expect(proj.continuous).toBe(false);
    expect(proj.alongMeters).toBeGreaterThan(11000);
  });

  it("accepts ordinary on-road positions within the window as continuous", () => {
    const g = crossingLoopGeometry();
    /* Mid-leg-1, a few meters off the line — normal driving noise, no crossing nearby. */
    const midLeg: LngLat = [-88.985, 40.00009];
    const proj = projectAlongRouteContinuous(midLeg, g, 2500);
    expect(proj.continuous).toBe(true);
    expect(proj.alongMeters).toBeGreaterThan(2500);
    expect(proj.alongMeters).toBeLessThan(4500);
  });
});
