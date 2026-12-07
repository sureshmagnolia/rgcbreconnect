"use client";
import { useEffect, useState } from "react";
import { appMode } from "@/lib/app-mode";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const KEY = "rc-getapp-dismissed";
const PLAY = process.env.NEXT_PUBLIC_ANDROID_APP_URL;   // the Play Store link, once the app is published

/**
 * A small, dismissible "Get the app" card for people using ReConnect in a browser.
 * Never shown inside the app. Android: Play Store link (or one-tap install); iPhone: Add to Home Screen steps;
 * computers: install button where the browser offers it.
 */
export function GetTheApp() {
  const [kind, setKind] = useState<null | "play" | "install" | "ios">(null);
  const [evt, setEvt] = useState<InstallEvent | null>(null);

  useEffect(() => {
    if (appMode() !== "browser") return;
    const dismissed = Number(localStorage.getItem(KEY) ?? 0);
    if (Date.now() - dismissed < 60 * 864e5) return;          // asked in the last 60 days
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua)) { setKind("ios"); return; }
    if (/Android/.test(ua) && PLAY) { setKind("play"); return; }
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as InstallEvent); setKind("install"); };
    const onInstalled = () => setKind(null);
    addEventListener("beforeinstallprompt", onPrompt);
    addEventListener("appinstalled", onInstalled);
    return () => { removeEventListener("beforeinstallprompt", onPrompt); removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (!kind) return null;
  const dismiss = () => { localStorage.setItem(KEY, String(Date.now())); setKind(null); };

  return (
    <div className="card flex items-center gap-3 border-brand-100 bg-brand-50 text-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" width={44} height={44} className="shrink-0 rounded-xl shadow-sm" />
      <div className="flex-1">
        <b>ReConnect on your phone</b>
        <p className="text-stone-600">
          {kind === "ios"
            ? <>Tap <b>Share</b> then <b>Add to Home Screen</b>. Same account, same everything.</>
            : "Open it like an app, with one tap. Same account, same everything: you stay signed in."}
        </p>
      </div>
      {kind === "play" && <a href={PLAY} target="_blank" rel="noopener" className="btn shrink-0 py-1.5">Get the app</a>}
      {kind === "install" && evt && (
        <button type="button" className="btn shrink-0 py-1.5"
          onClick={async () => { await evt.prompt(); const r = await evt.userChoice; if (r.outcome === "accepted") setKind(null); }}>
          Install
        </button>
      )}
      <button type="button" onClick={dismiss} aria-label="Not now" className="shrink-0 px-1 text-lg text-stone-400 hover:text-stone-700">×</button>
    </div>
  );
}
