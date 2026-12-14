import { useEffect, useState } from "react";
import { gno } from "../chain";
import { APPSTORE_REALM_PATH } from "../config";
import { isMissingRealm } from "./registry";

export type GalleryStatus = "checking" | "ready" | "unavailable";

/**
 * Whether the node can see the gallery realm right now. The Gallery stays visible either way; "unavailable"
 * only lets the interface show it muted, with the reason, instead of letting it fail when it is clicked.
 * A slow or failing node is not proof that the realm is missing, so only a clear "package not found" counts.
 * The check runs again whenever the tab is brought back, so the gallery comes alive by itself once the realm
 * becomes visible.
 */
export function useGalleryStatus(): GalleryStatus {
  const [status, setStatus] = useState<GalleryStatus>("checking");

  useEffect(() => {
    let live = true;
    let lastCheck = 0;
    const check = async () => {
      if (Date.now() - lastCheck < 30_000) return;
      lastCheck = Date.now();
      try {
        await gno().read(APPSTORE_REALM_PATH, "AppCount");
        if (live) setStatus("ready");
      } catch (error) {
        if (live) setStatus(isMissingRealm(error instanceof Error ? error.message : "") ? "unavailable" : "ready");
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

  return status;
}
