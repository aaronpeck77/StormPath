/**
 * US R2-1 speed-limit sign — white panel, black text, SPEED LIMIT over the
 * number. Floats top-left under the advisory strip while navigating (the slot
 * the radar clock used to occupy). Rendered only when a sourced value exists
 * — never a class estimate, never a guess.
 */
export function SpeedLimitSign({ mph }: { mph: number }) {
  return (
    <div className="speed-limit-sign" aria-label={`Speed limit ${mph}`}>
      <span className="speed-limit-sign__caps">Speed</span>
      <span className="speed-limit-sign__caps">Limit</span>
      <span className="speed-limit-sign__num">{Math.round(mph)}</span>
    </div>
  );
}
