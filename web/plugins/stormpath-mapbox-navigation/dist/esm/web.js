import { WebPlugin } from "@capacitor/core";

/** Browser / Netlify: native Core is unavailable; DIY nav stays in the app. */
export class StormpathMapboxNavigationWeb extends WebPlugin {
  async isAvailable() {
    return { available: false };
  }

  async prepareActiveGuidance() {
    return { ok: false, message: "Native Mapbox Navigation Core is iOS-only." };
  }

  async startActiveGuidance() {
    return { ok: false, message: "Native Mapbox Navigation Core is iOS-only." };
  }

  async setVoiceGuidance(options) {
    return { ok: true, enabled: Boolean(options?.enabled) };
  }

  async setDrivePuckVisible(options) {
    return { ok: true, visible: Boolean(options?.visible) };
  }

  async setNativeMapVisible(options) {
    return {
      ok: true,
      visible: Boolean(options?.visible),
      revealed: false,
    };
  }

  async setRoadControls(options) {
    return { ok: true, count: options?.points?.length ?? 0 };
  }

  async setCarPlayAlternates(options) {
    return { ok: true, count: options?.lines?.length ?? 0 };
  }

  async commitGuidanceRoute() {
    return { applied: false };
  }

  async rejectGuidanceRoute() {
    return { rejected: false, displayed: false };
  }

  async stop() {}

  async stopOrphanedGuidance() {
    return { stopped: false };
  }

  async detachCarPlayGuidance() {
    return { detached: false };
  }

  async attachCarPlayGuidance() {
    return { attached: false };
  }

  async armIdleExit() {}

  async cancelIdleExit() {}
}
