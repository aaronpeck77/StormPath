import type { NavRoute, PostedSpeedSample } from "./types";

/**
 * Master switch for every posted-limit display (phone Lim stat, Drive HUD,
 * CarPlay sign, companion chip). Build 564 drive test: Mapbox maxspeed / horizon
 * values lag zone changes by minutes and can't be trusted — Bill's call was to
 * show nothing until a reliably accurate source exists. Re-enabled for the
 * data-vs-plumbing forensic drive: the Lim trail in drive dumps records exactly
 * what the sign displayed minute-by-minute so a test drive answers whether the
 * failure was stale data or position misalignment.
 */
export const SPEED_LIMIT_DISPLAY_ENABLED = true;

/** How far past the end of a known zone the sign may hold its value across unknown-coverage
 * gaps before blanking. ~quarter mile: long enough to bridge fragmentary annotation gaps,
 * far too short to carry a stale limit into a real zone change (which is annotated and wins anyway). */
export const POSTED_SPEED_UNKNOWN_HOLD_M = 400;

/** Mapbox Directions `maxspeed` annotation entry → mph, or null when unknown / unlimited. */
export function mapboxMaxSpeedToMph(entry: unknown): number | null {
  if (entry == null) return null;
  if (typeof entry === "string") {
    if (entry === "unknown" || entry === "none") return null;
    return null;
  }
  if (typeof entry !== "object") return null;
  const o = entry as { speed?: unknown; unit?: unknown; unlimited?: unknown };
  if (o.unlimited === true) return null;
  const speed = o.speed;
  if (typeof speed !== "number" || !Number.isFinite(speed) || speed <= 0) return null;
  const unit = typeof o.unit === "string" ? o.unit.toLowerCase() : "";
  if (unit === "mph" || unit === "mi/h") return Math.round(speed);
  if (unit === "km/h" || unit === "kph") return Math.round(speed * 0.621371);
  /* Missing unit is ambiguous (mph vs km/h) — never guess; wrong Lim invites liability. */
  return null;
}

/** Posted limit at `alongMeters` from Mapbox samples (null when data missing). */
export function postedSpeedMphAt(
  route: Pick<NavRoute, "postedSpeedSamples"> | undefined,
  alongMeters: number
): number | null {
  const samples = route?.postedSpeedSamples;
  if (!samples?.length) return null;
  if (alongMeters <= samples[0]!.alongMeters) {
    const first = samples[0]!.mph;
    return first > 0 ? first : null;
  }
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (samples[mid]!.alongMeters <= alongMeters) lo = mid;
    else hi = mid - 1;
  }
  /* mph 0 is an explicit unknown-coverage marker — the segment exists in the
   * annotation but Mapbox has no limit for it. Returning the previous zone's
   * value here is what made build 564 lie through whole neighborhoods. */
  const mph = samples[lo]!.mph;
  if (mph > 0) return mph;
  /* Drive-test Nov 30 2026: coverage is fragmentary in towns and parts of the
   * interstate — small unknown gaps flickered the sign off for seconds at a time
   * (minute-resolution Lim trail showed value/?/value oscillation inside single
   * minutes). Hold the last known limit across SHORT unknown gaps only. The hold
   * is distance-bounded so it can never lie the way 564 did, and it never
   * overrides real data: a freshly annotated zone always wins. */
  let j = lo - 1;
  while (j >= 0 && samples[j]!.mph <= 0) j -= 1;
  if (j < 0) return null;
  const gapStartM = samples[j + 1]!.alongMeters;
  if (alongMeters - gapStartM <= POSTED_SPEED_UNKNOWN_HOLD_M) return samples[j]!.mph;
  return null;
}

/** Collapse consecutive identical limits (keeps first alongM per run). */
export function dedupePostedSpeedSamples(samples: PostedSpeedSample[]): PostedSpeedSample[] {
  const out: PostedSpeedSample[] = [];
  for (const s of samples) {
    const prev = out[out.length - 1];
    if (prev && prev.mph === s.mph) continue;
    out.push(s);
  }
  return out;
}
