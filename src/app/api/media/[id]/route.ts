import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth";
import { fetchFromDrive } from "@/lib/media";

export const runtime = "nodejs";

/** Streams a member-only file from Drive after checking the viewer is a verified member. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const { supabase, isVerified } = await getViewer();
  if (!isVerified) return new NextResponse("Members only", { status: 403 });

  // RLS: only verified members can read media rows.
  const { data: m } = await supabase.from("media_files").select("drive_id, mime, name").eq("id", id).maybeSingle();
  if (!m) return new NextResponse("Not found", { status: 404 });

  try {
    const bytes = await fetchFromDrive(m.drive_id);
    const isPdf = m.mime === "application/pdf";
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": m.mime, // from our whitelist, never from the file itself
        "Content-Length": String(bytes.length),
        "Content-Disposition": `${isPdf ? "attachment" : "inline"}; filename="${(m.name ?? "file").replace(/"/g, "")}"`,
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (e) {
    console.error("[media get]", (e as Error).message);
    return new NextResponse("Unavailable", { status: 502 });
  }
}
