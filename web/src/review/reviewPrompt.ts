import { StormpathStoreReview } from "@stormpath/store-review";
import { safeStorage } from "../storage/safeStorage";

/**
 * App Store review prompt policy. The store page's rating count is the single
 * biggest conversion lever a niche app has — and the only traffic-independent
 * one. The system caps display at ~3 prompts/year/user and never shows it in
 * TestFlight, so asking is cheap; our own policy just picks a genuinely happy
 * moment:
 *
 *   - the driver has completed at least MIN_TRIPS real trips (they know the
 *     product — a first-trip prompt would be noise)
 *   - we asked at most once per COOLDOWN_MS, far inside Apple's own cap
 *   - only ever at trip end (never mid-drive, never at launch)
 *
 * Trigger: noteTripCompletedForReview() from the native "arrived" path.
 */

const TRIPS_KEY = "review.completedTrips";
const LAST_PROMPT_KEY = "review.lastPromptAt";
const MIN_TRIPS = 3;
const COOLDOWN_MS = 90 * 24 * 3_600_000;

export function reviewCompletedTrips(): number {
  return Number(safeStorage.get(TRIPS_KEY) ?? 0) || 0;
}

/** Called when a trip ends in a real arrival. Conservative: any failure to
 * ask is invisible by design — the system may decline to show anyway. */
export function noteTripCompletedForReview(): void {
  const trips = reviewCompletedTrips() + 1;
  safeStorage.set(TRIPS_KEY, String(trips));
  if (trips < MIN_TRIPS) return;
  const last = Number(safeStorage.get(LAST_PROMPT_KEY) ?? 0) || 0;
  if (Date.now() - last < COOLDOWN_MS) return;
  safeStorage.set(LAST_PROMPT_KEY, String(Date.now()));
  void StormpathStoreReview.requestReview().catch(() => {
    /* web platform / no foreground scene — fine, next trip tries again */
  });
}

/** Test-only. */
export function __resetReviewPromptForTests(): void {
  safeStorage.remove(TRIPS_KEY);
  safeStorage.remove(LAST_PROMPT_KEY);
}
