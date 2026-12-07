import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import type { JoinRequest, Profile } from "./types";

/** The signed-in user, from a verified session token. */
export type ViewerUser = { id: string; email: string | undefined; user_metadata: Record<string, unknown> };

/**
 * Who is looking at this page. Wrapped in cache() so the nav bar and the page share one lookup per request.
 * getClaims() verifies the session token signature locally when the project uses asymmetric signing keys
 * (no round trip to Supabase Auth), and falls back to asking Supabase Auth otherwise.
 */
export const getViewer = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  const user: ViewerUser | null = c?.sub
    ? { id: c.sub, email: c.email as string | undefined, user_metadata: (c.user_metadata ?? {}) as Record<string, unknown> }
    : null;
  if (!user) return { supabase, user: null, profile: null, isAdmin: false, isSuperAdmin: false, isVerified: false, isFaculty: false, pending: null };

  const [{ data: profile }, { data: admin }, { data: pending }, { data: guide }] = await Promise.all([
    supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle<Profile>(),
    supabase.from("admins").select("user_id, role").eq("user_id", user.id).maybeSingle(),
    supabase.from("join_requests").select("*").eq("user_id", user.id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle<JoinRequest>(),
    // A guide/PI: faculty, or any verified member linked to an entry in the scientist list
    // (e.g. a former PhD student who is now an RGCB scientist). Decided in the database.
    supabase.rpc("is_faculty"),
  ]);
  const isAdmin = !!admin;
  const isSuperAdmin = admin?.role === "super_admin";
  const isVerified = isAdmin || profile?.status === "verified";
  /** Can guide students (approve their own students). Not the same as program === "faculty". */
  const isFaculty = profile?.status === "verified" && (profile.program === "faculty" || guide === true);
  return { supabase, user, profile, isAdmin, isSuperAdmin, isVerified, isFaculty, pending };
});

/** Gate for member-only pages: signed in AND verified by a moderator. */
export async function requireVerified() {
  const v = await getViewer();
  if (!v.user) redirect("/login");
  if (!v.isVerified) redirect(v.pending?.status === "pending" ? "/pending" : "/join");
  return v as typeof v & { user: NonNullable<typeof v.user> };
}

export async function requireAdmin() {
  const v = await getViewer();
  if (!v.user) redirect("/login");
  if (!v.isAdmin) redirect("/home");
  return v as typeof v & { user: NonNullable<typeof v.user> };
}
