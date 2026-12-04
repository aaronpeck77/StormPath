import { headingDeltaDegrees } from "./forwardRoutePick";
import {
  closestPointOnPolyline,
  haversineMeters,
  initialBearingDegrees,
  pointAtAlongMeters,
  polylineLengthMeters,
} from "./routeGeometry";
import type { LngLat } from "./types";

/** Sample spacing along a candidate polyline when comparing to the Go-locked corridor. */
export const LOCKED_ROUTE_AGREE_SAMPLE_STEP_M = 400;
/** A sample counts as "on corridor" when within this of the locked line. */
export const LOCKED_ROUTE_AGREE_MAX_LATERAL_M = 450;
/** Fraction of candidate samples that must sit on the locked corridor. */
export const LOCKED_ROUTE_AGREE_MIN_FRACTION = 0.55;
/**
 * Relaxed tier for emits that answer a restart WE initiated (replan / edit):
 * Core recomputes without our rejoin waypoints, so a legitimately different
 * same-destination corridor is expected — adopt it so phone, voice, and car
 * stay on one line. A wildly divergent corridor still fails (loop guard).
 */
export const LOCKED_ROUTE_AGREE_RELAXED_LATERAL_M = 800;
export const LOCKED_ROUTE_AGREE_RELAXED_MIN_FRACTION = 0.4;

/**
 * True when `candidate` largely follows the same corridor as `locked`.
 * Used to reject Mapbox Core "fastest" geometry that would silently replace a
 * preferred Go-locked (often no-interstate) blue line at session start.
 */
export function routeGeometryAgreesWithLocked(
  candidate: LngLat[],
  locked: LngLat[],
  opts?: {
    sampleStepM?: number;
    maxLateralM?: number;
    minAgreeFraction?: number;
  }
): boolean {
  if (candidate.length < 2 || locked.length < 2) return false;
  const totalM = polylineLengthMeters(candidate);
  if (totalM < 80) {
    const mid = candidate[Math.floor(candidate.length / 2)]!;
    return closestPointOnPolyline(mid, locked).lateralMetersApprox <= (opts?.maxLateralM ?? LOCKED_ROUTE_AGREE_MAX_LATERAL_M);
  }
  const step = Math.max(opts?.sampleStepM ?? LOCKED_ROUTE_AGREE_SAMPLE_STEP_M, totalM / 48);
  const maxLateral = opts?.maxLateralM ?? LOCKED_ROUTE_AGREE_MAX_LATERAL_M;
  const minFrac = opts?.minAgreeFraction ?? LOCKED_ROUTE_AGREE_MIN_FRACTION;
  let hits = 0;
  let checks = 0;
  for (let d = 0; d <= totalM; d += step) {
    const pt = pointAtAlongMeters(candidate, d);
    checks++;
    if (closestPointOnPolyline(pt, locked).lateralMetersApprox <= maxLateral) hits++;
  }
  /* Also require endpoints near the locked corridor so a highway fork with a shared
   * first mile doesn't count as agreement. */
  const startLat = closestPointOnPolyline(candidate[0]!, locked).lateralMetersApprox;
  const endLat = closestPointOnPolyline(candidate[candidate.length - 1]!, locked).lateralMetersApprox;
  if (startLat > maxLateral * 2 || endLat > maxLateral * 2) return false;
  /* Midpoint divergence catches "same ends, interstate middle" swaps. */
  const midPt = pointAtAlongMeters(candidate, totalM / 2);
  const lockedMid = pointAtAlongMeters(locked, polylineLengthMeters(locked) / 2);
  if (haversineMeters(midPt, lockedMid) > maxLateral * 3) {
    if (closestPointOnPolyline(midPt, locked).lateralMetersApprox > maxLateral) return false;
  }
  return checks > 0 && hits / checks >= minFrac;
}

/**
 * Whether to install Core / soft-restart geometry onto the Go lock.
 * Mid-trip reroutes pass `force`. Session-start Core "fastest" without force is
 * rejected when it diverges from the corridor the driver locked at Go.
 */
/**
 * Mid-trip Core reroute from the driver's GPS (left the Go lock).
 * Session-start "fastest" steal starts on the locked corridor — this must stay false then.
 */
/**
 * Adopt a Core reroute only after the car is clearly off the lock.
 * An overpass or a tight street often shifts GPS by 20–35 m. That is not a new route.
 */
export const OFF_ROUTE_NATIVE_USER_LATERAL_M = 42;
export const OFF_ROUTE_NATIVE_START_NEAR_USER_M = 150;
/** Core often starts the new line at the missed turn, a block or two behind the car. */
export const OFF_ROUTE_NATIVE_LOOKBACK_M = 500;
export const OFF_ROUTE_NATIVE_ON_LINE_M = 80;
/** How far along a replacement line we read before deciding it is a missed turn. */
export const LATE_REROUTE_LOOK_M = 36;
/** A replacement that leaves this far from the way the car is pointing is already too late. */
export const LATE_REROUTE_DEPART_DELTA_DEG = 50;

/**
 * True when a mid-trip replacement asks for a turn the car is not already making.
 * Under an overpass the fix jumps, Core builds a line that turns immediately, and
 * the driver is past that turn before the line appears. Keep the lock instead.
 */
export function rerouteAsksForTurnAlreadyMissed(input: {
  geometry: LngLat[];
  userLngLat: LngLat | null | undefined;
  travelHeadingDeg: number | null | undefined;
}): boolean {
  const heading = input.travelHeadingDeg;
  const user = input.userLngLat;
  const geometry = input.geometry;
  if (!user || geometry.length < 2) return false;
  if (heading == null || !Number.isFinite(heading)) return false;
  const snap = closestPointOnPolyline(user, geometry);
  const from = pointAtAlongMeters(geometry, snap.alongMeters);
  const to = pointAtAlongMeters(geometry, snap.alongMeters + LATE_REROUTE_LOOK_M);
  if (haversineMeters(from, to) < 8) return false;
  const depart = initialBearingDegrees(from, to);
  if (!Number.isFinite(depart)) return false;
  return headingDeltaDegrees(heading, depart) > LATE_REROUTE_DEPART_DELTA_DEG;
}

export function shouldForceAdoptOffRouteNativeGeometry(input: {
  candidate: LngLat[];
  locked: LngLat[] | null | undefined;
  userLngLat: LngLat | null | undefined;
}): boolean {
  const { candidate, locked, userLngLat } = input;
  if (!userLngLat || !locked || locked.length < 2 || candidate.length < 2) return false;
  const userToLocked = closestPointOnPolyline(userLngLat, locked).lateralMetersApprox;
  if (userToLocked < OFF_ROUTE_NATIVE_USER_LATERAL_M) return false;
  return candidateReachesUser(candidate, userLngLat);
}

/** True when the new line starts at the car, or reaches the car within the lookback. */
function candidateReachesUser(candidate: LngLat[], user: LngLat): boolean {
  if (haversineMeters(candidate[0]!, user) < OFF_ROUTE_NATIVE_START_NEAR_USER_M) return true;
  const total = polylineLengthMeters(candidate);
  const look = Math.min(total, OFF_ROUTE_NATIVE_LOOKBACK_M);
  const step = 40;
  for (let d = step; d <= look; d += step) {
    if (haversineMeters(pointAtAlongMeters(candidate, d), user) <= OFF_ROUTE_NATIVE_ON_LINE_M) {
      return true;
    }
  }
  return false;
}

/**
 * Hard lock (Bill, build 564): a mid-trip Core `routeChanged` is NEVER
 * force-adopted. Core's reroute is always its own pick — adopting it silently
 * replaces the route the driver locked at Go, which is exactly the "app changed
 * my route behind my back" failure Bill reported. Agreeing geometry still
 * adopts without force; disagreement is rejected so DIY owns the episode and
 * can rejoin the locked corridor or surface choices instead of flipping the
 * line. Only the session-start emit may force when already off the lock.
 */
export function nativeRouteChangedShouldForce(input: {
  isFirstRouteChanged: boolean;
  driverAlreadyOffLockedCorridor: boolean;
  /**
   * @deprecated Subsumed by hard lock — every mid-trip emit is treated the
   * same now (never force). Kept so callers/tests don't churn.
   */
  driverPrefersAlternate?: boolean;
}): boolean {
  if (!input.isFirstRouteChanged) return false;
  return input.driverAlreadyOffLockedCorridor;
}

export function shouldAdoptNativeRouteGeometry(
  candidate: LngLat[],
  lockedGoGeometry: LngLat[] | null | undefined,
  force: boolean,
  ownRestart = false
): boolean {
  if (candidate.length < 2) return false;
  if (force) return true;
  if (!lockedGoGeometry || lockedGoGeometry.length < 2) return true;
  if (routeGeometryAgreesWithLocked(candidate, lockedGoGeometry)) return true;
  if (!ownRestart) return false;
  return routeGeometryAgreesWithLocked(candidate, lockedGoGeometry, {
    maxLateralM: LOCKED_ROUTE_AGREE_RELAXED_LATERAL_M,
    minAgreeFraction: LOCKED_ROUTE_AGREE_RELAXED_MIN_FRACTION,
  });
}

/**
 * Session-start Core `routeChanged` (even an agreeing refine) used to:
 * - bump along-hold → puck jumps back to 0 then leaps forward
 * - collapse A/B/C to one slot → chosen B relabels as A
 * Only a true mid-trip force (off-route / explicit promote) may do those.
 */
export function nativeGeometryApplyPolicy(force: boolean): {
  resetAlongHold: boolean;
  collapsePlanToLocked: boolean;
} {
  if (force) {
    return { resetAlongHold: true, collapsePlanToLocked: true };
  }
  return { resetAlongHold: false, collapsePlanToLocked: false };
}

/** Session-start Core refine must not replace the Go polyline (puck/along reset). */
export function shouldReplaceGoPolylineOnNativeAdopt(
  force: boolean,
  hasLockedGoGeometry: boolean
): boolean {
  return force || !hasLockedGoGeometry;
}

/**
 * A Core `routeChanged` we refused to adopt. Session-start "fastest" rejection keeps
 * Core alive (it can still own a later off-route reroute). Mid-trip rejection means
 * Core is navigating a corridor we will not draw — its stepIndex/instruction diverge
 * from our step list and locked line — so the trip is abandoned to DIY ownership.
 */
export function rejectedCoreRouteChangedOutcome(isFirstRouteChanged: boolean): "keep" | "abandon" {
  return isFirstRouteChanged ? "keep" : "abandon";
}

/**
 * True when Core progress may drive the puck / alongM.
 * Rejected session-start geometry must not feed UI — Core's fastest line vs the
 * Go lock is what made the puck leap forward and back.
 */
export function shouldFeedNativeProgressToUi(input: {
  abandoned: boolean;
  corridorAdopted: boolean;
}): boolean {
  return input.corridorAdopted && !input.abandoned;
}
