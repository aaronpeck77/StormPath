import type { DestinationArrivalForecast } from "../forecast/destinationArrival";
import { fahrenheitToCelsius, mphToKmh, weatherUsesFahrenheit, roadUsesMiles } from "../utils/displayUnits";

/**
 * The destination-arrival answer card — sits directly under the local
 * forecast in the expanded advisory, visually a sibling board (zone tag +
 * place + meta) so the two read as a pair: where you are / where you're going.
 * Plus-only; the props builder nulls the model for everyone else.
 */
export function AdvisoryDestinationForecast({
  arrival,
}: {
  arrival: DestinationArrivalForecast;
}) {
  const useCelsius = !weatherUsesFahrenheit([arrival.lng, arrival.lat]);
  const miles = roadUsesMiles([arrival.lng, arrival.lat]);
  const temp = useCelsius ? Math.round(fahrenheitToCelsius(arrival.tempF)) : Math.round(arrival.tempF);
  const windLine = (() => {
    if (!arrival.windLine) return null;
    if (miles) return arrival.windLine;
    return arrival.windLine.replace(/(\d+(?:\.\d+)?) mph/g, (_m, v) => `${Math.round(mphToKmh(Number(v)))} km/h`);
  })();

  return (
    <section
      className="adv-dash adv-dash--dest"
      aria-label={`Destination forecast for ${arrival.destinationLabel}`}
    >
      <header className="adv-dash__zone">
        <div className="adv-dash__zone-main">
          <span className="adv-dash__zone-tag">Destination Forecast</span>
          <span className="adv-dash__zone-place">{arrival.destinationLabel}</span>
        </div>
        <span className="adv-dash__zone-meta">arriving {arrival.arriveClockLabel}</span>
      </header>

      <div className="adv-dash__block adv-dash__block--now">
        <div className="adv-dash__hero">
          <div className="adv-dash__hero-temp" aria-hidden>
            {temp}
            <span className="adv-dash__hero-degree">°</span>
          </div>
          <div className="adv-dash__hero-body">
            <p className="adv-dash__dest-headline">{arrival.headline}</p>
            {windLine ? <p className="adv-dash__dest-detail">{windLine}</p> : null}
            {arrival.precipProbability >= 0.3 && !/rain|snow|ice|sleet|drizzle|storm/i.test(arrival.headline) ? (
              <p className="adv-dash__dest-detail">
                Precipitation possible ({Math.round(arrival.precipProbability * 100)}%)
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
