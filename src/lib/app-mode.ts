/**
 * Web and app are the same site. The Android app opens it at /home?app=android; installed web apps
 * (Add to Home Screen) run in "standalone" display mode. This tells them apart from a normal browser tab,
 * only to adjust small things such as hiding "get the app" prompts.
 */
export type AppMode = "android" | "installed" | "browser";

export function appMode(): AppMode {
  if (typeof window === "undefined") return "browser";
  const saved = sessionStorage.getItem("rc-app") as AppMode | null;  // per app session; never shared with Chrome tabs
  if (saved === "android" || saved === "installed") return saved;
  if (document.referrer.startsWith("android-app://com.rgcbreconnect.app")) return "android";
  if (matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone) return "installed";
  return "browser";
}
