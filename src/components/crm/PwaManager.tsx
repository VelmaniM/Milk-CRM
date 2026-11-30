"use client";

import { useEffect } from "react";

/**
 * Registers the PWA Service Worker silently in the background so Google Chrome
 * enables its native address-bar Install option without adding in-page UI buttons.
 */
export function PwaProvider() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Ignore registration errors in restricted environments
      });
    }
  }, []);

  return null;
}
