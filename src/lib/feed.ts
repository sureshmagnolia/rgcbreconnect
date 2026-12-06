import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FeedComment, FeedPost, MediaItem, PersonLite } from "./types";

const PERSON = "id, user_id, full_name, avatar, program, batch_year";

/** Loads posts with authors, the person they're about, media thumbnails, reactions and comments. */
export async function loadFeed(
  supabase: SupabaseClient,
  me: string,
  opts: { limit?: number; aboutProfile?: string; postId?: string; before?: string } = {},
): Promise<FeedPost[]> {
  let q = supabase.from("posts").select("*").order("created_at", { ascending: false }).limit(opts.limit ?? 20);
  if (opts.aboutProfile) q = q.eq("about_profile", opts.aboutProfile);
  if (opts.postId) q = q.eq("id", opts.postId);
  if (opts.before) q = q.lt("created_at", opts.before);
  const { data: posts } = await q;
  if (!posts?.length) return [];

  const ids = posts.map((p) => p.id);
  const mediaIds = [...new Set(posts.flatMap((p) => p.media as string[]))];
  const [{ data: reactions }, { data: comments }, { data: media }] = await Promise.all([
    supabase.from("reactions").select("post_id, user_id, emoji").in("post_id", ids),
    supabase.from("comments").select("id, post_id, author_id, body, created_at").in("post_id", ids).order("created_at"),
    mediaIds.length
      ? supabase.from("media_files").select("id, mime, name, thumb, width, height").in("id", mediaIds)
      : Promise.resolve({ data: [] as MediaItem[] }),
  ]);

  const userIds = [...new Set([...posts.map((p) => p.author_id), ...(comments ?? []).map((c) => c.author_id)])];
  const aboutIds = [...new Set(posts.map((p) => p.about_profile).filter(Boolean))] as string[];
  const [{ data: byUser }, { data: byId }] = await Promise.all([
    supabase.from("profiles").select(PERSON).in("user_id", userIds),
    aboutIds.length ? supabase.from("profiles").select(PERSON).in("id", aboutIds) : Promise.resolve({ data: [] as PersonLite[] }),
  ]);
  const userMap = new Map(((byUser ?? []) as PersonLite[]).map((p) => [p.user_id, p]));
  const idMap = new Map(((byId ?? []) as PersonLite[]).map((p) => [p.id, p]));
  const mediaMap = new Map(((media ?? []) as MediaItem[]).map((m) => [m.id, m]));

  return posts.map((p) => {
    const rs = (reactions ?? []).filter((r) => r.post_id === p.id);
    const summary = [...new Set(rs.map((r) => r.emoji))].map((emoji) => ({
      emoji,
      count: rs.filter((r) => r.emoji === emoji).length,
      mine: rs.some((r) => r.emoji === emoji && r.user_id === me),
    }));
    return {
      ...p,
      author: userMap.get(p.author_id) ?? null,
      about: p.about_profile ? idMap.get(p.about_profile) ?? null : null,
      media: (p.media as string[]).map((m) => mediaMap.get(m)).filter(Boolean) as MediaItem[],
      reactions: summary,
      comments: (comments ?? []).filter((c) => c.post_id === p.id)
        .map((c) => ({ ...c, author: userMap.get(c.author_id) ?? null })) as FeedComment[],
    } as FeedPost;
  });
}

export function timeAgo(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24); if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: d > 300 ? "numeric" : undefined });
}
