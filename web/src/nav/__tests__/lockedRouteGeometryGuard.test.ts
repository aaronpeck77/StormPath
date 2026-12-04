import { describe, expect, it } from "vitest";
import { lockedRouteShouldAvoidMotorway } from "../driveAlwaysAhead";
import {
  nativeGeometryApplyPolicy,
  nativeRouteChangedShouldForce,
  rejectedCoreRouteChangedOutcome,
  rerouteAsksForTurnAlreadyMissed,
  routeGeometryAgreesWithLocked,
  shouldAdoptNativeRouteGeometry,
  shouldFeedNativeProgressToUi,
  shouldForceAdoptOffRouteNativeGeometry,
  shouldReplaceGoPolylineOnNativeAdopt,
} from "../lockedRouteGeometryGuard";
import type { LngLat } from "../types";

describe("lockedRouteShouldAvoidMotorway", () => {
  it("avoids motorways for hazardSmart / balanced roles", () => {
    expect(
      lockedRouteShouldAvoidMotorway(
        { id: "r-b", role: "hazardSmart", baseEtaMinutes: 40 },
        [
          { id: "r-a", baseEtaMinutes: 30 },
          { id: "r-b", baseEtaMinutes: 40 },
        ]
      )
    ).toBe(true);
  });

  it("avoids motorways when the locked leg is slower than the plan's fastest", () => {
    // Preferred / trail blue preview can promote a slower corridor without a backroads role.
    expect(
      lockedRouteShouldAvoidMotorway(
        { id: "r-b", role: "fastest", baseEtaMinutes: 42 },
        [
          { id: "r-a", baseEtaMinutes: 30 },
          { id: "r-b", baseEtaMinutes: 42 },
        ]
      )
    ).toBe(true);
  });

  it("keeps a Main lock on motorways after a detour makes that leg slower", () => {
    expect(
      lockedRouteShouldAvoidMotorway(
        { id: "r-a", role: "fastest", baseEtaMinutes: 55 },
        [
          { id: "r-a", baseEtaMinutes: 55 },
          { id: "r-b", baseEtaMinutes: 40 },
        ]
      )
    ).toBe(false);
  });

  it("allows motorways when the locked leg is the fastest", () => {
    expect(
      lockedRouteShouldAvoidMotorway(
        { id: "r-a", role: "fastest", baseEtaMinutes: 30 },
        [
          { id: "r-a", baseEtaMinutes: 30 },
          { id: "r-b", baseEtaMinutes: 42 },
        ]
      )
    ).toBe(false);
  });
});

describe("routeGeometryAgreesWithLocked", () => {
  const locked: LngLat[] = [
    [-86.78, 36.16],
    [-86.79, 36.17],
    [-86.8, 36.18],
    [-86.81, 36.19],
  ];

  it("accepts a candidate that tracks the locked corridor", () => {
    const candidate: LngLat[] = locked.map(([lng, lat]) => [lng + 0.0002, lat + 0.0001]);
    expect(routeGeometryAgreesWithLocked(candidate, locked)).toBe(true);
  });

  it("rejects a highway fork that shares ends but diverges in the middle", () => {
    const candidate: LngLat[] = [
      locked[0]!,
      [-86.7, 36.165], // far east interstate swing
      [-86.65, 36.175],
      locked[locked.length - 1]!,
    ];
    expect(routeGeometryAgreesWithLocked(candidate, locked)).toBe(false);
  });
});

describe("shouldAdoptNativeRouteGeometry", () => {
  const locked: LngLat[] = [
    [-86.78, 36.16],
    [-86.79, 36.17],
    [-86.8, 36.18],
    [-86.81, 36.19],
  ];
  const fastestFork: LngLat[] = [
    locked[0]!,
    [-86.7, 36.165],
    [-86.65, 36.175],
    locked[locked.length - 1]!,
  ];

  it("rejects session-start Core fastest that diverges from Go lock", () => {
    expect(shouldAdoptNativeRouteGeometry(fastestFork, locked, false)).toBe(false);
  });

  it("accepts mid-trip force even when geometry diverges", () => {
    expect(shouldAdoptNativeRouteGeometry(fastestFork, locked, true)).toBe(true);
  });

  it("accepts Core geometry that tracks the Go lock without force", () => {
    const refined = locked.map(([lng, lat]) => [lng + 0.0001, lat] as LngLat);
    expect(shouldAdoptNativeRouteGeometry(refined, locked, false)).toBe(true);
  });

  it("relaxes agreement only for an emit answering our own restart", () => {
    /* Parallel street ~500m east of the lock for most of the way — fails the
     * strict 55%@450m tier but passes the relaxed 40%@800m tier. A restart
     * we initiated (replan/edit) expects this kind of divergence. */
    const parallel: LngLat[] = [
      locked[0]!,
      [-86.786, 36.165],
      [-86.806, 36.175],
      [-86.816, 36.185],
      locked[locked.length - 1]!,
    ];
    expect(shouldAdoptNativeRouteGeometry(parallel, locked, false)).toBe(false);
    expect(shouldAdoptNativeRouteGeometry(parallel, locked, false, true)).toBe(true);
  });

  it("still rejects a wildly divergent corridor even after our restart", () => {
    expect(shouldAdoptNativeRouteGeometry(fastestFork, locked, false, true)).toBe(false);
  });
});

describe("shouldForceAdoptOffRouteNativeGeometry", () => {
  const locked: LngLat[] = [
    [-86.78, 36.16],
    [-86.79, 36.17],
    [-86.8, 36.18],
  ];

  it("is false while the driver is still on the Go lock (session-start steal)", () => {
    expect(
      shouldForceAdoptOffRouteNativeGeometry({
        candidate: [
          locked[0]!,
          [-86.7, 36.165],
          locked[locked.length - 1]!,
        ],
        locked,
        userLngLat: locked[1],
      })
    ).toBe(false);
  });

  it("is true when the new line starts back at the missed turn and still reaches the car", () => {
    const lat = 36.14;
    const lng = -86.74;
    const back = 300 / (111320 * Math.cos((lat * Math.PI) / 180));
    const user: LngLat = [lng, lat];
    expect(
      shouldForceAdoptOffRouteNativeGeometry({
        candidate: [
          [lng - back, lat],
          user,
          [lng + back, lat],
        ],
        locked,
        userLngLat: user,
      })
    ).toBe(true);
  });

  it("is true when the driver left the lock and Core starts near GPS", () => {
    const user: LngLat = [-86.74, 36.14];
    expect(
      shouldForceAdoptOffRouteNativeGeometry({
        candidate: [user, [-86.73, 36.13], [-86.72, 36.12]],
        locked,
        userLngLat: user,
      })
    ).toBe(true);
  });

  it("does not treat an overpass-sized slip as leaving the road", () => {
    const lat = 38.63;
    const lng = -90.2;
    const north = 400 / 111320;
    const east30 = 30 / (111320 * Math.cos((lat * Math.PI) / 180));
    const road: LngLat[] = [
      [lng, lat],
      [lng, lat + north],
    ];
    const slipped: LngLat = [lng + east30, lat + north / 2];
    expect(
      shouldForceAdoptOffRouteNativeGeometry({
        candidate: [slipped, [slipped[0] + east30, slipped[1]]],
        locked: road,
        userLngLat: slipped,
      })
    ).toBe(false);
  });
});

describe("rerouteAsksForTurnAlreadyMissed", () => {
  const lat = 38.63;
  const lng = -90.2;
  const north = 200 / 111320;
  const east = 200 / (111320 * Math.cos((lat * Math.PI) / 180));
  const user: LngLat = [lng, lat];

  it("keeps the lock when the replacement turns and the car is still going straight", () => {
    expect(
      rerouteAsksForTurnAlreadyMissed({
        geometry: [user, [lng + east, lat]],
        userLngLat: user,
        travelHeadingDeg: 0,
      })
    ).toBe(true);
  });

  it("allows a replacement that continues the way the car is pointing", () => {
    expect(
      rerouteAsksForTurnAlreadyMissed({
        geometry: [user, [lng, lat + north]],
        userLngLat: user,
        travelHeadingDeg: 0,
      })
    ).toBe(false);
  });
});

describe("nativeRouteChangedShouldForce", () => {
  it("does not force later Core emits while still on the Go lock", () => {
    expect(
      nativeRouteChangedShouldForce({
        isFirstRouteChanged: false,
        driverAlreadyOffLockedCorridor: false,
      })
    ).toBe(false);
  });

  it("never forces a mid-trip emit, even when the driver left the lock (hard lock)", () => {
    /* Build 564: force-adopting Core's mid-trip reroute silently replaced the
     * locked route — the "app changed my route behind my back" failure. Disagreeing
     * geometry is rejected so DIY can rejoin or offer choices instead. */
    expect(
      nativeRouteChangedShouldForce({
        isFirstRouteChanged: false,
        driverAlreadyOffLockedCorridor: true,
      })
    ).toBe(false);
    expect(
      nativeRouteChangedShouldForce({
        isFirstRouteChanged: false,
        driverAlreadyOffLockedCorridor: true,
        driverPrefersAlternate: true,
      })
    ).toBe(false);
  });

  it("does not steal Go-locked B on the first session emit", () => {
    expect(
      nativeRouteChangedShouldForce({
        isFirstRouteChanged: true,
        driverAlreadyOffLockedCorridor: false,
      })
    ).toBe(false);
  });

  it("forces the first emit only if already off the lock", () => {
    expect(
      nativeRouteChangedShouldForce({
        isFirstRouteChanged: true,
        driverAlreadyOffLockedCorridor: true,
      })
    ).toBe(true);
  });

  it("still forces the first emit for an alternate driver already off the lock", () => {
    expect(
      nativeRouteChangedShouldForce({
        isFirstRouteChanged: true,
        driverAlreadyOffLockedCorridor: true,
        driverPrefersAlternate: true,
      })
    ).toBe(true);
  });

  it("still forces the first emit for a fastest driver already off the lock", () => {
    expect(
      nativeRouteChangedShouldForce({
        isFirstRouteChanged: true,
        driverAlreadyOffLockedCorridor: true,
        driverPrefersAlternate: false,
      })
    ).toBe(true);
  });
});

describe("nativeGeometryApplyPolicy", () => {
  it("does not reset along or collapse A/B/C on session-start adopt", () => {
    expect(nativeGeometryApplyPolicy(false)).toEqual({
      resetAlongHold: false,
      collapsePlanToLocked: false,
    });
  });

  it("resets along and collapses only on mid-trip force", () => {
    expect(nativeGeometryApplyPolicy(true)).toEqual({
      resetAlongHold: true,
      collapsePlanToLocked: true,
    });
  });
});

describe("shouldReplaceGoPolylineOnNativeAdopt", () => {
  it("keeps the Go polyline on session-start Core refine", () => {
    expect(shouldReplaceGoPolylineOnNativeAdopt(false, true)).toBe(false);
  });

  it("replaces when there is no Go lock yet, or on mid-trip force", () => {
    expect(shouldReplaceGoPolylineOnNativeAdopt(false, false)).toBe(true);
    expect(shouldReplaceGoPolylineOnNativeAdopt(true, true)).toBe(true);
  });
});

describe("shouldFeedNativeProgressToUi", () => {
  it("ignores Core puck/alongM when the Go lock rejected Core geometry", () => {
    expect(
      shouldFeedNativeProgressToUi({ abandoned: true, corridorAdopted: false })
    ).toBe(false);
    expect(
      shouldFeedNativeProgressToUi({ abandoned: false, corridorAdopted: false })
    ).toBe(false);
  });

  it("feeds Core progress only after the corridor is adopted", () => {
    expect(
      shouldFeedNativeProgressToUi({ abandoned: false, corridorAdopted: true })
    ).toBe(true);
  });
});

describe("rejectedCoreRouteChangedOutcome", () => {
  it("keeps Core alive when the session-start emit is rejected", () => {
    /* Core may still own a later off-route reroute — do not strand it. */
    expect(rejectedCoreRouteChangedOutcome(true)).toBe("keep");
  });

  it("abandons the trip to DIY on a rejected mid-trip reroute", () => {
    /* Core is navigating a corridor we refused to draw; DIY must be allowed to
     * plan instead of riding stale steps on the old lock. */
    expect(rejectedCoreRouteChangedOutcome(false)).toBe("abandon");
  });
});
