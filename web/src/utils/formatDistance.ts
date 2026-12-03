import { roadUsesMiles } from "./displayUnits";

/** Short distance for UI chips (search, toolbar, banners). */
export function formatDistanceShort(meters: number | null, useMiles: boolean): string {
  if (meters == null || !Number.isFinite(meters) || meters < 0) return "";
  if (useMiles) {
    const miles = meters / 1609.344;
    if (miles < 0.1) return `${Math.round(meters * 3.28084)} ft`;
    if (miles < 10) return `${miles.toFixed(1)} mi`;
    return `${Math.round(miles)} mi`;
  }
  if (meters < 950) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

/** Match CarPlay's CPTravelEstimates distance labels: tenths all the way. */
export function formatCarPlayDistance(meters: number | null, useMiles: boolean): string {
  if (meters == null || !Number.isFinite(meters) || meters < 0) return "";
  if (useMiles) {
    const miles = meters / 1609.344;
    if (miles >= 0.1) return `${(Math.round(miles * 10) / 10).toFixed(1)} mi`;
    return `${meters > 0 ? Math.max(50, Math.round((meters * 3.28084) / 50) * 50) : 0} ft`;
  }
  if (meters >= 1000) return `${(Math.round(meters / 100) / 10).toFixed(1)} km`;
  return `${meters > 0 ? Math.max(10, Math.round(meters / 10) * 10) : 0} m`;
}

/** Miles in the US and the UK. Kilometers everywhere else, including Ireland. */
export function useMilesForLngLat(lngLat: [number, number] | null | undefined): boolean {
  return roadUsesMiles(lngLat);
}
