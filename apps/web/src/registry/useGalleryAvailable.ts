import { useEffect, useState } from "react";
import { gno } from "../chain";
import { APPSTORE_REALM_PATH } from "../config";
import { isMissingRealm } from "./registry";

/**
 * Whether to offer the app gallery. It is offered once the node can see the gallery realm, so nobody is shown
 * a feature that cannot work on this network. A slow or failing node is not proof that the realm is missing, so
 * only a clear "package not found" hides it. The check runs again whenever the tab is brought back, which
 * lets the gallery appear by itself once the realm becomes visible.
 */
export function useGalleryAvailable(): boolean {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let live = true;
    let lastCheck = 0;
    const check = async () => {
      if (Date.now() - lastCheck < 30_000) return;
      lastCheck = Date.now();
      try {
        await gno().read(APPSTORE_REALM_PATH, "AppCount");
        if (live) setAvailable(true);
      } catch (error) {
        if (live) setAvailable(!isMissingRealm(error instanceof Error ? error.message : ""));
      }
    };
    void check();
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return available;
}
