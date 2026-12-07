import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth";
import { createAdminClient, hasServiceKey } from "@/lib/supabase/admin";
import { isSmallImage } from "@/lib/image";
import { mediaHint } from "@/lib/setup-hints";
import { MAX_MEDIA_BYTES, mediaConfigured, sniffMime, uploadToDrive } from "@/lib/media";

export const runtime = "nodejs";
const DAILY_UPLOADS = 30;

export async function POST(request: Request) {
  const { supabase, user, isVerified, isAdmin } = await getViewer();
  if (!user || !isVerified) return NextResponse.json({ error: "Members only." }, { status: 403 });
  if (!mediaConfigured() || !hasServiceKey())
    return NextResponse.json({ error: isAdmin
      ? `Uploads aren't set up: ${!mediaConfigured() ? "MEDIA_SCRIPT_URL / MEDIA_SCRIPT_SECRET (32+ characters) missing in Vercel" : "Supabase secret key missing in Vercel"}. See Admin → Setup check.`
      : "Photo uploads aren't set up yet." }, { status: 503 });

  const since = new Date(Date.now() - 864e5).toISOString();
  const { count } = await supabase.from("media_files").select("id", { count: "exact", head: true })
    .eq("owner_id", user.id).gte("created_at", since);
  if ((count ?? 0) >= DAILY_UPLOADS) return NextResponse.json({ error: "Daily upload limit reached." }, { status: 429 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file." }, { status: 400 });
  if (file.size === 0 || file.size > MAX_MEDIA_BYTES) return NextResponse.json({ error: "Files must be under 4 MB." }, { status: 413 });

  const bytes = Buffer.from(await file.arrayBuffer());
  const mime = sniffMime(bytes);
  if (!mime) return NextResponse.json({ error: "Only JPG, PNG, WebP, GIF or PDF files." }, { status: 415 });

  const thumb = typeof form!.get("thumb") === "string" && form!.get("thumb") ? String(form!.get("thumb")) : null;
  if (!isSmallImage(thumb)) return NextResponse.json({ error: "Bad thumbnail." }, { status: 400 });
  const dim = (k: string) => { const n = Number(form!.get(k)); return Number.isInteger(n) && n > 0 && n < 20000 ? n : null; };
  const name = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";

  try {
    const { id: drive_id } = await uploadToDrive(bytes, mime, name);
    const { data, error } = await createAdminClient().from("media_files").insert({
      owner_id: user.id, drive_id, mime, size_bytes: bytes.length, name, thumb,
      width: dim("width"), height: dim("height"),
    }).select("id").single();
    if (error) throw error;
    return NextResponse.json({ id: data.id, thumb, mime, name });
  } catch (e) {
    const raw = (e as { message?: string }).message ?? String(e);
    console.error("[media upload]", raw);
    // Admins see the real reason and how to fix it; members get a friendly message.
    return NextResponse.json({ error: isAdmin ? `Upload failed: ${raw}. Fix: ${mediaHint(raw)}` : "Upload failed. Please try again." }, { status: 502 });
  }
}
