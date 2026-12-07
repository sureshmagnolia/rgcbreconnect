"use client";
import { useRef, useState } from "react";
import { compressAvatar } from "@/lib/image";
import { Avatar } from "./Avatar";

/** File picker that compresses in the browser and submits the tiny data URL via a hidden field. */
export function AvatarInput({ name, initial, personName, hint }:
  { name: string; initial?: string | null; personName: string; hint?: string }) {
  const [value, setValue] = useState(initial ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setErr(""); setBusy(true);
    try { setValue(await compressAvatar(f)); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); e.target.value = ""; }
  }

  return (
    <div className="flex items-center gap-4">
      <Avatar src={value || null} name={personName || "?"} size={72} />
      <div className="space-y-1 text-sm">
        <div className="flex gap-2">
          <button type="button" className="btn-ghost py-1.5" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? "Processing…" : value ? "Change photo" : "Upload photo"}
          </button>
          {value && <button type="button" className="text-stone-500 hover:text-red-600" onClick={() => setValue("")}>Remove</button>}
        </div>
        <p className="text-xs text-stone-500" data-edit-only>
          {hint ?? "Cropped to a square and shrunk on your device before upload."}
          {value && ` (${Math.round((value.length * 3) / 4 / 1024)} KB)`}
        </p>
        {err && <p className="text-xs text-red-600">{err}</p>}
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPick} />
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
