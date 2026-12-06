import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVerified } from "@/lib/auth";
import { loadFeed } from "@/lib/feed";
import { PostCard } from "@/components/feed/PostCard";

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { supabase, user, isAdmin } = await requireVerified();
  const [post] = await loadFeed(supabase, user.id, { postId: id, limit: 1 });
  if (!post) notFound();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/home" className="text-sm text-stone-500 hover:text-brand-700">← Back to home</Link>
      <PostCard post={post} me={user.id} isAdmin={isAdmin} allComments />
    </div>
  );
}
