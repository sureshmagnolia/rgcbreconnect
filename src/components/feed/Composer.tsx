"use client";
/* eslint-disable @next/next/no-img-element -- inline data-URL thumbnails */
import { useActionState, useEffect, useRef, useState } from "react";
import { createPost } from "@/app/social-actions";
import { preparePhoto } from "@/lib/image";
import { POST_TAGS } from "@/lib/constants";
import type { PostKind } from "@/lib/types";

type Uploaded = { id: string; thumb: string | null; mime: string; name: string };

export function Composer({ about, kind = "general", placeholder, showTags = true, id }:
  { about?: { id: string; name: string }; kind?: PostKind; placeholder?: string; showTags?: boolean; id?: string }) {
  const [state, action, busy] = useActionState(createPost, {});
  const [files, setFiles] = useState<Uploaded[]>([]);
  const [uploading, setUploading] = useState(0);
  const [err, setErr] = useState("");
  const [tag, setTag] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.ok) { formRef.current?.reset(); setFiles([]); setTag(""); }
  }, [state.nonce, state.ok]);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = [...(e.target.files ?? [])].slice(0, 6 - files.length);
    e.target.value = "";
    setErr("");
    for (const file of picked) {
      setUploading((n) => n + 1);
      try {
        const fd = new FormData();
        if (file.type === "application/pdf") {
          if (file.size > 4 * 1024 * 1024) throw new Error("PDFs must be under 4 MB.");
          fd.append("file", file, file.name);
        } else {
          const p = await preparePhoto(file);
          fd.append("file", p.full, p.name);
          fd.append("thumb", p.thumb);
          fd.append("width", String(p.width));
          fd.append("height", String(p.height));
        }
        const res = await fetch("/api/media", { method: "POST", body: fd });
        const out = await res.json();
        if (!res.ok) throw new Error(out.error ?? "Upload failed");
        setFiles((f) => [...f, out]);
      } catch (x) {
        setErr((x as Error).message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  return (
    <form ref={formRef} action={action} id={id} className="card space-y-3 scroll-mt-20">
      {about && <input type="hidden" name="about_profile" value={about.id} />}
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="tag" value={tag} />
      {files.map((f) => <input key={f.id} type="hidden" name="media" value={f.id} />)}

      <textarea name="body" required maxLength={3000} rows={kind === "wish" ? 2 : 3} className="input resize-y"
        placeholder={placeholder ?? (about ? `Write something for ${about.name.split(" ")[0]}…` : "Share news, a memory or a throwback with your RGCB family…")} />

      {showTags && !about && (
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(POST_TAGS).map(([k, v]) => (
            <button key={k} type="button" onClick={() => setTag(tag === k ? "" : k)}
              className={`rounded-full px-2.5 py-1 text-xs ${tag === k ? "bg-brand-600 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`}>
              {v}
            </button>
          ))}
        </div>
      )}

      {(files.length > 0 || uploading > 0) && (
        <div className="flex flex-wrap gap-2">
          {files.map((f) => (
            <div key={f.id} className="relative">
              {f.thumb
                ? <img src={f.thumb} alt="" className="h-20 w-20 rounded-md object-cover" />
                : <span className="flex h-20 w-20 items-center justify-center rounded-md bg-stone-100 p-1 text-center text-xs">📄 {f.name}</span>}
              <button type="button" aria-label="Remove" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))}
                className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full bg-stone-800 text-xs text-white">×</button>
            </div>
          ))}
          {uploading > 0 && <span className="flex h-20 w-20 items-center justify-center rounded-md bg-stone-100 text-xs text-stone-500">Uploading…</span>}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="text-sm text-stone-600 hover:text-brand-700 disabled:opacity-40"
          disabled={files.length >= 6} onClick={() => pickRef.current?.click()}>
          📷 Photo / PDF
        </button>
        <input ref={pickRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={onPick} />
        <div className="flex items-center gap-3">
          {(err || state.error) && <span className="max-w-md text-xs text-red-600">{err || state.error}</span>}
          <button className="btn py-1.5" disabled={busy || uploading > 0}>
            {busy ? "Posting…" : kind === "wish" ? "Send wishes 🎂" : "Post"}
          </button>
        </div>
      </div>
    </form>
  );
}
