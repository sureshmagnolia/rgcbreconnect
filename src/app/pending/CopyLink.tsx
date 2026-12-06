"use client";
import { useState } from "react";

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const full = url;
  return (
    <div className="flex gap-2">
      <input readOnly value={full} className="input text-xs" onFocus={(e) => e.target.select()} />
      <button type="button" className="btn-ghost shrink-0"
        onClick={() => navigator.clipboard.writeText(full).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
        {copied ? "Copied" : "Copy"}
      </button>
      <a className="btn shrink-0" target="_blank" rel="noopener noreferrer"
        href={`https://wa.me/?text=${encodeURIComponent(`Hi! I've applied to RGCB ReConnect, the alumni network. Could you vouch for me? ${full}`)}`}>
        WhatsApp
      </a>
    </div>
  );
}
