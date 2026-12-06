"use client";
/* eslint-disable @next/next/no-img-element -- local data-URL preview */
import { useState } from "react";

/** Shrinks a quiz picture in the browser to at most 900px wide, as WebP under ~140 KB, sent as a data URL. */
async function shrink(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.8, 0.65, 0.5, 0.35]) {
    const url = c.toDataURL("image/webp", q);
    if (url.length < 190_000) return url.startsWith("data:image/webp") ? url : c.toDataURL("image/jpeg", q);
  }
  throw new Error("That image is too detailed to shrink. Try a smaller one.");
}

export function QuizImageInput() {
  const [v, setV] = useState(""); const [err, setErr] = useState("");
  return (
    <div className="space-y-2">
      <label className="label">Picture for “guess the image” (optional)</label>
      <input type="file" accept="image/*" className="text-sm" onChange={async (e) => {
        const f = e.target.files?.[0]; setErr("");
        if (f) try { setV(await shrink(f)); } catch (x) { setErr((x as Error).message); }
      }} />
      {v && <img src={v} alt="" className="max-h-48 rounded-md" />}
      {err && <p className="text-xs text-red-600">{err}</p>}
      <input type="hidden" name="image" value={v} />
    </div>
  );
}
