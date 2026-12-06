"use server";

import { revalidatePath } from "next/cache";
import { requireVerified, getViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { deleteFromDrive } from "@/lib/media";
import { POST_TAGS, REACTIONS } from "@/lib/constants";

export type PostState = { error?: string; ok?: boolean; nonce?: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function friendly(error: { code?: string; message: string }, ctx: string) {
  if (error.code === "P0429") return "Daily limit reached. Please try again tomorrow.";
  if (error.code === "42501") return "You can only attach your own uploads.";
  console.error(`[${ctx}]`, error.code, error.message);
  return "Something went wrong. Please try again.";
}

export async function createPost(_: PostState, f: FormData): Promise<PostState> {
  const { supabase, user } = await requireVerified();
  const body = String(f.get("body") ?? "").trim().slice(0, 3000);
  if (!body) return { error: "Write something first." };

  const about = String(f.get("about_profile") ?? "");
  const kindRaw = String(f.get("kind") ?? "general");
  const kind = (["update", "memory", "wish", "general"] as const).find((k) => k === kindRaw) ?? "general";
  const tagRaw = String(f.get("tag") ?? "");
  const tag = tagRaw in POST_TAGS ? tagRaw : null;
  const media = f.getAll("media").map(String).filter((m) => UUID.test(m)).slice(0, 6);

  const { error } = await supabase.from("posts").insert({
    author_id: user.id, body, kind: tag && kind === "general" ? "update" : kind, tag,
    about_profile: UUID.test(about) ? about : null, media,
  });
  if (error) return { error: friendly(error, "post") };
  revalidatePath("/home");
  if (UUID.test(about)) revalidatePath(`/members/${about}`);
  return { ok: true, nonce: Date.now() };
}

export async function deletePost(f: FormData) {
  const { supabase } = await requireVerified();
  const id = String(f.get("id"));
  if (!UUID.test(id)) return;
  const { data: post } = await supabase.from("posts").select("media").eq("id", id).maybeSingle();
  const { error, count } = await supabase.from("posts").delete({ count: "exact" }).eq("id", id);
  if (error || !count) return;
  // Clean up the post's files in Drive (author or moderator only got this far).
  const mediaIds = (post?.media as string[]) ?? [];
  if (mediaIds.length && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const admin = createAdminClient();
    const { data: rows } = await admin.from("media_files").select("id, drive_id").in("id", mediaIds);
    await Promise.all((rows ?? []).map((r) => deleteFromDrive(r.drive_id)));
    await admin.from("media_files").delete().in("id", mediaIds);
  }
  revalidatePath("/home");
}

export async function toggleReaction(postId: string, emoji: string) {
  const { supabase, user } = await requireVerified();
  if (!UUID.test(postId) || !(REACTIONS as readonly string[]).includes(emoji)) return;
  const { count } = await supabase.from("reactions").delete({ count: "exact" })
    .eq("post_id", postId).eq("user_id", user.id).eq("emoji", emoji);
  if (!count) await supabase.from("reactions").insert({ post_id: postId, user_id: user.id, emoji });
  revalidatePath("/home");
}

export async function addComment(_: PostState, f: FormData): Promise<PostState> {
  const { supabase, user } = await requireVerified();
  const postId = String(f.get("post_id"));
  const body = String(f.get("body") ?? "").trim().slice(0, 1000);
  if (!UUID.test(postId) || !body) return { error: "Write a comment first." };
  const { error } = await supabase.from("comments").insert({ post_id: postId, author_id: user.id, body });
  if (error) return { error: friendly(error, "comment") };
  revalidatePath("/home");
  revalidatePath(`/posts/${postId}`);
  return { ok: true, nonce: Date.now() };
}

export async function deleteComment(f: FormData) {
  const { supabase } = await requireVerified();
  const id = String(f.get("id"));
  if (UUID.test(id)) await supabase.from("comments").delete().eq("id", id);
  revalidatePath("/home");
}

export async function markNotificationsRead() {
  const { supabase, user } = await getViewer();
  if (!user) return;
  await supabase.from("notifications").update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id).is("read_at", null);
}
