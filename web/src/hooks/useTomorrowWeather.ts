/**
 * Tomorrow.io weather hooks.
 *
 * useTomorrowMinutePrecip – 60-minute precipitation outlook at the user's position.
 * useTomorrowRouteForecast – hourly conditions along the active route.
 *
 * Both hooks are no-ops when apiKey is falsy, so they degrade gracefully
 * in dev/CI environments without a Tomorrow.io key.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LngLat } from "../nav/types";
import {
  fetchOpenWeatherPointHourly24h,
  isOpenWeatherRateLimited,
} from "../services/openWeatherClient";
import {
  buildTimelinesWaypointsForGeometry,
  enrichRouteForecastConvective,
  fetchMinutePrecip,
  fetchPointHourlyForecast,
  fetchRouteForecast,
  isTomorrowIoRateLimited,
  routeForecastEtasAlignWithPlan,
  type MinutePrecipForecast,
  type PointDailyForecast,
  type PointHourlyForecast,
  type RouteForecast,
} from "../services/tomorrowIo";
import {
  fetchWeatherKitMinutePrecip,
  fetchWeatherKitPointLocal,
  fetchWeatherKitRouteForecast,
  isWeatherKitTokenBlocked,
} from "../services/weatherKit";
import {
  fetchOpenMeteoRouteForecast,
  mergeOpenMeteoIntoRouteForecast,
  routeForecastNeedsBackstop,
} from "../services/openMeteoRouteForecast";
import {
  QUOTA_NO_ROUTE_FORECAST_NOTE,
  corridorRouteSig,
  readRouteForecastCache,
  STALE_ROUTE_FORECAST_NOTE,
  writeRouteForecastCache,
} from "../services/routeCorridorWeatherCache";

// ── Minute precip ─────────────────────────────────────────────────────────────

/** How often to re-fetch the minute precip (5 min idle; shorter while navigating so
 *  rapidly-developing storms register quickly). */
const MINUTE_PRECIP_POLL_MS = 5 * 60 * 1000;
const MINUTE_PRECIP_POLL_NAV_MS = 8 * 60 * 1000;
/** How many meters the user must move before a fresh fetch is triggered. */
const MINUTE_PRECIP_MOVE_THRESHOLD_M = 3000;

function haversineM(a: LngLat, b: LngLat): number {
  const R = 6_371_000;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLng = ((b[0] - a[0]) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[1] * Math.PI) / 180) *
      Math.cos((b[1] * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

/**
 * Fetches and caches a 60-minute minute-by-minute precipitation outlook.
 * Re-fetches every 5 minutes or when the user moves > 3 km.
 */
export function useTomorrowMinutePrecip(
  apiKey: string,
  userLngLat: LngLat | null,
  /** When false, no network calls (saves Tomorrow.io hourly quota until user opens weather UI). */
  enabled = false,
  /** Slower refresh while navigating — corridor route forecast covers the leg. */
  slowPollWhileNavigating = false,
  weatherKitEnabled = false
): MinutePrecipForecast | null {
  const pollMs = slowPollWhileNavigating ? MINUTE_PRECIP_POLL_NAV_MS : MINUTE_PRECIP_POLL_MS;
  const [forecast, setForecast] = useState<MinutePrecipForecast | null>(null);
  const lastFetchLngLat = useRef<LngLat | null>(null);
  const lastFetchTime = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const hasProvider = weatherKitEnabled || Boolean(apiKey);
    if (!enabled || !hasProvider || !userLngLat) return;
    if (!weatherKitEnabled && isTomorrowIoRateLimited()) return;
    if (weatherKitEnabled && isWeatherKitTokenBlocked()) return;

    const now = Date.now();
    const lastLng = lastFetchLngLat.current;
    const tooSoon = now - lastFetchTime.current < pollMs;
    const tooClose =
      lastLng != null && haversineM(lastLng, userLngLat) < MINUTE_PRECIP_MOVE_THRESHOLD_M;

    if (tooSoon && tooClose) return;

    // Abort any in-flight request.
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const [lng, lat] = userLngLat;
    lastFetchTime.current = now;
    lastFetchLngLat.current = userLngLat;

    const fetcher = weatherKitEnabled
      ? fetchWeatherKitMinutePrecip(lat, lng, ac.signal)
      : fetchMinutePrecip(apiKey, lat, lng, ac.signal);

    fetcher
      .then((f) => { if (!ac.signal.aborted) setForecast(f); })
      .catch((e) => {
        if (!ac.signal.aborted && import.meta.env.DEV) {
          console.warn("[Weather] minute precip fetch failed:", e);
        }
      });

    return () => { ac.abort(); };
  }, [
    enabled,
    apiKey,
    weatherKitEnabled,
    // Quantise position to ~3 km grid to avoid re-firing on every GPS tick.
    userLngLat ? Math.round(userLngLat[0] * 33) : null,
    userLngLat ? Math.round(userLngLat[1] * 33) : null,
    pollMs,
  ]);

  // Set up a timer to re-fetch on poll interval regardless of movement.
  useEffect(() => {
    const hasProvider = weatherKitEnabled || Boolean(apiKey);
    if (!enabled || !hasProvider || !userLngLat) return;
    const id = setInterval(() => {
      lastFetchTime.current = 0; // force refresh on next position update
    }, pollMs);
    return () => clearInterval(id);
  }, [enabled, apiKey, weatherKitEnabled, !!userLngLat, pollMs]);

  return forecast;
}

// ── Local 24-hour hourly ──────────────────────────────────────────────────────

const HOURLY_POINT_POLL_MS = 30 * 60 * 1000;
const HOURLY_POINT_MOVE_THRESHOLD_M = 5000;

/**
 * 24-hour hourly outlook at the user's position.
 * Tomorrow.io (1 h steps) when available; otherwise OpenWeather (3 h steps).
 */
export function useLocalHourlyForecast(
  tioApiKey: string,
  openWeatherApiKey: string,
  userLngLat: LngLat | null,
  enabled = false,
  /** When false, skip OpenWeather hourly even if a key is set (Tomorrow.io is primary). */
  openWeatherEnabled = true,
  weatherKitEnabled = false
): PointHourlyForecast | null {
  const [forecast, setForecast] = useState<PointHourlyForecast | null>(null);
  const lastFetchLngLat = useRef<LngLat | null>(null);
  const lastFetchTime = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled || !userLngLat) return;
    if (!weatherKitEnabled && !tioApiKey && !openWeatherApiKey) return;

    const now = Date.now();
    const lastLng = lastFetchLngLat.current;
    const tooSoon = now - lastFetchTime.current < HOURLY_POINT_POLL_MS;
    const tooClose =
      lastLng != null && haversineM(lastLng, userLngLat) < HOURLY_POINT_MOVE_THRESHOLD_M;
    if (tooSoon && tooClose) return;

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const [lng, lat] = userLngLat;
    lastFetchTime.current = now;
    lastFetchLngLat.current = userLngLat;

    const run = async () => {
      if (weatherKitEnabled && !isWeatherKitTokenBlocked() && !ac.signal.aborted) {
        try {
          const { hourly } = await fetchWeatherKitPointLocal(lat, lng, ac.signal);
          if (!ac.signal.aborted) {
            setForecast(hourly);
            return;
          }
        } catch (e) {
          if (!ac.signal.aborted && import.meta.env.DEV) {
            console.warn("[WeatherKit] point hourly failed:", e);
          }
        }
      }
      if (tioApiKey && !weatherKitEnabled && !isTomorrowIoRateLimited() && !ac.signal.aborted) {
        try {
          const f = await fetchPointHourlyForecast(tioApiKey, lat, lng, ac.signal);
          if (!ac.signal.aborted) {
            setForecast(f);
            return;
          }
        } catch (e) {
          if (!ac.signal.aborted && !isTomorrowIoRateLimited() && import.meta.env.DEV) {
            console.warn("[TomorrowIO] point hourly failed:", e);
          }
        }
      }
      if (
        openWeatherEnabled &&
        !weatherKitEnabled &&
        openWeatherApiKey &&
        !isOpenWeatherRateLimited() &&
        !ac.signal.aborted
      ) {
        try {
          const f = await fetchOpenWeatherPointHourly24h(openWeatherApiKey, lat, lng);
          if (!ac.signal.aborted) setForecast(f);
        } catch (e) {
          if (
            !ac.signal.aborted &&
            import.meta.env.DEV &&
            !isOpenWeatherRateLimited() &&
            !(e instanceof Error && e.message.includes("rate limited"))
          ) {
            console.warn("[OpenWeather] point hourly failed:", e);
          }
        }
      }
    };

    void run();
    return () => {
      ac.abort();
    };
  }, [
    enabled,
    weatherKitEnabled,
    tioApiKey,
    openWeatherApiKey,
    openWeatherEnabled,
    userLngLat ? Math.round(userLngLat[0] * 20) : null,
    userLngLat ? Math.round(userLngLat[1] * 20) : null,
  ]);

  useEffect(() => {
    if (!enabled || !userLngLat) return;
    if (!weatherKitEnabled && !tioApiKey && !openWeatherApiKey) return;
    const id = setInterval(() => {
      lastFetchTime.current = 0;
    }, HOURLY_POINT_POLL_MS);
    return () => clearInterval(id);
  }, [enabled, openWeatherEnabled, weatherKitEnabled, tioApiKey, openWeatherApiKey, !!userLngLat]);

  return forecast;
}

/** Multi-day outlook (WeatherKit forecastDaily). */
export function useLocalDailyForecast(
  userLngLat: LngLat | null,
  enabled = false,
  weatherKitEnabled = false
): PointDailyForecast | null {
  const [forecast, setForecast] = useState<PointDailyForecast | null>(null);
  const lastFetchLngLat = useRef<LngLat | null>(null);
  const lastFetchTime = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!userLngLat || !weatherKitEnabled) {
      setForecast(null);
      return;
    }
    if (!enabled) return;

    const now = Date.now();
    const lastLng = lastFetchLngLat.current;
    const tooSoon = now - lastFetchTime.current < HOURLY_POINT_POLL_MS;
    const tooClose =
      lastLng != null && haversineM(lastLng, userLngLat) < HOURLY_POINT_MOVE_THRESHOLD_M;
    if (tooSoon && tooClose) return;

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const [lng, lat] = userLngLat;

    const run = async () => {
      if (isWeatherKitTokenBlocked() || ac.signal.aborted) return;
      lastFetchTime.current = Date.now();
      lastFetchLngLat.current = userLngLat;
      try {
        const { daily } = await fetchWeatherKitPointLocal(lat, lng, ac.signal);
        if (!ac.signal.aborted) setForecast(daily);
      } catch (e) {
        if (!ac.signal.aborted && import.meta.env.DEV) {
          console.warn("[WeatherKit] daily forecast failed:", e);
        }
      }
    };

    void run();
    return () => ac.abort();
  }, [
    enabled,
    weatherKitEnabled,
    userLngLat ? Math.round(userLngLat[0] * 20) : null,
    userLngLat ? Math.round(userLngLat[1] * 20) : null,
  ]);

  useEffect(() => {
    if (!enabled || !userLngLat || !weatherKitEnabled) return;
    const id = setInterval(() => {
      lastFetchTime.current = 0;
    }, HOURLY_POINT_POLL_MS);
    return () => clearInterval(id);
  }, [enabled, weatherKitEnabled, !!userLngLat]);

  useEffect(() => {
    if (!enabled || !userLngLat || !weatherKitEnabled) return;
    if (!isWeatherKitTokenBlocked()) return;
    const id = setInterval(() => {
      lastFetchTime.current = 0;
    }, 10_000);
    return () => clearInterval(id);
  }, [enabled, weatherKitEnabled, !!userLngLat]);

  return forecast;
}

// ── Route forecast ────────────────────────────────────────────────────────────

/** Re-fetch when route changes or every 20 min — hourly corridor data, not radar. */
const ROUTE_FORECAST_POLL_MS = 20 * 60 * 1000;

export type RouteForecastHookResult = {
  forecast: RouteForecast | null;
  bumpRouteForecastRefresh: () => void;
  routeForecastRefreshing: boolean;
  routeForecastRefreshBlocked: string | null;
  routeForecastUsingCache: boolean;
};

/**
 * Fetches hourly weather conditions along the active route, sampled at regular
 * intervals. Returns null forecast when no route or no API key.
 *
 * @param speedMps - Current/estimated driving speed in m/s (used to estimate
 *   ETA at each waypoint).
 */
export function useTomorrowRouteForecast(
  apiKey: string,
  routeGeometry: LngLat[] | null,
  speedMps: number,
  enabled = false,
  weatherKitEnabled = false,
  /** Mapbox / guidance trip duration — aligns hourly samples to drive ETA. */
  planEtaMinutes: number | null = null
): RouteForecastHookResult {
  const [forecast, setForecast] = useState<RouteForecast | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshBlocked, setRefreshBlocked] = useState<string | null>(null);
  const [usingCache, setUsingCache] = useState(false);
  const lastRouteSig = useRef("");
  const lastFetchTime = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const forceRefreshRef = useRef(false);

  const applyCachedForecast = useCallback(
    (sig: string, geometry: LngLat[] | null): RouteForecast | null => {
      const cached = readRouteForecastCache(sig, geometry);
      if (!cached?.intervals.length) return null;
      if (!routeForecastEtasAlignWithPlan(cached, planEtaMinutes)) return null;
      setForecast(cached);
      setUsingCache(true);
      return cached;
    },
    [planEtaMinutes]
  );

  const bumpRouteForecastRefresh = useCallback(() => {
    lastRouteSig.current = "";
    lastFetchTime.current = 0;
    forceRefreshRef.current = true;
    setRefreshBlocked(null);
    setRefreshing(true);
    setRefreshKey((k) => k + 1);
  }, []);

  const waypoints = useMemo(
    () =>
      routeGeometry
        ? buildTimelinesWaypointsForGeometry(routeGeometry, speedMps, planEtaMinutes)
        : null,
    [routeGeometry, speedMps, planEtaMinutes]
  );

  const routeSig = useMemo(() => {
    if (!routeGeometry?.length) return "";
    const geom = corridorRouteSig(routeGeometry);
    const etaBucket =
      planEtaMinutes != null && planEtaMinutes > 0
        ? Math.round(planEtaMinutes / 20)
        : 0;
    return etaBucket > 0 ? `${geom}|e${etaBucket}` : geom;
  }, [routeGeometry, planEtaMinutes]);

  useEffect(() => {
    if (!routeSig || !routeGeometry?.length) {
      setForecast(null);
      setUsingCache(false);
      setRefreshBlocked(null);
      lastRouteSig.current = "";
      return;
    }
    const cached = readRouteForecastCache(routeSig, routeGeometry);
    if (cached?.intervals.length && routeForecastEtasAlignWithPlan(cached, planEtaMinutes)) {
      setForecast(cached);
      setUsingCache(true);
    } else {
      setForecast(null);
      setUsingCache(false);
    }
  }, [routeSig, routeGeometry, planEtaMinutes]);

  useEffect(() => {
    const force = forceRefreshRef.current;
    if (force) forceRefreshRef.current = false;

    if (!routeSig) {
      setRefreshing(false);
      return;
    }

    /* Only a missing corridor bails out — a missing key does NOT: Open-Meteo
     * is keyless and still fills the lanes (Bill, Dec 3: no-key device left
     * Temp/Precip dead because this bail skipped the whole fetch). */
    if (!waypoints) {
      if (force) {
        setRefreshBlocked("Route weather unavailable — no API key or route shape.");
      }
      setRefreshing(false);
      return;
    }

    const rateLimited = weatherKitEnabled
      ? isWeatherKitTokenBlocked()
      : isTomorrowIoRateLimited();
    const showCachedOnly = (note: string) => {
      if (routeGeometry && applyCachedForecast(routeSig, routeGeometry)) {
        setRefreshBlocked(note);
      } else {
        setRefreshBlocked(QUOTA_NO_ROUTE_FORECAST_NOTE);
      }
      setRefreshing(false);
    };

    // Track whether the route itself changed so we can bypass the per-location
    // in-memory cache.  A brand-new route must never serve 12-min-old data.
    const isNewRoute = routeSig !== lastRouteSig.current;

    if (!force) {
      if (!enabled) {
        if (!forecast && routeGeometry) applyCachedForecast(routeSig, routeGeometry);
        setRefreshing(false);
        return;
      }
      if (rateLimited) {
        showCachedOnly(STALE_ROUTE_FORECAST_NOTE);
        return;
      }

      const now = Date.now();
      const stale = now - lastFetchTime.current > ROUTE_FORECAST_POLL_MS;

      if (!isNewRoute && !stale) return;
    } else if (rateLimited) {
      showCachedOnly(STALE_ROUTE_FORECAST_NOTE);
      return;
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setRefreshing(true);
    setRefreshBlocked(null);

    // Manual refresh drops the per-cell cache. A new route still fetches, but
    // overlapping cells reuse the hourly TTL so A/B switches are not 4× Apple hits.
    const bypass = force ? { bypassCache: true as const } : undefined;
    const tioOpts = {
      ...bypass,
      geometry: routeGeometry ?? undefined,
    };

    const runFetch = async (): Promise<RouteForecast> => {
      try {
        let f: RouteForecast;
        if (!weatherKitEnabled && !apiKey) {
          /* Keyless build/device: Open-Meteo is the only provider — go
           * straight to it so corridor Temp/Precip still populate. */
          const om = await fetchOpenMeteoRouteForecast(waypoints!, ac.signal);
          if (!om?.intervals.length) throw new Error("route forecast unavailable");
          return om;
        }
        if (weatherKitEnabled) {
          f = await fetchWeatherKitRouteForecast(waypoints!, ac.signal, bypass);
          if (
            apiKey &&
            routeGeometry?.length &&
            !isTomorrowIoRateLimited() &&
            !ac.signal.aborted
          ) {
            try {
              f = await enrichRouteForecastConvective(apiKey, routeGeometry, f, ac.signal);
            } catch {
              /* convective enrichment is optional */
            }
          }
        } else {
          f = await fetchRouteForecast(apiKey, waypoints!, ac.signal, tioOpts);
        }
        /* Open-Meteo backstop: primary came back with dead slots → fill them
         * so Temp/Precip lanes always have forecast data to draw. */
        if (!ac.signal.aborted && routeForecastNeedsBackstop(f)) {
          try {
            const om = await fetchOpenMeteoRouteForecast(waypoints!, ac.signal);
            if (om?.intervals.length) f = mergeOpenMeteoIntoRouteForecast(f, om);
          } catch {
            /* backstop is best-effort — primary stands */
          }
        }
        return f;
      } catch (primaryErr) {
        /* Primary failed entirely — an Open-Meteo corridor beats "no data". */
        try {
          const om = await fetchOpenMeteoRouteForecast(waypoints!, ac.signal);
          if (om?.intervals.length && !ac.signal.aborted) return om;
        } catch {
          /* fall through to the original error path */
        }
        throw primaryErr;
      }
    };

    void runFetch()
      .then((f) => {
        if (!ac.signal.aborted) {
          lastRouteSig.current = routeSig;
          lastFetchTime.current = Date.now();
          writeRouteForecastCache(routeSig, f, routeGeometry);
          setForecast(f);
          setUsingCache(false);
          setRefreshBlocked(null);
        }
      })
      .catch((e) => {
        if (!ac.signal.aborted) {
          const limited = weatherKitEnabled
            ? isWeatherKitTokenBlocked() || String(e).includes("token")
            : isTomorrowIoRateLimited() || String(e).includes("rate limited");
          if (limited) {
            showCachedOnly(STALE_ROUTE_FORECAST_NOTE);
          } else {
            if (import.meta.env.DEV) {
              console.warn("[Weather] route forecast fetch failed:", e);
            }
            showCachedOnly("Route weather unavailable — tap Refresh to retry.");
          }
        }
      })
      .finally(() => {
        if (!ac.signal.aborted) setRefreshing(false);
      });

    return () => {
      ac.abort();
    };
  }, [enabled, apiKey, weatherKitEnabled, routeSig, routeGeometry, waypoints, refreshKey, applyCachedForecast, forecast]);

  return {
    forecast,
    bumpRouteForecastRefresh,
    routeForecastRefreshing: refreshing,
    routeForecastRefreshBlocked: refreshBlocked,
    routeForecastUsingCache: usingCache,
  };
}
