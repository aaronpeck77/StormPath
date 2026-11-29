import type { RouteForecast } from "../services/tomorrowIo";
import { corridorWeatherHeadline } from "./corridorIntervalDisplay";
import { formatOffsetClock } from "./departureScan";

/**
 * "What's the weather going to be at the destination when I get there?" —
 * the single most natural weather question a driver asks, answered from the
 * corridor forecast's final interval (the one sampled at the destination for
 * the arrival time). No extra fetches: the corridor pipeline already pulls
 * this data for route weather. Plus-only surfacing (gate lives in the props
 * builder — this module is a pure derivation).
 */

export type DestinationArrivalForecast = {
  destinationLabel: string;
  /** "6:20 PM" — clock time at the trip ETA. */
  arriveClockLabel: string;
  tempF: number;
  /** Driver-facing condition — winter hazards get road-impact wording. */
  headline: string;
  /** "Wind 14 mph · gusts 28 mph" — only when wind is worth a driver's attention. */
  windLine: string | null;
  /** 0–1 — lets the card hedge when precip is possible but not certain. */
  precipProbability: number;
  lat: number;
  lng: number;
};

/** Wind worth mentioning: gusts at highway-affecting levels, or steady wind
 * high enough to feel on exposed road. */
const WIND_LINE_GUST_MIN_MPH = 20;
const WIND_LINE_SPEED_MIN_MPH = 15;

/** If the corridor coverage stops well short of the trip ETA, the final
 * interval isn't really "the destination" — better an honest absence than a
 * wrong answer labeled with the destination's name. */
const ETA_COVERAGE_SLACK_MIN = 45;
const ETA_COVERAGE_RATIO = 0.75;

export function deriveDestinationArrival(opts: {
  forecast: RouteForecast | null | undefined;
  destinationLabel: string | null | undefined;
  /** Trip minutes from now — live drive ETA when navigating, plan ETA otherwise. */
  etaMinutes: number | null | undefined;
  nowMs?: number;
}): DestinationArrivalForecast | null {
  const intervals = opts.forecast?.intervals;
  if (!intervals?.length) return null;
  const label = opts.destinationLabel?.trim();
  if (!label) return null;

  const last = intervals.reduce((a, b) => (b.etaMinutes > a.etaMinutes ? b : a));
  const eta = opts.etaMinutes ?? null;
  if (eta != null && eta > 0) {
    const coveredEnough =
      last.etaMinutes >= Math.min(eta - ETA_COVERAGE_SLACK_MIN, eta * ETA_COVERAGE_RATIO);
    if (!coveredEnough) return null;
  }

  const arriveMin = eta != null && eta > 0 ? eta : last.etaMinutes;
  const nowMs = opts.nowMs ?? Date.now();

  const gust = last.windGustMph ?? 0;
  const speed = last.windSpeedMph ?? 0;
  const windLine =
    gust >= WIND_LINE_GUST_MIN_MPH || speed >= WIND_LINE_SPEED_MIN_MPH
      ? `Wind ${Math.round(speed)} mph` + (gust > speed ? ` · gusts ${Math.round(gust)} mph` : "")
      : null;

  return {
    destinationLabel: label,
    arriveClockLabel: formatOffsetClock(arriveMin, nowMs),
    tempF: last.tempF,
    headline: corridorWeatherHeadline(last.weatherCode),
    windLine,
    precipProbability: last.precipProbability,
    lat: last.lat,
    lng: last.lng,
  };
}
