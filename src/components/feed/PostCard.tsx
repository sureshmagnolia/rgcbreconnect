/* eslint-disable @next/next/no-img-element -- inline data-URL thumbnails */
import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { POST_TAGS } from "@/lib/constants";
import { timeAgo } from "@/lib/feed";
import { deleteComment, deletePost } from "@/app/social-actions";
import type { FeedPost } from "@/lib/types";
import { Reactions } from "./Reactions";
import { CommentForm } from "./CommentForm";
import { ReportButton } from "./ReportButton";

export function PostCard({ post, me, isAdmin, allComments = false }:
  { post: FeedPost; me: string; isAdmin: boolean; allComments?: boolean }) {
  const name = post.author?.full_name ?? "A member";
  const comments = allComments ? post.comments : post.comments.slice(-3);
  const hidden = post.comments.length - comments.length;
  const canDelete = post.author_id === me || isAdmin;

  return (
    <article className={`card space-y-3 ${post.kind === "wish" ? "bg-gradient-to-br from-amber-50 to-white" : ""}`}>
      <header className="flex flex-wrap items-start gap-3">
        <Link href={post.author ? `/members/${post.author.id}` : "#"}><Avatar src={post.author?.avatar} name={name} size={40} /></Link>
        <div className="min-w-0 flex-1 text-sm">
          <p>
            <Link href={post.author ? `/members/${post.author.id}` : "#"} className="font-semibold hover:text-brand-700">{name}</Link>
            {post.about && (
              <> {post.kind === "wish" ? "🎂 wished" : "→"}{" "}
                <Link href={`/members/${post.about.id}`} className="font-semibold hover:text-brand-700">{post.about.full_name}</Link></>
            )}
          </p>
          <p className="text-xs text-stone-500">
            {post.author?.batch_year ? `Batch ${post.author.batch_year} · ` : ""}
            <Link href={`/posts/${post.id}`} className="hover:underline">{timeAgo(post.created_at)}</Link>
            {post.tag && <> · <span className="chip-brand">{POST_TAGS[post.tag] ?? post.tag}</span></>}
          </p>
        </div>
        {canDelete && (
          <form action={deletePost}>
            <input type="hidden" name="id" value={post.id} />
            <ConfirmButton className="text-xs text-stone-400 hover:text-red-600" tooltip="Delete post" tone="danger" icon="🗑️"
              title="Delete this post?" message="The post, its photos, reactions and comments will be removed for everyone. This can't be undone."
              confirmLabel="Delete post">Delete</ConfirmButton>
          </form>
        )}
        {post.author_id !== me && <ReportButton target="post" id={post.id} />}
      </header>

      <p className="whitespace-pre-line break-words text-stone-800">{post.body}</p>

      {post.media.length > 0 && (
        <div className={`grid gap-1.5 ${post.media.length === 1 ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3"}`}>
          {post.media.map((m) => m.thumb ? (
            <a key={m.id} href={`/api/media/${m.id}`} target="_blank" rel="noopener" className="block overflow-hidden rounded-lg bg-stone-100">
              <img src={m.thumb} alt="" loading="lazy"
                className={`w-full object-cover transition hover:opacity-90 ${post.media.length === 1 ? "max-h-96" : "aspect-square"}`} />
            </a>
          ) : (
            <a key={m.id} href={`/api/media/${m.id}`} className="flex items-center gap-2 rounded-lg bg-stone-100 p-3 text-sm hover:bg-stone-200">
              📄 <span className="truncate">{m.name ?? "Document"}</span>
            </a>
          ))}
        </div>
      )}

      <Reactions postId={post.id} initial={post.reactions} />

      {(comments.length > 0 || hidden > 0) && (
        <ul className="space-y-2 border-t border-stone-100 pt-3">
          {hidden > 0 && <li><Link href={`/posts/${post.id}`} className="text-xs text-stone-500 hover:underline">View all {post.comments.length} comments</Link></li>}
          {comments.map((c) => (
            <li key={c.id} className="flex gap-2 text-sm">
              <Avatar src={c.author?.avatar} name={c.author?.full_name ?? "?"} size={28} />
              <div className="min-w-0 flex-1 rounded-lg bg-stone-50 px-3 py-1.5">
                <span className="font-medium">{c.author?.full_name ?? "A member"}</span>{" "}
                <span className="whitespace-pre-line break-words">{c.body}</span>
                <span className="ml-2 text-xs text-stone-400">{timeAgo(c.created_at)}</span>
                {(c.author_id === me || post.author_id === me || isAdmin) && (
                  <form action={deleteComment} className="inline">
                    <input type="hidden" name="id" value={c.id} />
                    <ConfirmButton className="ml-2 text-xs text-stone-400 hover:text-red-600" tone="danger" icon="🗑️"
                      title="Delete this comment?" message="It will be removed for everyone. This can't be undone." confirmLabel="Delete comment">delete</ConfirmButton>
                  </form>
                )}
                {c.author_id !== me && <ReportButton target="comment" id={c.id} />}
              </div>
            </li>
          ))}
        </ul>
      )}
      <CommentForm postId={post.id} />
    </article>
  );
}
