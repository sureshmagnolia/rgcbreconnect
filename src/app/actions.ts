"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getViewer, requireAdmin, requireVerified } from "@/lib/auth";
import { createAdminClient, hasServiceKey } from "@/lib/supabase/admin";
import { HELP_WITH, OPPORTUNITY_TYPES, PROGRAMS } from "@/lib/constants";
import { emailConfigured, sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/email-template";
import { isSmallImage } from "@/lib/image";
import { deleteFromDrive } from "@/lib/media";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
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

/** Never show raw database errors to users; log them server-side instead. */
function friendly(error: { code?: string; message: string }, context: string): string {
  if (error.code === "P0429") return "Daily limit reached. Please try again tomorrow.";
  if (error.code === "23505") return "That already exists.";
  if (error.code === "23514") return "Some fields are too long or not in the right format. Please check and try again.";
  console.error(`[${context}]`, error.code, error.message);
  return "Something went wrong. Please try again.";
}

/** Department / facility picked from the list (unit_id) or typed (unit_text); the database links typed names it knows. */
function unitFields(f: FormData, prefix = "") {
  const id = str(f, `${prefix}unit_id`, 40);
  const unit_id = id && UUID.test(id) ? id : null;
  return { unit_id, unit_text: unit_id ? null : str(f, `${prefix}unit_text`, 120) };
}

// ─── Apply to join ───
// The email is always the Google-verified address of the signed-in user, never a typed one.
export async function submitJoinRequest(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, user, profile, isAdmin, pending } = await getViewer();
  if (!user) redirect("/login");
  if (profile?.status === "verified") redirect("/home");
  if (profile?.status === "suspended" && !isAdmin) return { error: "This account is suspended. Please contact the moderators." };

  const program = String(f.get("program"));
  if (!(program in PROGRAMS) || program === "staff") return { error: "Choose what you did at RGCB." };
  const full_name = str(f, "full_name", 120);
  if (!full_name) return { error: "Your name is required." };
  const batch_year = year(f, "batch_year");
  if (!batch_year) return { error: "Enter the year you joined RGCB." };
  const photo = str(f, "photo", 40_000);
  if (!isSmallImage(photo)) return { error: "That photo could not be processed. Please try another." };

  const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/;
  const phone = str(f, "phone", 20);
  const whatsapp = f.get("whatsapp_same") === "on" ? phone : str(f, "whatsapp", 20);
  if (phone && !PHONE.test(phone)) return { error: "Mobile number should look like +91 98765 43210." };
  if (whatsapp && !PHONE.test(whatsapp)) return { error: "WhatsApp number should look like +91 98765 43210." };

  // PI picked from the scientist list. The database fills the PI's name and links them as
  // supervisor if they're a verified faculty member; a typed name is kept as plain text.
  const sid = str(f, "scientist_id", 40);
  const scientist_id = sid && UUID.test(sid) ? sid : null;
  // Optional: "I later became a scientist / guide here" (verified by a moderator after approval).
  const gsid = program === "faculty" ? null : str(f, "guide_scientist_id", 40);
  const also_guide_scientist_id = gsid && UUID.test(gsid) && gsid !== scientist_id ? gsid : null;
  const gname = program === "faculty" || also_guide_scientist_id ? null : str(f, "guide_pi_name", 120);
  const also_guide_name = gname && gname.length >= 3 ? gname : null;

  // Admins can create their own alumni profile: replace any earlier pending application, then approve it.
  if (isAdmin && pending?.status === "pending") {
    await supabase.rpc("review_join_request", { req: pending.id, approve: false, note: "Replaced by a new application" });
  }

  const { data: created, error } = await supabase.from("join_requests").insert({
    user_id: user.id,
    full_name,
    program,
    batch_year,
    end_year: year(f, "end_year"),
    pi_name: str(f, "pi_name", 120),
    scientist_id,
    ...unitFields(f),
    ...(also_guide_scientist_id || also_guide_name ? { also_guide_scientist_id, also_guide_name } : {}),
    phone,
    whatsapp,
    division: str(f, "division", 120),
    vouchers: str(f, "vouchers", 500),
    evidence: str(f, "evidence", 1000),
    photo,
    email: user.email,
  }).select("id").single();
  if (error) {
    return { error: error.code === "23505" ? "You already have an application awaiting review." : friendly(error, "join") };
  }
  if (isAdmin) {
    const { error: e2 } = await supabase.rpc("review_join_request", { req: created.id, approve: true, note: "Admin's own profile" });
    if (e2) return { error: friendly(e2, "join") };
    revalidatePath("/", "layout");
    redirect("/profile?welcome=1");
  }
  redirect("/pending");
}

// ─── Own profile ───
export async function updateProfile(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, profile } = await requireVerified();
  if (!profile) return { error: "No profile found." };

  const avatar = str(f, "avatar", 40_000);
  if (!isSmallImage(avatar)) return { error: "That photo could not be processed. Please try another." };
  const orcid = str(f, "orcid", 19);
  if (orcid && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid))
    return { error: "ORCID iD should look like 0000-0002-1825-0097." };

  const title = str(f, "title", 30);
  if (title && !/^[A-Za-z .()/-]{1,30}$/.test(title)) return { error: "Title should be short, like Dr. or Prof." };
  const help_with = f.getAll("help_with").map(String).filter((k) => k in HELP_WITH);

  const { error } = await supabase.from("profiles").update({
    full_name: str(f, "full_name", 120) ?? profile.full_name,
    title,
    help_with,
    // Only sent when the form shows the department field.
    ...(f.has("unit_id") ? unitFields(f) : {}),
    batch_year: year(f, "batch_year"),
    end_year: year(f, "end_year"),
    pi_name: str(f, "pi_name", 120),
    scientist_id: UUID.test(String(f.get("scientist_id") ?? "")) ? String(f.get("scientist_id")) : null,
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
    avatar,
  }).eq("id", profile.id);
  if (error) return { error: friendly(error, "profile") };

  const phone = str(f, "phone", 20);
  const whatsapp = f.get("whatsapp_same") === "on" ? phone : str(f, "whatsapp", 20);
  const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/;
  if (phone && !PHONE.test(phone)) return { error: "Mobile number should look like +91 98765 43210." };
  if (whatsapp && !PHONE.test(whatsapp)) return { error: "WhatsApp number should look like +91 98765 43210." };

  const bd = Number(f.get("birth_day")), bm = Number(f.get("birth_month"));
  const maxDay = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][bm - 1] ?? 0;
  const hasBirthday = Number.isInteger(bd) && Number.isInteger(bm) && bm >= 1 && bm <= 12 && bd >= 1 && bd <= maxDay;
  if ((f.get("birth_day") || f.get("birth_month")) && !hasBirthday) return { error: "Please choose a valid birthday (day and month)." };
  const { error: cErr } = await supabase.from("profile_contacts").upsert({
    profile_id: profile.id,
    show_email: f.get("show_email") === "on",
    birth_day: hasBirthday ? bd : null,
    birth_month: hasBirthday ? bm : null,
    birthday_visible: f.get("birthday_visible") === "on",
    phone,
    whatsapp,
    show_phone: f.get("show_phone") === "on",
    coffee_opt_in: f.get("coffee_opt_in") === "on",
  }, { onConflict: "profile_id" });
  if (cErr) return { error: friendly(cErr, "profile_contacts") };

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
  if (error) return { error: friendly(error, "opportunity") };
  revalidatePath("/opportunities");
  redirect("/opportunities");
}

export async function closeOpportunity(f: FormData) {
  const { supabase } = await requireVerified();
  await supabase.from("opportunities").update({ is_open: false }).eq("id", String(f.get("id")));
  revalidatePath("/opportunities");
}

// ─── Endorsements & moderation ───
async function notifyIfApproved(requestId: string) {
  if (!hasServiceKey()) return;
  const { data: r } = await createAdminClient().from("join_requests")
    .select("email, full_name, status").eq("id", requestId).maybeSingle();
  if (r?.status !== "approved" || !r.email) return;
  const site = siteUrl();
  await sendEmail({
    to: r.email,
    subject: "You're in! Welcome to RGCB ReConnect",
    content: {
      theme: "brand", icon: "🎉", heading: "Welcome to RGCB ReConnect",
      preheader: "Your application has been approved. Your RGCB family is waiting.",
      greeting: `Hi ${r.full_name.split(" ")[0]},`,
      paragraphs: [
        "Your application has been approved: you're now a verified member of the RGCB alumni network.",
        "Sign in with Google to find your batchmates and labmates, see what everyone is doing now, share opportunities and catch up on community news.",
        "Take two minutes to complete your profile (photo, current role, city) so your old friends can find you.",
      ],
      details: [["Sign in", "With the same Google account you applied with"], ["Start here", "Your profile, then the People directory"]],
      cta: { label: "Complete your profile", url: `${site}/profile` },
      reason: "You're receiving this because you applied to join RGCB ReConnect.",
    },
  });
}

export async function endorse(f: FormData) {
  const { supabase, user } = await requireVerified();
  const id = String(f.get("id"));
  if (f.get("withdraw")) {
    await supabase.from("endorsements").delete().eq("request_id", id).eq("endorser_id", user.id);
  } else {
    const { error } = await supabase.from("endorsements").insert({ request_id: id });
    if (error && error.code !== "23505") throw new Error("Could not endorse: the application may already be approved.");
    await notifyIfApproved(id);
  }
  revalidatePath("/applications");
}

/** Faculty: "this is my student". Approves immediately (enforced in the database). */
export async function endorseAsSupervisor(f: FormData) {
  const { supabase, isFaculty } = await requireVerified();
  if (!isFaculty) throw new Error("Only verified faculty can approve their students.");
  const id = String(f.get("id"));
  const { error } = await supabase.rpc("endorse_as_supervisor", { req: id });
  if (error) { friendly(error, "supervisor"); throw new Error("Could not approve this applicant."); }
  await notifyIfApproved(id);
  revalidatePath("/applications");
}

// Approve and reject are separate actions on separate forms. Never infer the decision from which button
// was clicked: browsers/React do not reliably send a submit button's name=value, and a missing value
// must never turn an approval into a rejection.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function approveRequest(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id"));
  if (!UUID_RE.test(id)) throw new Error("Bad request");
  const { error } = await supabase.rpc("review_join_request", { req: id, approve: true, note: str(f, "note", 500) });
  if (error) { friendly(error, "approve"); throw new Error("Could not approve: it may already have been decided. Reload the page."); }
  await notifyIfApproved(id);
  revalidatePath("/applications");
}

export async function rejectRequest(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id"));
  if (!UUID_RE.test(id) || f.get("confirm") !== "reject") throw new Error("Bad request");
  const { error } = await supabase.rpc("review_join_request", { req: id, approve: false, note: str(f, "note", 500) });
  if (error) { friendly(error, "reject"); throw new Error("Could not reject: it may already have been decided. Reload the page."); }
  revalidatePath("/applications");
}

/** Undo a mistaken rejection: approve a rejected application (database checks they aren't already a member). */
export async function reapproveRequest(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id"));
  if (!UUID_RE.test(id)) throw new Error("Bad request");
  const { error } = await supabase.rpc("reapprove_join_request", { req: id });
  if (error) { friendly(error, "reapprove"); throw new Error("Could not approve this application. Has the migration 0011 been run?"); }
  await notifyIfApproved(id);
  revalidatePath("/applications");
}

// ─── Contact relay ───
// The sender never sees the recipient's email. The message is stored (RLS-checked),
// then emailed server-side with the sender's address as Reply-To.
export async function sendContact(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, user, profile } = await requireVerified();
  const to_profile = String(f.get("to_profile"));
  const subject = str(f, "subject", 150)?.replace(/[\r\n]+/g, " ") ?? null, message = str(f, "message", 3000);
  if (!subject || !message || message.length < 10) return { error: "Add a subject and a message of at least 10 characters." };
  if (to_profile === profile?.id) return { error: "You cannot message yourself." };

  // Light rate limit: 10 messages / 24h per sender.
  const since = new Date(Date.now() - 864e5).toISOString();
  const { count } = await supabase.from("contact_requests").select("id", { count: "exact", head: true })
    .eq("from_user", user.id).gte("created_at", since);
  if ((count ?? 0) >= 10) return { error: "Daily message limit reached. Please try again tomorrow." };

  const { data: row, error } = await supabase.from("contact_requests")
    .insert({ from_user: user.id, to_profile, subject, message }).select("id").single();
  if (error) return { error: friendly(error, "contact") };

  if (!emailConfigured() || !hasServiceKey())
    return { ok: "Message saved. (Email isn't set up yet; a moderator will forward it.)" };

  const admin = createAdminClient();
  const { data: contact } = await admin.from("profile_contacts").select("email").eq("profile_id", to_profile).maybeSingle();
  if (!contact?.email) return { ok: "Message saved. This member has no email on file yet." };

  const site = siteUrl();
  const sender = profile?.full_name ?? "A verified member";
  const sent = await sendEmail({
    to: contact.email, replyTo: user.email, subject,
    content: {
      theme: "neutral", icon: "✉️", heading: `A message from ${sender}`,
      preheader: `${sender} wrote to you through RGCB ReConnect`,
      paragraphs: [`${sender}, a verified RGCB ReConnect member, sent you this message:`],
      quote: { text: message, by: sender },
      cta: { label: "View their profile", url: `${site}/members/${profile?.id}` },
      note: "Reply to this email to answer them directly.\nYour email address was not shown to the sender.",
      signoff: "RGCB ReConnect",
      reason: "Members can message each other through ReConnect without seeing email addresses.",
    },
  });
  if (!sent) return { ok: "Message saved, but the email could not be sent. A moderator will follow up." };
  await admin.from("contact_requests").update({ delivered_at: new Date().toISOString() }).eq("id", row.id);
  return { ok: "Message sent. Their reply will come straight to your email." };
}

// ─── Delete my account (data-protection right to erasure) ───
export async function deleteMyAccount(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, user, profile } = await getViewer();
  if (!user) redirect("/login");
  if (String(f.get("confirm")).trim().toUpperCase() !== "DELETE") return { error: 'Type DELETE to confirm.' };
  if (!hasServiceKey()) return { error: "Account deletion isn't configured yet. Please contact a moderator." };

  const admin = createAdminClient();
  // Their files in Google Drive first (rows cascade with the login below).
  const { data: files } = await admin.from("media_files").select("drive_id").eq("owner_id", user.id);
  if (files?.length) await Promise.all(files.map((x) => deleteFromDrive(x.drive_id)));
  // Profile first (its contacts, received messages cascade), then the login itself
  // (applications, endorsements, posts and sent messages cascade from auth.users).
  if (profile) {
    const { error } = await admin.from("profiles").delete().eq("id", profile.id).eq("user_id", user.id);
    if (error) return { error: friendly(error, "delete_profile") };
  }
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) { console.error("[delete_user]", error.message); return { error: "Could not delete your login. Please contact a moderator." }; }
  await supabase.auth.signOut();
  redirect("/?deleted=1");
}

// ─── Also a guide / PI ───
// A former student who is now an RGCB scientist asks to be linked to their own entry in the scientist list.
// Guides can approve their own students, so a moderator always verifies the link.
export async function claimGuide(_: FormState, f: FormData): Promise<FormState> {
  const { supabase } = await requireVerified();
  const sid = str(f, "guide_scientist_id", 40);
  const name = str(f, "guide_pi_name", 120);
  const { error } = await supabase.rpc("claim_guide", {
    sid: sid && UUID.test(sid) ? sid : null, name: sid && UUID.test(sid) ? null : name, note: str(f, "guide_note", 500),
  });
  if (error) return { error: error.code === "P0001" ? error.message : friendly(error, "guide") };
  revalidatePath("/profile");
  return { ok: "Sent to the moderators. Once they confirm, you can approve your own students." };
}

export async function withdrawGuideClaim() {
  const { supabase } = await requireVerified();
  await supabase.rpc("withdraw_guide_claim");
  revalidatePath("/profile");
}

export async function reviewGuideClaim(f: FormData) {
  const { supabase } = await requireAdmin();
  const pid = String(f.get("pid")), decision = String(f.get("decision"));
  if (!UUID.test(pid) || (decision !== "approve" && decision !== "decline")) throw new Error("Bad request");
  const { error } = await supabase.rpc("review_guide_claim", { pid, approve: decision === "approve", note: str(f, "note", 300) });
  if (error) { friendly(error, "guide review"); throw new Error("Could not record the decision. Reload the page."); }
  revalidatePath("/admin");
}

// ─── "At RGCB" journey: extra roles over the years ───
export async function addStint(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, profile } = await requireVerified();
  if (!profile) return { error: "No profile found." };
  const role = String(f.get("role"));
  if (!(role in PROGRAMS) || role === "staff" || role === "faculty") return { error: "Choose a role." };
  const start_year = year(f, "start_year");
  if (!start_year) return { error: "Enter the year this role started." };
  const end_year = year(f, "end_year");
  if (end_year && end_year < start_year) return { error: "The end year is before the start year." };
  const sid = str(f, "scientist_id", 40);
  const { error } = await supabase.from("profile_stints").insert({
    profile_id: profile.id, role, start_year, end_year,
    scientist_id: sid && UUID.test(sid) ? sid : null, pi_name: str(f, "pi_name", 120),
    ...unitFields(f),
  });
  if (error) return { error: error.code === "P0001" ? error.message : friendly(error, "profile") };
  revalidatePath("/profile");
  revalidatePath(`/members/${profile.id}`);
  return { ok: "Role added." };
}

export async function deleteStint(f: FormData) {
  const { supabase, profile } = await requireVerified();
  const id = String(f.get("id"));
  if (!profile || !UUID.test(id)) return;
  await supabase.from("profile_stints").delete().eq("id", id).eq("profile_id", profile.id);
  revalidatePath("/profile");
  revalidatePath(`/members/${profile.id}`);
}

/** Members from the old mixed categories choose the role that fits, once. */
export async function confirmMyRole(_: FormState, f: FormData): Promise<FormState> {
  const { supabase, profile } = await requireVerified();
  if (!profile) return { error: "No profile found." };
  const role = String(f.get("role"));
  if (!(role in PROGRAMS) || role === "staff" || role === "faculty") return { error: "Choose the role that fits best." };
  const u = unitFields(f);
  const { error } = await supabase.rpc("confirm_my_role", { new_role: role, unit: u.unit_id, unit_txt: u.unit_text });
  if (error) return { error: error.code === "P0001" ? error.message : friendly(error, "profile") };
  revalidatePath("/", "layout");
  return { ok: "Thank you! Your profile now shows your role." };
}
