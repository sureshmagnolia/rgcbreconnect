"use client";
import { useEffect } from "react";
import { appMode } from "@/lib/app-mode";

/**
 * Runs once per page load:
 * - registers the tiny offline-page service worker (public/sw.js; it caches no member data)
 * - notes whether we're inside the Android app / an installed web app, as <html data-app="…">,
 *   and removes the ?app=android marker from the address so shared links stay clean.
 */
export function AppShell() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }
    const url = new URL(location.href);
    if (url.searchParams.get("app") === "android") {
      sessionStorage.setItem("rc-app", "android");
      url.searchParams.delete("app");
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    }
    const mode = appMode();
    if (mode !== "browser") sessionStorage.setItem("rc-app", mode);
    document.documentElement.dataset.app = mode;
  }, []);
  return null;
}
