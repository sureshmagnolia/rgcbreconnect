import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import type { JoinRequest, Profile } from "./types";

export async function getViewer() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, profile: null, isAdmin: false, isSuperAdmin: false, isVerified: false, isFaculty: false, pending: null };

  const [{ data: profile }, { data: admin }, { data: pending }] = await Promise.all([
    supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle<Profile>(),
    supabase.from("admins").select("user_id, role").eq("user_id", user.id).maybeSingle(),
    supabase.from("join_requests").select("*").eq("user_id", user.id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle<JoinRequest>(),
  ]);
  const isAdmin = !!admin;
  const isSuperAdmin = admin?.role === "super_admin";
  const isVerified = isAdmin || profile?.status === "verified";
  const isFaculty = profile?.status === "verified" && profile.program === "faculty";
  return { supabase, user, profile, isAdmin, isSuperAdmin, isVerified, isFaculty, pending };
}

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
