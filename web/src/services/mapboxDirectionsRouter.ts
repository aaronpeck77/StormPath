import {
  DRIVE_FORWARD_BEARING_TOLERANCE_DEG,
  pickBestForwardRoute,
} from "../nav/forwardRoutePick";
import {
  ALTERNATE_MAX_DURATION_FACTOR,
} from "../nav/routePreference";
import type { LngLat, MapboxRouteIncident, NavRoute, PostedSpeedSample, RouteTurnStep, TripPlan, VehicleLimitNotice } from "../nav/types";
import type { NormalizedWeatherAlert } from "../weatherAlerts/types";
import { detectRouteTollsFromLegs } from "../nav/detectRouteTolls";
import { collectRoadControls } from "../nav/roadControls";
import {
  closestAlongRouteMeters,
  cumulativeLengthToVertex,
  estimateRoadDistanceM,
  normalizeStoredRouteGeometry,
  polylineLengthMeters,
  routeCorridorOverlapFraction,
  routeIsBriefDivergenceOnly,
  routesEffectivelySame,
  subsamplePolylineVertexBudget,
} from "../nav/routeGeometry";
import {
  dedupePostedSpeedSamples,
  mapboxMaxSpeedToMph,
} from "../nav/postedSpeed";
import { recordMapboxUsage } from "../monitoring/mapboxUsageMeter";
import { isUltraLongTripRoute } from "../utils/dataSaver";
import {
  parseExitNumberFromStep,
  placeNameFromDestinations,
  shortenTurnInstruction,
} from "../nav/turnInstructionShort";
import {
  loadActivitySamples,
  type ActivitySample,
} from "../frequentRoutes/activitySamples";
import { routeTrailOverlapScore } from "../frequentRoutes/trailRouteOverlap";
import {
  fetchWithTimeout,
  isAbortError,
  isFetchTimeoutError,
  isRetryableFetchError,
  isRetryableHttpStatus,
  MAPBOX_DIRECTIONS_TIMEOUT_MS,
} from "../utils/fetchResilient";
import { dedupeRequest } from "../utils/requestDeduplication";
import { applyVehicleRoutingParams } from "./mapboxVehicleParams";

type MbCoord = [number, number];

type MbIncident = {
  id?: string;
  type?: string;
  description?: string;
  long_description?: string;
  impact?: string;
  sub_type?: string;
  lanes_blocked?: string[];
  num_lanes_blocked?: number;
  affected_road_names?: string[];
  geometry_index_start?: number;
  geometry_index_end?: number;
  south?: number;
  west?: number;
  north?: number;
  east?: number;
};

/** Mapbox route-leg `notifications[]` — vehicle-limit violations when max_height/width/weight are sent. */
type MbNotification = {
  type?: string;
  subtype?: string;
  geometry_index?: number;
  geometry_index_start?: number;
  geometry_index_end?: number;
  reason?: string;
  details?: {
    actual_value?: string;
    requested_value?: string;
    unit?: string;
    message?: string;
  };
};

type DirectionsResponse = {
  code?: string;
  message?: string;
  routes?: {
    duration?: number;
    duration_typical?: number;
    distance?: number;
    geometry?: { type?: string; coordinates?: MbCoord[] };
    legs?: {
      steps?: {
        geometry?: { type?: string; coordinates?: MbCoord[] };
        maneuver?: {
          instruction?: string;
          type?: string;
          modifier?: string;
          /** Roundabout / rotary exit index when present */
          exit?: number | string;
        };
        name?: string;
        /** Road number per Mapbox (e.g. I 72, US 36) — prefer over long `name` for shields. */
        ref?: string;
        /** Exit number(s) or names — when Mapbox has them */
        exits?: string;
        /** Highway destination signs (e.g. "Springfield") */
        destinations?: string;
        distance?: number;
        intersections?: {
          geometry_index?: number;
          classes?: string[];
          toll_collection?: { name?: string; type?: string };
          /** [lng, lat] of the intersection itself. */
          location?: MbCoord;
          traffic_signal?: boolean;
          stop_sign?: boolean;
          yield_sign?: boolean;
          railway_crossing?: boolean;
        }[];
      }[];
      incidents?: MbIncident[];
      annotation?: {
        maxspeed?: unknown[];
      };
      /**
       * Live-traffic closures (requires `annotations=closure` + `overview=full`).
       * Response field is `closures`, NOT a boolean array under `annotation.closure`.
       */
      closures?: { geometry_index_start?: number; geometry_index_end?: number }[];
      notifications?: MbNotification[];
    }[];
  }[];
};

/**
 * Mapbox returns HTTP 403 + "Forbidden" when the **public** token’s URL allow-list does not include
 * the page origin (common on a phone: Netlify URL vs LAN dev URL). Secret tokens also 403 from the browser.
 */
function mapboxDirectionsErrorFromResponse(
  res: Response,
  data: DirectionsResponse
): Error {
  const detail = (data.message ?? data.code ?? res.statusText ?? "unknown").trim();
  const status = res.status;
  if (status === 403 || /forbidden/i.test(detail)) {
    return new Error(
      "Mapbox blocked routing (403). Open mapbox.com → Account → Tokens → your public token → " +
        "URL restrictions: add this site’s exact origin (e.g. https://*.netlify.app/* or your custom domain). " +
        "If you open the app from your PC’s LAN IP (http://192.168.x.x:5173), add that URL too."
    );
  }
  if (status === 401) {
    return new Error(
      "Mapbox token rejected (401). Check VITE_MAPBOX_TOKEN — use a **public** token with Directions + Geocoding scopes."
    );
  }
  return new Error(`Mapbox Directions ${status}: ${detail}`);
}

/** Mapbox can return thousands of micro-steps on cross-country legs — enough for any US drive. */
const MAX_TURN_STEPS = 5000;

/** Mapbox `exclude` query — motorway, toll, and optional snapped point(s). */
type DirectionsFetchExclude = {
  excludeMotorway?: boolean;
  excludeToll?: boolean;
  /** Mapbox `point(lon lat)` excludes — forces a different corridor when Main has no interstate. */
  excludePoints?: LngLat[];
};

function directionsExcludeParam(opts: DirectionsFetchExclude): string | undefined {
  const parts: string[] = [];
  if (opts.excludeMotorway) parts.push("motorway");
  if (opts.excludeToll) parts.push("toll");
  for (const p of opts.excludePoints ?? []) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    parts.push(`point(${p[0].toFixed(5)} ${p[1].toFixed(5)})`);
  }
  return parts.length > 0 ? parts.join(",") : undefined;
}

type DirectionsFetchOpts = DirectionsFetchExclude & {
  alternatives: boolean;
  includeDetails?: boolean;
  /** Mapbox `overview=simplified` — fewer vertices on cross-country legs. */
  simplifiedOverview?: boolean;
  /** Start-point heading (degrees) for `bearings=` when replanning from GPS. */
  bearingDeg?: number | null;
  /** Mapbox bearing tolerance (degrees); default 45. */
  bearingToleranceDeg?: number;
};

/**
 * Mapbox requires one bearings slot per waypoint (`bearing,tolerance` or empty).
 * Only the origin is constrained; vias/destination stay unrestricted.
 */
export function mapboxBearingsParam(
  waypointCount: number,
  bearingDeg: number,
  toleranceDeg = 45
): string | null {
  if (waypointCount < 2 || !Number.isFinite(bearingDeg)) return null;
  const tol = Math.round(toleranceDeg);
  const origin = `${Math.round(bearingDeg)},${tol}`;
  return Array.from({ length: waypointCount }, (_, i) => (i === 0 ? origin : "")).join(";");
}

function applyDirectionsQueryParams(
  url: URL,
  opts: DirectionsFetchOpts,
  waypointCount: number
): void {
  if (opts.alternatives) url.searchParams.set("alternatives", "true");
  url.searchParams.set("geometries", "geojson");
  url.searchParams.set("overview", opts.simplifiedOverview ? "simplified" : "full");
  url.searchParams.set("steps", "true");
  if (opts.includeDetails !== false) {
    url.searchParams.set("annotations", "closure,maxspeed");
  }
  if (opts.bearingDeg != null && Number.isFinite(opts.bearingDeg)) {
    const bearings = mapboxBearingsParam(
      waypointCount,
      opts.bearingDeg,
      opts.bearingToleranceDeg ?? 45
    );
    if (bearings) url.searchParams.set("bearings", bearings);
    /* Do not send `approaches` — a fixed `curb;` only matches 2 waypoints and 422s with vias. */
  }
  const exclude = directionsExcludeParam(opts);
  if (exclude) {
    /* Append last so later searchParams.set cannot re-encode the lon/lat space as `+`. */
    url.search += `${url.search ? "&" : "?"}exclude=${encodeURIComponent(exclude)}`;
  }
  applyVehicleRoutingParams(url);
}

function parseSteps(route: NonNullable<DirectionsResponse["routes"]>[0]): RouteTurnStep[] {
  const out: RouteTurnStep[] = [];
  legLoop: for (const leg of route.legs ?? []) {
    for (const step of leg.steps ?? []) {
      if (out.length >= MAX_TURN_STEPS) break legLoop;
      const rawInstr =
        (typeof step.maneuver?.instruction === "string" && step.maneuver.instruction.trim()) ||
        (typeof step.name === "string" && step.name.trim()) ||
        "";
      if (!rawInstr) continue;
      const name = typeof step.name === "string" ? step.name : undefined;
      const ref = typeof step.ref === "string" ? step.ref : undefined;
      const mv = step.maneuver;
      const exits = typeof step.exits === "string" ? step.exits : undefined;
      const destinations = typeof step.destinations === "string" ? step.destinations : undefined;
      const exitNumber =
        parseExitNumberFromStep(rawInstr, exits, mv?.exit) ?? undefined;
      const towardPlace = placeNameFromDestinations(destinations) ?? undefined;
      const instr = shortenTurnInstruction(rawInstr, name, ref, {
        exits,
        maneuverExit: mv?.exit,
        destinations,
        maneuverType: typeof mv?.type === "string" ? mv.type : undefined,
      });
      out.push({
        instruction: instr,
        distanceM: typeof step.distance === "number" ? step.distance : undefined,
        maneuverType: typeof mv?.type === "string" ? mv.type : undefined,
        maneuverModifier: typeof mv?.modifier === "string" ? mv.modifier : undefined,
        exitNumber,
        towardPlace,
        roadName: name?.trim() || undefined,
        roadRef: ref?.trim() || undefined,
      });
    }
  }
  return out;
}

/** O(200) per side — corridor overlap / same-shape checks only (not map display). */
const GEOM_COMPARE_MAX_VERTICES = 200;

/** "Straightest" should not add a string of unnecessary miles to Main. */
const STRAIGHTEST_MAX_DISTANCE_FACTOR = 1.05;

/** Slot B must commit to a different corridor — beyond this much shared
 * path it is Main with a jog, not an alternate. */
const ALTERNATE_MAX_CORRIDOR_OVERLAP = 0.88;

/**
 * True when two Mapbox options are too alike to offer as A/B.
 * Prefer keeping Mapbox alternates: shared highway legs are OK if ETA or distance
 * meaningfully differs, or if corridor overlap is not near-identical.
 */
function routesTooSimilarForAlternate(
  aLine: LngLat[],
  bLine: LngLat[],
  aDurS: number | null | undefined,
  bDurS: number | null | undefined,
  aDistM: number | null | undefined,
  bDistM: number | null | undefined
): boolean {
  const aDur = typeof aDurS === "number" && Number.isFinite(aDurS) ? aDurS : null;
  const bDur = typeof bDurS === "number" && Number.isFinite(bDurS) ? bDurS : null;
  if (aDur != null && bDur != null && aDur > 0) {
    const dAbs = Math.abs(aDur - bDur);
    const dRel = dAbs / aDur;
    if (dAbs >= 90 || dRel >= 0.05) return false;
  }
  const aDist = typeof aDistM === "number" && Number.isFinite(aDistM) ? aDistM : null;
  const bDist = typeof bDistM === "number" && Number.isFinite(bDistM) ? bDistM : null;
  if (aDist != null && bDist != null && aDist > 0) {
    const dAbs = Math.abs(aDist - bDist);
    const dRel = dAbs / aDist;
    if (dAbs >= 800 || dRel >= 0.05) return false;
  }
  return routesEffectivelySame(aLine, bLine, 0.97);
}

function sameRouteShapeLine(a: LngLat[], b: LngLat[]): boolean {
  const aLite =
    a.length > GEOM_COMPARE_MAX_VERTICES
      ? subsamplePolylineVertexBudget(a, GEOM_COMPARE_MAX_VERTICES)
      : a;
  const bLite =
    b.length > GEOM_COMPARE_MAX_VERTICES
      ? subsamplePolylineVertexBudget(b, GEOM_COMPARE_MAX_VERTICES)
      : b;
  return routesEffectivelySame(aLite, bLite);
}

/**
 * Spaced samples along the raw API coordinate list — avoids O(N) map copy when only checking if
 * two options are the same shape (merge A/B/C).
 */
function coordsToLightLine(coords: MbCoord[], maxPoints: number): LngLat[] {
  if (coords.length < 2) return [];
  if (coords.length <= maxPoints) {
    return coords.map(([lng, lat]) => [lng, lat] as LngLat);
  }
  const last = coords.length - 1;
  const out: LngLat[] = [];
  for (let i = 0; i < maxPoints; i++) {
    const t = maxPoints === 1 ? 0 : i / (maxPoints - 1);
    const idx = Math.min(last, Math.round(t * last));
    const c = coords[idx]!;
    out.push([c[0]!, c[1]!]);
  }
  const deduped: LngLat[] = [];
  for (const p of out) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev[0] === p[0] && prev[1] === p[1]) continue;
    deduped.push(p);
  }
  if (deduped.length >= 2) return deduped;
  const a = coords[0]!;
  const b = coords[last]!;
  return [
    [a[0]!, a[1]!] as LngLat,
    [b[0]!, b[1]!] as LngLat,
  ];
}

type MbRoute = NonNullable<DirectionsResponse["routes"]>[number];

function mbRouteLightLine(r: MbRoute): LngLat[] | null {
  const c = r.geometry?.coordinates;
  if (!c?.length) return null;
  return coordsToLightLine(c, GEOM_COMPARE_MAX_VERTICES);
}

function appendLineCoords(out: LngLat[], coords: MbCoord[]): void {
  for (const c of coords) {
    const lng = c[0];
    const lat = c[1];
    if (lng == null || lat == null || !Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const pt: LngLat = [lng, lat];
    const prev = out[out.length - 1];
    if (prev && prev[0] === pt[0] && prev[1] === pt[1]) continue;
    out.push(pt);
  }
}

/** Step-level Mapbox geometries follow the road graph; overview polylines can chord across curves. */
export function geometryFromDirectionsSteps(r: MbRoute): LngLat[] | null {
  const out: LngLat[] = [];
  for (const leg of r.legs ?? []) {
    for (const step of leg.steps ?? []) {
      const geom = step.geometry;
      const coords = geom?.coordinates;
      if (geom?.type !== "LineString" || !coords?.length) continue;
      appendLineCoords(out, coords);
    }
  }
  return out.length >= 2 ? out : null;
}

function buildPostedSpeedSamples(
  legs: NonNullable<NonNullable<DirectionsResponse["routes"]>[0]["legs"]>,
  /** Route overview LineString — Mapbox maxspeed annotations align to this, not step geometry. */
  overviewGeometry: LngLat[],
  /** Stored drive polyline (often denser step geometry); samples are scaled onto its length. */
  detailedGeometry: LngLat[],
  legStarts: number[] | null
): PostedSpeedSample[] | undefined {
  if (overviewGeometry.length < 2) return undefined;
  const overviewLen = polylineLengthMeters(overviewGeometry);
  const detailedLen = polylineLengthMeters(detailedGeometry);
  const scale =
    overviewLen > 1 && detailedLen > 1 ? detailedLen / overviewLen : 1;

  const raw: PostedSpeedSample[] = [];
  for (let li = 0; li < legs.length; li++) {
    const maxspeed = legs[li]?.annotation?.maxspeed;
    if (!maxspeed?.length) continue;
    let base: number | undefined;
    if (legStarts && legStarts[li] != null) {
      base = legStarts[li]!;
    } else if (legs.length === 1) {
      base = 0;
    } else {
      continue;
    }
    for (let s = 0; s < maxspeed.length; s++) {
      const mph = mapboxMaxSpeedToMph(maxspeed[s]);
      /* Annotation index s is the start vertex of segment s on the overview polyline. */
      const vi = Math.max(0, Math.min(overviewGeometry.length - 1, base + s));
      const alongOverview = cumulativeLengthToVertex(overviewGeometry, vi);
      /* Unknown segments are emitted as mph 0 markers, NOT skipped: the lookup
       * forward-fills the last sample, so a silent gap would stretch the previous
       * limit across the whole unannotated zone — the build-564 "lags by minutes"
       * failure. An explicit marker lets the display honestly blank instead. */
      raw.push({ alongMeters: alongOverview * scale, mph: mph ?? 0 });
    }
  }
  if (!raw.length) return undefined;
  raw.sort((a, b) => a.alongMeters - b.alongMeters);
  const deduped = dedupePostedSpeedSamples(raw);
  return deduped.length ? deduped : undefined;
}

function routeFromDirectionsApi(
  r: NonNullable<DirectionsResponse["routes"]>[0],
  id: string,
  role: NavRoute["role"],
  label: string,
  opts?: { skipGeometryNormalize?: boolean }
): NavRoute | null {
  const coords = r.geometry?.coordinates;
  if (!coords?.length || r.geometry?.type !== "LineString") return null;
  const overview = coords.map(([lng, lat]) => [lng, lat] as LngLat);
  const rawGeometry = geometryFromDirectionsSteps(r) ?? overview;
  const legs = r.legs ?? [];
  const legStarts = computeLegStartIndices(legs);
  const postedSpeedSamples = buildPostedSpeedSamples(legs, overview, rawGeometry, legStarts);
  const geometry = opts?.skipGeometryNormalize
    ? rawGeometry
    : normalizeStoredRouteGeometry(rawGeometry);
  const durSec = r.duration;
  if (durSec == null || !Number.isFinite(durSec)) return null;

  const { texts: notices, alongMeters: noticeAlong, incidents: mapboxIncidents } =
    collectRouteIncidentsWithAlong(r, geometry);
  const vehicleLimitNotices = collectVehicleLimitNotices(r, geometry, legStarts);
  const tollInfo = detectRouteTollsFromLegs(r.legs);

  return {
    id,
    role,
    label,
    geometry,
    baseEtaMinutes: Math.max(1, durSec / 60),
    turnSteps: parseSteps(r),
    routeNotices: notices.length ? notices : undefined,
    routeNoticeAlongMeters: notices.length ? noticeAlong : undefined,
    mapboxIncidents: mapboxIncidents.length ? mapboxIncidents : undefined,
    vehicleLimitNotices: vehicleLimitNotices.length ? vehicleLimitNotices : undefined,
    hasTolls: tollInfo.hasTolls || undefined,
    tollLabels: tollInfo.tollLabels.length ? tollInfo.tollLabels : undefined,
    postedSpeedSamples,
    roadControls: collectRoadControls(legs),
  };
}

async function fetchMapboxDirections(
  accessToken: string,
  start: LngLat,
  end: LngLat,
  opts: DirectionsFetchOpts,
  signal?: AbortSignal
): Promise<DirectionsResponse> {
  const o = `${start[0].toFixed(5)},${start[1].toFixed(5)}`;
  const d = `${end[0].toFixed(5)},${end[1].toFixed(5)}`;
  const url = new URL(
    `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${o};${d}`
  );
  url.searchParams.set("access_token", accessToken);
  applyDirectionsQueryParams(url, opts, 2);

  /* Dedupe identical in-flight requests: key on URL minus the access token so
   * concurrent callers (traffic refresh, alternate-route poll, bypass compare)
   * share one network call instead of billing Mapbox per caller. */
  const dedupeKey = url.toString().replace(/([?&])access_token=[^&]+/, "$1access_token=");

  return dedupeRequest(
    `directions:${dedupeKey}`,
    async () => {
      let lastHttp: { res: Response; data: DirectionsResponse } | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        try {
          const res = await fetchWithTimeout({
            input: url.toString(),
            init: { method: "GET" },
            timeoutMs: MAPBOX_DIRECTIONS_TIMEOUT_MS,
            externalSignal: signal,
          });
          const data = (await res.json()) as DirectionsResponse;
          if (!res.ok || (data.code && data.code !== "Ok")) {
            lastHttp = { res, data };
            if (attempt === 0 && isRetryableHttpStatus(res.status)) {
              await new Promise<void>((r) => setTimeout(r, 550));
              continue;
            }
            throw mapboxDirectionsErrorFromResponse(res, data);
          }
          recordMapboxUsage("directions");
          return data;
        } catch (e) {
          if (isAbortError(e) || isFetchTimeoutError(e)) throw e;
          if (attempt === 0 && isRetryableFetchError(e)) {
            await new Promise<void>((r) => setTimeout(r, 550));
            continue;
          }
          throw e;
        }
      }
      if (lastHttp) throw mapboxDirectionsErrorFromResponse(lastHttp.res, lastHttp.data);
      throw new Error("Mapbox Directions: request failed");
    },
    MAPBOX_DIRECTIONS_TIMEOUT_MS + 5_000
  );
}

/** Multi-stop Directions request (`start;via;…;end`). Single route — used for storm waypoint legs. */
async function fetchMapboxDirectionsThrough(
  accessToken: string,
  coords: LngLat[],
  opts: DirectionsFetchOpts,
  signal?: AbortSignal
): Promise<DirectionsResponse> {
  if (coords.length < 2) throw new Error("Mapbox Directions: need at least two coordinates");
  const coordStr = coords.map((c) => `${c[0].toFixed(5)},${c[1].toFixed(5)}`).join(";");
  const url = new URL(
    `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coordStr}`
  );
  url.searchParams.set("access_token", accessToken);
  applyDirectionsQueryParams(url, opts, coords.length);

  const dedupeKey = url.toString().replace(/([?&])access_token=[^&]+/, "$1access_token=");

  return dedupeRequest(
    `directions:${dedupeKey}`,
    async () => {
      let lastHttp: { res: Response; data: DirectionsResponse } | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        try {
          const res = await fetchWithTimeout({
            input: url.toString(),
            init: { method: "GET" },
            timeoutMs: MAPBOX_DIRECTIONS_TIMEOUT_MS,
            externalSignal: signal,
          });
          const data = (await res.json()) as DirectionsResponse;
          if (!res.ok || (data.code && data.code !== "Ok")) {
            lastHttp = { res, data };
            if (attempt === 0 && isRetryableHttpStatus(res.status)) {
              await new Promise<void>((r) => setTimeout(r, 550));
              continue;
            }
            throw mapboxDirectionsErrorFromResponse(res, data);
          }
          recordMapboxUsage("directions");
          return data;
        } catch (e) {
          if (isAbortError(e) || isFetchTimeoutError(e)) throw e;
          if (attempt === 0 && isRetryableFetchError(e)) {
            await new Promise<void>((r) => setTimeout(r, 550));
            continue;
          }
          throw e;
        }
      }
      if (lastHttp) throw mapboxDirectionsErrorFromResponse(lastHttp.res, lastHttp.data);
      throw new Error("Mapbox Directions: request failed");
    },
    MAPBOX_DIRECTIONS_TIMEOUT_MS + 5_000
  );
}

function sortRoutesByDurationAsc(
  routes: NonNullable<DirectionsResponse["routes"]>
): NonNullable<DirectionsResponse["routes"]> {
  return [...routes]
    .filter((r) => r.geometry?.coordinates?.length && r.duration != null && Number.isFinite(r.duration))
    .sort((a, b) => (a.duration ?? 0) - (b.duration ?? 0));
}

function maxGeometryIndexInLeg(leg: {
  steps?: { intersections?: { geometry_index?: number }[] }[];
}): number | null {
  let max = -1;
  for (const step of leg.steps ?? []) {
    for (const ix of step.intersections ?? []) {
      const g = ix.geometry_index;
      if (typeof g === "number" && g > max) max = g;
    }
  }
  return max >= 0 ? max : null;
}

/** Map leg-local geometry indices to indices in the full route LineString. */
function computeLegStartIndices(
  legs: NonNullable<NonNullable<DirectionsResponse["routes"]>[0]["legs"]>
): number[] | null {
  if (legs.length <= 1) return [0];
  const starts: number[] = [0];
  for (let i = 0; i < legs.length - 1; i++) {
    const mx = maxGeometryIndexInLeg(legs[i]!);
    if (mx == null) return null;
    starts.push(starts[i]! + mx);
  }
  return starts;
}

function alongForIncident(
  geometry: LngLat[],
  legIndex: number,
  legStarts: number[] | null,
  inc: MbIncident
): number | undefined {
  const { south, north, west, east } = inc;
  if (
    typeof south === "number" &&
    typeof north === "number" &&
    typeof west === "number" &&
    typeof east === "number"
  ) {
    const lng = (west + east) / 2;
    const lat = (south + north) / 2;
    return closestAlongRouteMeters([lng, lat], geometry).alongMeters;
  }
  const gis = inc.geometry_index_start;
  if (typeof gis !== "number" || !geometry.length) return undefined;
  const base = legStarts?.[legIndex];
  if (base == null) return undefined;
  const vi = Math.max(0, Math.min(geometry.length - 1, base + gis));
  return cumulativeLengthToVertex(geometry, vi);
}

function firstClosureAlongMeters(
  legs: NonNullable<NonNullable<DirectionsResponse["routes"]>[0]["legs"]>,
  geometry: LngLat[],
  legStarts: number[] | null
): number | undefined {
  for (let li = 0; li < legs.length; li++) {
    const closures = legs[li]?.closures;
    if (!closures?.length) continue;
    let base: number | undefined;
    if (legStarts && legStarts[li] != null) {
      base = legStarts[li]!;
    } else if (legs.length === 1) {
      base = 0;
    } else {
      continue;
    }
    const starts = closures
      .map((c) => c.geometry_index_start)
      .filter((s): s is number => typeof s === "number")
      .sort((a, b) => a - b);
    if (starts.length) {
      const vi = Math.max(0, Math.min(geometry.length - 1, base + starts[0]!));
      return cumulativeLengthToVertex(geometry, vi);
    }
  }
  return undefined;
}

function incidentTypeLabel(typeLbl: string): string {
  switch (typeLbl) {
    case "construction":
      return "Construction";
    case "accident":
      return "Accident";
    case "congestion":
      return "Congestion";
    case "disabled_vehicle":
      return "Disabled vehicle";
    case "lane_restriction":
      return "Lane restriction";
    case "road_closure":
      return "Road closure";
    default:
      return typeLbl ? typeLbl.replace(/_/g, " ") : "Incident";
  }
}

function formatIncidentNotice(inc: MapboxRouteIncident): string {
  const prefix = incidentTypeLabel(inc.type);
  const impact =
    inc.impact && inc.impact !== "unknown"
      ? ` (${inc.impact} impact)`
      : "";
  const roads = inc.affectedRoadNames?.filter(Boolean).join(", ");
  const lanes =
    inc.numLanesBlocked != null && inc.numLanesBlocked > 0
      ? ` — ${inc.numLanesBlocked} lane${inc.numLanesBlocked === 1 ? "" : "s"} blocked`
      : inc.lanesBlocked?.length
        ? ` — ${inc.lanesBlocked.join(", ")} blocked`
        : "";
  return [prefix + impact, roads ? `on ${roads}` : "", inc.description, lanes]
    .filter(Boolean)
    .join(" — ");
}

function collectRouteIncidentsWithAlong(
  route: NonNullable<DirectionsResponse["routes"]>[0],
  geometry: LngLat[]
): { incidents: MapboxRouteIncident[]; texts: string[]; alongMeters: (number | undefined)[] } {
  const incidents: MapboxRouteIncident[] = [];
  const texts: string[] = [];
  const alongMeters: (number | undefined)[] = [];
  const push = (inc: MapboxRouteIncident) => {
    incidents.push(inc);
    texts.push(formatIncidentNotice(inc));
    alongMeters.push(inc.alongMeters);
  };

  const legs = route.legs ?? [];
  const legStarts = computeLegStartIndices(legs);

  const hasClosure = legs.some((l) => (l.closures?.length ?? 0) > 0);
  if (hasClosure) {
    push({
      type: "road_closure",
      impact: "major",
      description: "Road closure on this route — check for detours or construction.",
      alongMeters: firstClosureAlongMeters(legs, geometry, legStarts),
    });
  }

  const seen = new Set<string>();
  for (let li = 0; li < legs.length; li++) {
    for (const inc of legs[li]!.incidents ?? []) {
      const shortDesc = inc.description?.trim() || "";
      const longDesc = inc.long_description?.trim() || "";
      const desc = shortDesc || longDesc;
      if (!desc || seen.has(desc)) continue;
      seen.add(desc);

      const typeLbl = inc.type ?? "";
      const roads = inc.affected_road_names?.filter(Boolean);
      const structured: MapboxRouteIncident = {
        type: typeLbl || "incident",
        impact: typeof inc.impact === "string" ? inc.impact : undefined,
        description: shortDesc || longDesc,
        longDescription: longDesc && longDesc !== shortDesc ? longDesc : undefined,
        alongMeters: alongForIncident(geometry, li, legStarts, inc),
        affectedRoadNames: roads?.length ? roads : undefined,
        numLanesBlocked:
          typeof inc.num_lanes_blocked === "number" ? inc.num_lanes_blocked : undefined,
        lanesBlocked: inc.lanes_blocked?.filter(Boolean),
      };
      push(structured);
    }
  }

  return { incidents, texts, alongMeters };
}

/* ─── Vehicle-limit violations (max_height / max_width / max_weight) ─── */

const M_TO_FT = 3.280839895;
const T_TO_LB = 2204.62262185;

function vehicleLimitKind(subtype: string | undefined): VehicleLimitNotice["kind"] | null {
  switch (subtype) {
    case "maxHeight":
      return "height";
    case "maxWidth":
      return "width";
    case "maxWeight":
      return "weight";
    default:
      return null;
  }
}

function fmtFt(meters: number): string {
  return `${(meters * M_TO_FT).toFixed(1)} ft`;
}

function fmtLb(tonnes: number): string {
  const lb = Math.round((tonnes * T_TO_LB) / 100) * 100;
  return `${lb.toLocaleString("en-US")} lb`;
}

function vehicleLimitLabels(
  kind: VehicleLimitNotice["kind"],
  n: MbNotification
): { limitLabel: string; vehicleLabel: string } | null {
  const actual = Number(n.details?.actual_value);
  const requested = Number(n.details?.requested_value);
  if (!Number.isFinite(actual) || !Number.isFinite(requested)) return null;
  if (kind === "weight") {
    /* Weight notifications report metric tons; dimensions report meters. */
    return { limitLabel: fmtLb(actual), vehicleLabel: fmtLb(requested) };
  }
  return { limitLabel: fmtFt(actual), vehicleLabel: fmtFt(requested) };
}

function vehicleLimitText(
  kind: VehicleLimitNotice["kind"],
  labels: { limitLabel: string; vehicleLabel: string }
): string {
  const dim = kind === "height" ? "Height" : kind === "width" ? "Width" : "Weight";
  return `${dim} limit ${labels.limitLabel} — your vehicle is ${labels.vehicleLabel}`;
}

function alongForNotification(
  geometry: LngLat[],
  legIndex: number,
  legStarts: number[] | null,
  gis: number | undefined
): number | undefined {
  if (typeof gis !== "number" || !geometry.length) return undefined;
  const base = legStarts?.[legIndex];
  if (base == null) return undefined;
  const vi = Math.max(0, Math.min(geometry.length - 1, base + gis));
  return cumulativeLengthToVertex(geometry, vi);
}

/**
 * Mapbox `notifications[]` on each leg — `type:"violation"` with subtype
 * maxHeight/maxWidth/maxWeight means the returned route still crosses a road
 * whose posted limit is below the vehicle profile we sent. Static violations
 * persist for the whole leg; other notification types are ignored here.
 */
function collectVehicleLimitNotices(
  route: NonNullable<DirectionsResponse["routes"]>[0],
  geometry: LngLat[],
  legStarts: number[] | null
): VehicleLimitNotice[] {
  const out: VehicleLimitNotice[] = [];
  const seen = new Set<string>();
  const legs = route.legs ?? [];
  for (let li = 0; li < legs.length; li++) {
    for (const n of legs[li]!.notifications ?? []) {
      if (n.type !== "violation") continue;
      const kind = vehicleLimitKind(n.subtype);
      if (!kind) continue;
      const labels = vehicleLimitLabels(kind, n);
      const text = labels
        ? vehicleLimitText(kind, labels)
        : (n.details?.message?.trim() || `${kind} limit exceeded on this route`);
      const dedupeKey = `${kind}:${text}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        kind,
        text,
        limitLabel: labels?.limitLabel ?? "",
        vehicleLabel: labels?.vehicleLabel ?? "",
        alongMeters: alongForNotification(geometry, li, legStarts, n.geometry_index_start),
      });
      if (out.length >= 6) return out;
    }
  }
  return out;
}

/**
 * Up to 2 traffic-aware routes from Mapbox (alternatives + `exclude=motorway`).
 *
 * - **A (`fastest`)** — Main · fastest (may use interstates).
 * - **B (`hazardSmart`)** — No interstate · Mapbox `exclude=motorway` when a distinct shape exists.
 *
 * Cap via `maxRoutes`: Basic = 1 (single Directions call), Plus = 2 (primary + no-interstate
 * or a point-excluded alternate when the trip has no interstate to avoid).
 * Ultra-long stays Main-only.
 *
 * Primary `alternatives=true` runs in parallel with `exclude=motorway` when `maxRoutes >= 2`.
 */
async function fetchDirectionsPrimary(
  accessToken: string,
  start: LngLat,
  end: LngLat,
  via: LngLat[] | undefined,
  opts: DirectionsFetchOpts,
  signal?: AbortSignal
): Promise<DirectionsResponse> {
  if (via?.length) {
    return fetchMapboxDirectionsThrough(accessToken, [start, ...via, end], opts, signal);
  }
  return fetchMapboxDirections(accessToken, start, end, opts, signal);
}

export async function collectMapboxRouteVariants(
  accessToken: string,
  start: LngLat,
  end: LngLat,
  opts?: {
    signal?: AbortSignal;
    /** Intermediate stops between start and end (Mapbox via points). */
    via?: LngLat[];
    /**
     * Max legs to return / fetch for.
     * `1` = Main only (one Directions call). `2` = A/B (primary + no-interstate).
     * `3` reserved for legacy Country drive — unused while Plus is capped at 2.
     */
    maxRoutes?: number;
    allowLocalTripThirdRoute?: boolean;
    preferThreeRoutes?: boolean;
    includeDetails?: boolean;
    /** Reserved — storm alerts no longer reshape leg C (Country drive uses Mapbox backroads). */
    stormAlerts?: NormalizedWeatherAlert[];
    /** Reserved — radar no longer reshapes leg C. */
    radarAvoidanceEnabled?: boolean;
    /** Primary Directions request uses `exclude=toll` (toll-free replan). */
    excludeToll?: boolean;
    /** Plus + learn: prefer alternates that overlap the on-device activity trail. */
    trailRoutePersonalization?: boolean;
    /** Navigation snap / stay-on-road: one route from GPS; optional backroads when learn is on. */
    singleRouteFromPosition?: boolean;
    /** With singleRouteFromPosition: avoid motorways (country-road preference). */
    preferBackroads?: boolean;
    /** With singleRouteFromPosition: constrain start heading (reduces spurious U-turn replans). */
    bearingDeg?: number | null;
    /** Prefer fastest route that departs in front of the driver (not an immediate U-turn). */
    forwardFirst?: boolean;
    /** Skip storm/radar leg-C refinement (fast first paint; refine in background). */
    skipStormLegRefinement?: boolean;
    /** Off-route rejoin shuffle — odd passes prefer motorway-excluded alternates for different B/C. */
    rejoinShufflePass?: number;
    /** Dead-mainline points for a jam hop. One route, same destination. Does not ban every freeway. */
    excludePoints?: LngLat[];
  }
): Promise<NavRoute[]> {
  const signal = opts?.signal;
  const via = opts?.via?.filter((c) => c?.length === 2) ?? [];
  const hasVia = via.length > 0;
  const allowLocalTripThirdRoute = Boolean(opts?.allowLocalTripThirdRoute);
  const preferThreeRoutes = Boolean(opts?.preferThreeRoutes);
  const excludeToll = Boolean(opts?.excludeToll);
  const trailSamples: ActivitySample[] | null = opts?.trailRoutePersonalization
    ? loadActivitySamples()
    : null;
  const shuffleMotorways = (opts?.rejoinShufflePass ?? 0) % 2 === 1;

  const estTripM = estimateRoadDistanceM(start, end, hasVia ? via : undefined);
  const ultraLongTrip = isUltraLongTripRoute(estTripM);
  /** Skip step/annotation payloads on 300+ mi trips — they dominate plan time. */
  const includeDetails = opts?.includeDetails !== false && !ultraLongTrip;
  /**
   * Quota-aware caps: Basic = 1 Directions call, Plus = A/B (2 calls).
   * Legacy preferThreeRoutes still maps to 3 when maxRoutes is omitted.
   */
  const maxRoutes = Math.max(
    1,
    Math.min(
      3,
      Math.floor(
        opts?.maxRoutes ??
          (preferThreeRoutes || allowLocalTripThirdRoute ? 3 : 2)
      )
    )
  );
  const wantMultiRoute = !ultraLongTrip && maxRoutes >= 2;
  const effectivePreferThree = wantMultiRoute && maxRoutes >= 3;
  const effectiveAllowThird = effectivePreferThree && allowLocalTripThirdRoute;
  /** Always request full Mapbox geometry — simplified overview cuts corners off the road network. */
  const simplifiedOverview = false;

  if (opts?.singleRouteFromPosition) {
    const bearing =
      opts.bearingDeg != null && Number.isFinite(opts.bearingDeg) ? opts.bearingDeg : null;
    const forwardFirst = Boolean(opts.forwardFirst && bearing != null);
    const data = await fetchDirectionsPrimary(
      accessToken,
      start,
      end,
      hasVia ? via : undefined,
      {
        alternatives: forwardFirst,
        excludeMotorway: Boolean(opts.preferBackroads),
        excludeToll,
        excludePoints: opts.excludePoints,
        includeDetails,
        simplifiedOverview,
        bearingDeg: bearing,
        bearingToleranceDeg: forwardFirst ? DRIVE_FORWARD_BEARING_TOLERANCE_DEG : undefined,
      },
      signal
    );
    const sorted = sortRoutesByDurationAsc(data.routes ?? []);
    const fromPosRole = opts.preferBackroads ? "hazardSmart" : "fastest";
    const fromPosLabel = opts.preferBackroads ? "No interstate" : "Main";
    const navRoutes: NavRoute[] = [];
    for (const raw of sorted) {
      const nav = routeFromDirectionsApi(raw, "r-a", fromPosRole, fromPosLabel, {
        skipGeometryNormalize: true,
      });
      if (nav) navRoutes.push(nav);
    }
    if (!navRoutes.length) return [];
    const picked = forwardFirst
      ? pickBestForwardRoute(navRoutes, start, bearing) ?? navRoutes[0]!
      : navRoutes[0]!;
    return [picked];
  }

  /** Leg C should stay a reasonable drive — not a long scenic detour. */
  const MAX_C_ROUTE_DURATION_FACTOR = 1.3;
  const MAX_C_ROUTE_DISTANCE_FACTOR = 1.35;

  type MbRoutes = NonNullable<DirectionsResponse["routes"]>;
  const abortSignalAny = (
    AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }
  ).any;

  let secondaryAbort: AbortController | null = null;
  let secondaryP: Promise<DirectionsResponse> | null = null;
  /** Always fetch no-interstate in parallel on normal trips — this is often the only distinct B. */
  if (wantMultiRoute) {
    secondaryAbort = new AbortController();
    const secSig =
      signal && typeof abortSignalAny === "function"
        ? abortSignalAny([signal, secondaryAbort.signal])
        : secondaryAbort.signal;
    secondaryP = fetchDirectionsPrimary(
      accessToken,
      start,
      end,
      hasVia ? via : undefined,
      {
        alternatives: true,
        excludeMotorway: true,
        includeDetails,
        simplifiedOverview,
        /* "Another way" refresh — points on the current alternate's corridor
         * so Mapbox must find a genuinely different path, not the same jog. */
        excludePoints: opts?.excludePoints,
      },
      secSig
    ).catch(() => ({ routes: [] as MbRoutes }));
  }

  const primaryData = await fetchDirectionsPrimary(
    accessToken,
    start,
    end,
    hasVia ? via : undefined,
    {
      alternatives: wantMultiRoute,
      excludeMotorway: shuffleMotorways,
      excludeToll,
      includeDetails,
      simplifiedOverview,
      bearingDeg: opts?.bearingDeg,
    },
    signal
  );

  const primarySorted = sortRoutesByDurationAsc(primaryData.routes ?? []);

  const targetPrimaryCount = maxRoutes;

  if (ultraLongTrip || maxRoutes <= 1) {
    secondaryAbort?.abort();
    const aRaw = primarySorted[0];
    if (!aRaw) return [];
    const navA = routeFromDirectionsApi(aRaw, "r-a", "fastest", "Main");
    return navA ? [navA] : [];
  }

  const mergePools = (
    noMwSorted: NonNullable<DirectionsResponse["routes"]>
  ): NavRoute[] => {
    const out: NavRoute[] = [];

    const aRaw = primarySorted[0];
    if (!aRaw) return [];

    const navA = routeFromDirectionsApi(aRaw, "r-a", "fastest", "Main");
    if (!navA) return [];
    out.push(navA);

    const isPreferredAlternate = (r: MbRoute): boolean => {
      const line = mbRouteLightLine(r);
      if (!line) return false;
      /* "Same road except exit here, rejoin one exit later" wobble — adds
       * time/distance without a meaningfully different corridor (Bill, 566). */
      if (routeIsBriefDivergenceOnly(navA.geometry, line)) return false;
      /* Corridor ceiling: a "little jog" that shares ~9/10 of Main's path is
       * not an alternate — it's the same drive with extra steps (Bill, 584).
       * Time/distance deltas alone used to wave these through. */
      if (routeCorridorOverlapFraction(line, navA.geometry) > ALTERNATE_MAX_CORRIDOR_OVERLAP)
        return false;
      return !routesTooSimilarForAlternate(
        navA.geometry,
        line,
        aRaw.duration,
        r.duration,
        aRaw.distance,
        r.distance
      );
    };

    const withinProgress = (r: MbRoute): boolean => {
      const dur = r.duration ?? Infinity;
      const dist = r.distance ?? Infinity;
      const aDur = aRaw.duration ?? 0;
      const aDist = aRaw.distance ?? 0;
      if (!(aDur > 0) || !(aDist > 0)) return false;
      return (
        dur <= aDur * ALTERNATE_MAX_DURATION_FACTOR &&
        dist <= aDist * STRAIGHTEST_MAX_DISTANCE_FACTOR
      );
    };
    const progressAlternate = (r: MbRoute): boolean =>
      isPreferredAlternate(r) && withinProgress(r);

    const noMwFit = noMwSorted.filter(progressAlternate);
    const primaryFit = primarySorted.slice(1).filter(progressAlternate);
    const pool = [...primaryFit, ...noMwFit];
    /* A is the traffic-fastest route. B is the shortest genuinely distinct
     * candidate that remains close in time — no no-motorway or learned-trail
     * preference should turn "Straightest" into a long scenic detour. */
    const bRaw = [...pool].sort(
      (a, b) =>
        (a.distance ?? Infinity) - (b.distance ?? Infinity) ||
        (a.duration ?? Infinity) - (b.duration ?? Infinity)
    )[0];

    if (bRaw) {
      const navB = routeFromDirectionsApi(bRaw, "r-b", "balanced", "Straightest");
      if (navB) {
        /* Overlapping corridors are fine, but identical clones do not earn B. */
        if (!sameRouteShapeLine(navA.geometry, navB.geometry)) {
          out.push(navB);
        }
      }
    }

    if (!effectivePreferThree || !effectiveAllowThird) {
      return out;
    }

    const mergedRaw = [...primarySorted, ...noMwSorted];
    const usedForDistinct: LngLat[][] = [navA.geometry];
    if (out[1]) usedForDistinct.push(out[1].geometry);

    const cMaxDur = (aRaw.duration ?? 0) * MAX_C_ROUTE_DURATION_FACTOR;
    const aDistM = Math.max(1, aRaw.distance ?? 1);
    const routeStepCount = (r: NonNullable<DirectionsResponse["routes"]>[0]): number =>
      (r.legs ?? []).reduce((n, leg) => n + (leg.steps?.length ?? 0), 0);
    const turnDensityPerKm = (r: NonNullable<DirectionsResponse["routes"]>[0]): number => {
      const km = Math.max(0.6, (r.distance ?? 0) / 1000);
      return routeStepCount(r) / km;
    };
    const durationFactor = (r: NonNullable<DirectionsResponse["routes"]>[0]): number => {
      const aDur = Math.max(1, aRaw.duration ?? 1);
      return Math.max(1, (r.duration ?? aDur) / aDur);
    };
    const distanceFactor = (r: NonNullable<DirectionsResponse["routes"]>[0]): number =>
      Math.max(1, (r.distance ?? aDistM) / aDistM);
    const trailBias = (r: NonNullable<DirectionsResponse["routes"]>[0]): number => {
      if (!trailSamples) return 0;
      const line = mbRouteLightLine(r);
      return line ? routeTrailOverlapScore(line, trailSamples) * 0.35 : 0;
    };
    const overlapPenalty = (line: LngLat[]): number => {
      let maxOv = 0;
      for (const ug of usedForDistinct) {
        maxOv = Math.max(maxOv, routeCorridorOverlapFraction(line, ug));
      }
      if (maxOv >= 0.93) return 2.5;
      if (maxOv >= 0.88) return 0.3;
      if (maxOv <= 0.72) return -0.1;
      return 0;
    };
    const isNoMotorwayRoute = (r: NonNullable<DirectionsResponse["routes"]>[0]): boolean =>
      noMwSorted.includes(r);
    const cPickScore = (
      r: NonNullable<DirectionsResponse["routes"]>[0],
      line: LngLat[]
    ): number =>
      durationFactor(r) * 0.38 +
      distanceFactor(r) * 0.18 +
      turnDensityPerKm(r) * 0.28 +
      overlapPenalty(line) +
      (isNoMotorwayRoute(r) ? -0.34 : 0) -
      trailBias(r);

    const cEligible = (r: NonNullable<DirectionsResponse["routes"]>[0]): boolean => {
      if (typeof r.duration === "number" && cMaxDur > 0 && r.duration > cMaxDur) return false;
      if (
        typeof r.distance === "number" &&
        aDistM > 0 &&
        r.distance > aDistM * MAX_C_ROUTE_DISTANCE_FACTOR
      ) {
        return false;
      }
      const c = r.geometry?.coordinates;
      if (!c?.length) return false;
      const gLight = coordsToLightLine(c, GEOM_COMPARE_MAX_VERTICES);
      if (routeIsBriefDivergenceOnly(navA.geometry, gLight)) return false;
      return !usedForDistinct.some((ug) => routesEffectivelySame(ug, gLight));
    };

    const noMwPool = noMwSorted.filter(cEligible);
    const cPool = noMwPool.length ? noMwPool : mergedRaw.filter(cEligible);
    const cRaw = cPool.sort((x, y) => {
      const xLine = mbRouteLightLine(x);
      const yLine = mbRouteLightLine(y);
      if (!xLine || !yLine) return 0;
      return cPickScore(x, xLine) - cPickScore(y, yLine);
    })[0];

    if (cRaw) {
      const navC = routeFromDirectionsApi(cRaw, "r-c", "balanced", "Country drive");
      if (navC && !out.some((existing) => sameRouteShapeLine(existing.geometry, navC.geometry))) {
        out.push(navC);
      }
    }

    return out;
  };

  let noMwSorted: MbRoutes = [];
  try {
    if (secondaryP) {
      const noMwData = await secondaryP;
      noMwSorted = sortRoutesByDurationAsc(noMwData.routes ?? []);
    } else if (wantMultiRoute) {
      const noMwData = await fetchDirectionsPrimary(
        accessToken,
        start,
        end,
        hasVia ? via : undefined,
        {
          alternatives: true,
          excludeMotorway: true,
          includeDetails,
          simplifiedOverview,
        },
        signal
      );
      noMwSorted = sortRoutesByDurationAsc(noMwData.routes ?? []);
    }
  } catch {
    /* keep empty — B/C fall back to primary alternates only */
  }

  const out = mergePools(noMwSorted);
  return out.slice(0, Math.min(targetPrimaryCount, out.length));
}

export type BuildTripFromMapboxResult = {
  plan: TripPlan;
  routeDestination: LngLat;
  routeStart: LngLat;
  snapNotice?: string;
};

/**
 * Build a trip from Mapbox Directions (same `TripPlan` shape as the mock router).
 * Route count is capped by `opts.maxRoutes` (Basic 1 / Plus 2).
 */
export async function buildTripFromMapbox(
  accessToken: string,
  start: LngLat,
  end: LngLat,
  labels: { origin: string; destination: string } = {
    origin: "Start",
    destination: "Destination",
  },
  opts?: {
    signal?: AbortSignal;
    via?: LngLat[];
    maxRoutes?: number;
    allowLocalTripThirdRoute?: boolean;
    preferThreeRoutes?: boolean;
    includeDetails?: boolean;
    stormAlerts?: NormalizedWeatherAlert[];
    radarAvoidanceEnabled?: boolean;
    excludeToll?: boolean;
    excludePoints?: LngLat[];
    trailRoutePersonalization?: boolean;
    singleRouteFromPosition?: boolean;
    skipStormLegRefinement?: boolean;
    rejoinShufflePass?: number;
  }
): Promise<BuildTripFromMapboxResult> {
  const routes = await collectMapboxRouteVariants(accessToken, start, end, opts);

  if (routes.length === 0) {
    throw new Error(
      "Could not build a driving route — try a point closer to a public road."
    );
  }

  return {
    plan: {
      originLabel: labels.origin,
      destinationLabel: labels.destination,
      routes,
    },
    routeDestination: end,
    routeStart: start,
  };
}
