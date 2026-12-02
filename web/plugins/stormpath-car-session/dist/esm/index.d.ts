export type CarSessionPublish = {
  navigating: boolean;
  destinationLabel?: string;
  /** Multi-line "name\nstreet\ncity, ST zip" for the CarPlay destination card. */
  destinationAddress?: string;
  advisoryLine?: string;
  maneuverLine?: string;
  conditionsJson?: string;
  /** JSON [{s,e,c}] — route-meter hazard spans + hex color for CarPlay line paint. */
  hazardSpansJson?: string;
  radarTileBase?: string;
  puckColor?: string;
  /** Posted limit in mph from Mapbox data only; 0 = no sourced value. */
  speedLimitMph?: number;
};

export type CarPlayPresenceResult = {
  connected: boolean;
  detached: boolean;
  /** Native diagnostics: the delegate-written persisted connection flag. */
  flagged?: boolean;
  /** Native diagnostics: role:activationState for every UIKit scene. */
  sceneStates?: string;
};

export interface StormpathCarSessionPlugin {
  publish(payload: CarSessionPublish): Promise<{ ok: boolean }>;
  clear(): Promise<void>;
  /** True while a CarPlay template scene is attached to this app.
   *  `detached` = "StormPath-only unplug": scene still attached but the car
   *  display is idle while the phone keeps the trip. */
  carPlayConnected(): Promise<CarPlayPresenceResult>;
  /**
   * Read-and-clear the hazard titles the CarPlay scene just announced
   * ("SEVERITY · label" strings from the phone's route-hazard snapshot).
   * Empty when nothing is pending — safe to poll.
   */
  carPlayHazardAlert(): Promise<{ titles: string[]; at: number }>;
}

export declare const StormpathCarSession: StormpathCarSessionPlugin;
