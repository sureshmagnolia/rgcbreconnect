"use client";
import { useEffect } from "react";

/**
 * After a new deployment, a page left open from the old version can't call the new server's actions
 * ("Server Action … was not found"). When that happens, reload once to pick up the new version.
 */
export function StaleVersionGuard() {
  useEffect(() => {
    const stale = (m: unknown) => /Server Action .* was not found|UnrecognizedActionError|Failed to find Server Action/i.test(String(m));
    const recover = () => {
      const last = Number(sessionStorage.getItem("rc-reloaded") ?? 0);
      if (Date.now() - last < 30_000) return; // never loop
      sessionStorage.setItem("rc-reloaded", String(Date.now()));
      window.location.reload();
    };
    const onError = (e: ErrorEvent) => { if (stale(e.message) || stale(e.error)) recover(); };
    const onRejection = (e: PromiseRejectionEvent) => { if (stale(e.reason?.message ?? e.reason) || e.reason?.name === "UnrecognizedActionError") recover(); };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);
  return null;
}
