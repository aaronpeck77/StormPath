import { App } from "@capacitor/app";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { useEffect } from "react";

/**
 * Android's hardware/gesture back should behave like the web app's existing
 * Escape key first: close the sheet, drawer, or suggestion list on screen.
 * Returns true when one of those Escape handlers consumed the event.
 */
export function dispatchAndroidBackAsEscape(): boolean {
  const event = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  const active = document.activeElement;
  const target = active instanceof HTMLElement ? active : window;
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Hardware/gesture back handling for Android only. Web and iOS keep their native behavior. */
export function useAndroidBackButton(navigationStarted: boolean): void {
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return;
    let disposed = false;
    let listenerHandle: PluginListenerHandle | null = null;

    void App.addListener("backButton", ({ canGoBack }) => {
      if (dispatchAndroidBackAsEscape()) return;
      if (canGoBack) {
        window.history.back();
        return;
      }
      if (navigationStarted) {
        void App.minimizeApp().catch(() => undefined);
        return;
      }
      void App.exitApp().catch(() => undefined);
    }).then((handle) => {
      if (disposed) void handle.remove().catch(() => undefined);
      else listenerHandle = handle;
    });

    return () => {
      disposed = true;
      if (listenerHandle) void listenerHandle.remove().catch(() => undefined);
    };
  }, [navigationStarted]);
}
