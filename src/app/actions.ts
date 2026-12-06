"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getViewer, requireAdmin, requireVerified } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { OPPORTUNITY_TYPES, PROGRAMS } from "@/lib/constants";

const str = (f: FormData, k: string, max = 500) => {
  const v = String(f.get(k) ?? "").trim().slice(0, max);
  return v || null;
};
const year = (f: FormData, k: string) => {
  const n = Number(f.get(k));
  return Number.isInteger(n) && n >= 1990 && n <= 2100 ? n : null;
};
const list = (f: FormData, k: string) =>
  String(f.get(k) ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20);
const url = (f: FormData, k: string) => {
  const v = str(f, k, 300);
  if (!v) return null;
  try { const u = new URL(v); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; }
  catch { return null; }
};

export type FormState = { error?: string; ok?: string };

// ─── Join / claim ───
export async function submitJoinRequest(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, user, profile } = await getViewer();
  if (!user) redirect("/login");
  if (profile) redirect("/directory");

  const program = String(f.get("program"));
  if (!(program in PROGRAMS)) return { error: "Choose your program at RGCB." };
  const full_name = str(f, "full_name", 120);
  if (!full_name) return { error: "Your name is required." };

  const { error } = await supabase.from("join_requests").insert({
    user_id: user.id,
    profile_id: str(f, "profile_id", 40),
    full_name,
    program,
    batch_year: year(f, "batch_year"),
    end_year: year(f, "end_year"),
    pi_name: str(f, "pi_name", 120),
    division: str(f, "division", 120),
    evidence: str(f, "evidence", 1000),
    email: user.email,
  });
  if (error) {
    return { error: error.code === "23505" ? "You already have a request awaiting review." : error.message };
  }
  redirect("/pending");
}

// ─── Own profile ───
export async function updateProfile(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, profile } = await requireVerified();
  if (!profile) return { error: "No profile found." };

  const orcid = str(f, "orcid", 19);
  if (orcid && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid))
    return { error: "ORCID iD should look like 0000-0002-1825-0097." };

  const { error } = await supabase.from("profiles").update({
    full_name: str(f, "full_name", 120) ?? profile.full_name,
    batch_year: year(f, "batch_year"),
    end_year: year(f, "end_year"),
    pi_name: str(f, "pi_name", 120),
    division: str(f, "division", 120),
    thesis_title: str(f, "thesis_title", 300),
    current_position: str(f, "current_position", 150),
    current_org: str(f, "current_org", 150),
    city: str(f, "city", 80),
    country: str(f, "country", 80),
    bio: str(f, "bio", 2000),
    keywords: list(f, "keywords"),
    orcid,
    linkedin_url: url(f, "linkedin_url"),
    website_url: url(f, "website_url"),
    mentor_applications: f.get("mentor_applications") === "on",
    mentor_relocation: list(f, "mentor_relocation"),
    can_refer: f.get("can_refer") === "on",
  }).eq("id", profile.id);
  if (error) return { error: error.message };

  const { error: cErr } = await supabase.from("profile_contacts")
    .upsert({ profile_id: profile.id, show_email: f.get("show_email") === "on" }, { onConflict: "profile_id" });
  if (cErr) return { error: cErr.message };

  revalidatePath("/directory");
  revalidatePath(`/members/${profile.id}`);
  return { ok: "Profile saved." };
}

// ─── Opportunities ───
export async function createOpportunity(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, user } = await requireVerified();
  const type = String(f.get("type"));
  if (!(type in OPPORTUNITY_TYPES)) return { error: "Choose a type." };
  const title = str(f, "title", 200), organization = str(f, "organization", 150), description = str(f, "description", 5000);
  if (!title || !organization || !description) return { error: "Title, organization and description are required." };

  const deadline = str(f, "deadline", 10);
  const { error } = await supabase.from("opportunities").insert({
    author_id: user.id, type, title, organization, description,
    location: str(f, "location", 120), country: str(f, "country", 80),
    apply_url: url(f, "apply_url"),
    deadline: deadline && /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline : null,
    can_refer: f.get("can_refer") === "on",
  });
  if (error) return { error: error.message };
  revalidatePath("/opportunities");
  redirect("/opportunities");
}

export async function closeOpportunity(f: FormData) {
  const { supabase } = await requireVerified();
  await supabase.from("opportunities").update({ is_open: false }).eq("id", String(f.get("id")));
  revalidatePath("/opportunities");
}

// ─── Moderation ───
export async function reviewRequest(f: FormData) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("review_join_request", {
    req: String(f.get("id")),
    approve: f.get("decision") === "approve",
    note: str(f, "note", 500),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

// ─── Contact relay ───
// The sender never sees the recipient's email. The message is stored (RLS-checked),
// then emailed server-side with the sender's address as Reply-To.
export async function sendContact(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, user, profile } = await requireVerified();
  const to_profile = String(f.get("to_profile"));
  const subject = str(f, "subject", 150), message = str(f, "message", 3000);
  if (!subject || !message || message.length < 10) return { error: "Add a subject and a message of at least 10 characters." };
  if (to_profile === profile?.id) return { error: "You cannot message yourself." };

  // Light rate limit: 10 messages / 24h per sender.
  const since = new Date(Date.now() - 864e5).toISOString();
  const { count } = await supabase.from("contact_requests").select("id", { count: "exact", head: true })
    .eq("from_user", user.id).gte("created_at", since);
  if ((count ?? 0) >= 10) return { error: "Daily message limit reached. Please try again tomorrow." };

  const { data: row, error } = await supabase.from("contact_requests")
    .insert({ from_user: user.id, to_profile, subject, message }).select("id").single();
  if (error) return { error: error.message };

  const key = process.env.RESEND_API_KEY, from = process.env.RELAY_FROM_EMAIL;
  if (!key || !from || !process.env.SUPABASE_SERVICE_ROLE_KEY)
    return { ok: "Message saved. (Email relay not configured yet; a moderator will forward it.)" };

  const admin = createAdminClient();
  const { data: contact } = await admin.from("profile_contacts").select("email").eq("profile_id", to_profile).maybeSingle();
  if (!contact?.email) return { ok: "Message saved. This member has no email on file yet." };

  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to: contact.email, reply_to: user.email,
      subject: `[RGCB ReConnect] ${subject}`,
      text: `${profile?.full_name ?? "A verified member"} sent you a message through RGCB ReConnect.\n` +
        `Reply to this email to answer them directly.\n\n${message}\n\n—\n` +
        `Their profile: ${site}/members/${profile?.id}\n` +
        `Your email was not shown to the sender.`,
    }),
  });
  if (!res.ok) return { ok: "Message saved, but the email could not be sent. A moderator will follow up." };
  await admin.from("contact_requests").update({ delivered_at: new Date().toISOString() }).eq("id", row.id);
  return { ok: "Message sent. Their reply will come straight to your email." };
}
