"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { PROGRAMS } from "@/lib/constants";
import { emailConfigured, sendEmail, type EmailContent } from "@/lib/email";
import { siteUrl } from "@/lib/email-template";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Our own RAISE messages (SQLSTATE P0001) are safe to show; anything else is logged. */
function back(tab: string, error?: { code?: string; message: string } | null, ok?: string): never {
  if (error) {
    const msg = error.code === "P0001" ? error.message : "Something went wrong.";
    if (error.code !== "P0001") console.error("[admin]", error.code, error.message);
    redirect(`/admin?tab=${tab}&error=${encodeURIComponent(msg)}`);
  }
  revalidatePath("/admin");
  redirect(`/admin?tab=${tab}${ok ? `&ok=${encodeURIComponent(ok)}` : ""}`);
}

/** Private email to the member only (best effort; nobody else is told). */
async function tellMember(supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"], pid: string, subject: string, content: EmailContent) {
  if (!emailConfigured()) return;
  const { data } = await supabase.from("profile_contacts").select("email").eq("profile_id", pid).maybeSingle();
  if (data?.email) await sendEmail({ to: data.email, subject, content }).catch(() => undefined);
}

const fmtDate = (d: Date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(d);

/** Suspend for a period, or remove permanently. Discreet: only the member is told, privately. */
export async function adminSuspend(f: FormData) {
  const { supabase } = await requireAdmin();
  const pid = String(f.get("pid")), period = String(f.get("period"));
  const reason = String(f.get("reason") ?? "").trim().slice(0, 500);
  const days = period === "permanent" ? null : Number(period);
  if (!UUID.test(pid) || (days !== null && ![7, 30, 90, 180, 365].includes(days))) back("members", { message: "Bad request" });
  if (reason.length < 3) back("members", { code: "P0001", message: "Give a reason. Only the member will see it." });
  const { error } = await supabase.rpc("admin_suspend_member", { pid, reason, days });
  if (!error) {
    const until = days ? fmtDate(new Date(Date.now() + days * 864e5)) : null;
    await tellMember(supabase, pid, days ? "Your access has been paused" : "Your membership has been removed", {
      theme: "alert", icon: days ? "⏸️" : "🔒",
      heading: days ? "Your access has been paused" : "Your membership has been removed",
      paragraphs: [
        days ? `Your access to RGCB ReConnect has been paused by the moderators until ${until}.`
          : "Your membership of RGCB ReConnect has been removed by the moderators.",
        "This is private: other members have not been told." + (days ? " Your access returns automatically when the period ends." : ""),
      ],
      details: [["Reason", reason], ["Until", until ?? "Permanent"]],
      note: "If you think this is a mistake, reply to this email or contact the moderators.",
      signoff: "The RGCB ReConnect moderators",
      reason: "This message was sent only to you.",
    });
  }
  back("members", error, days ? `Suspended for ${days} days. Only they have been told.` : "Removed. Only they have been told.");
}

export async function adminReinstate(f: FormData) {
  const { supabase } = await requireAdmin();
  const pid = String(f.get("pid"));
  if (!UUID.test(pid)) back("members", { message: "Bad request" });
  const { error } = await supabase.rpc("admin_set_member_status", { pid, new_status: "verified", reason: "Reinstated" });
  if (!error) {
    await tellMember(supabase, pid, "Welcome back to RGCB ReConnect", {
      theme: "brand", icon: "🤝", heading: "Welcome back!",
      paragraphs: ["Your access to RGCB ReConnect has been restored. Your profile and posts are visible to members again.", "Sign in any time to catch up on what you missed."],
      cta: { label: "Open ReConnect", url: `${siteUrl()}/home` },
      reason: "This message was sent only to you.",
    });
  }
  back("members", error, "Reinstated. They have full access again.");
}

export async function adminSetProgram(f: FormData) {
  const { supabase } = await requireAdmin();
  const pid = String(f.get("pid")), program = String(f.get("program"));
  if (!UUID.test(pid) || !(program in PROGRAMS)) back("members", { message: "Bad request" });
  const { error } = await supabase.rpc("admin_set_member_program", { pid, new_program: program });
  back("members", error, "Role updated.");
}

export async function superSetAdminRole(f: FormData) {
  const { supabase, isSuperAdmin } = await requireAdmin();
  if (!isSuperAdmin) back("admins", { code: "P0001", message: "Only super admins can change admin roles" });
  const target = String(f.get("user_id")), role = String(f.get("role"));
  if (!UUID.test(target) || !["admin", "super_admin", "remove"].includes(role)) back("admins", { message: "Bad request" });
  const { error } = await supabase.rpc("set_admin_role", { target, new_role: role === "remove" ? null : role });
  back("admins", error, role === "remove" ? "Admin rights removed." : "Admin role updated.");
}

// ─── Scientists (the PI / Lab list) ───
const field = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().replace(/\s+/g, " ").slice(0, max) || null;
const backSci = (q: string) => `scientists${q ? `&q=${encodeURIComponent(q.slice(0, 80))}` : ""}`;

export async function adminSaveScientist(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id") ?? "");
  const q = String(f.get("q") ?? "");
  const full_name = field(f, "full_name", 120);
  if (!full_name || full_name.length < 3) back(backSci(q), { code: "P0001", message: "Enter the scientist's full name." });
  const link = String(f.get("profile_id") ?? "");
  const row = {
    full_name,
    designation: field(f, "designation", 80),
    division: field(f, "division", 120),
    is_current: f.get("is_current") === "on",
    profile_id: UUID.test(link) ? link : null,
  };
  if (id && !UUID.test(id)) back("scientists", { message: "Bad request" });
  const { error } = id
    ? await supabase.from("scientists").update(row).eq("id", id)
    : await supabase.from("scientists").insert(row);
  if (error?.code === "23505") {
    back(backSci(q), { code: "P0001", message: "Someone with that name is already on the list." });
  }
  back(backSci(q), error, id ? "Scientist updated." : "Scientist added.");
}

export async function adminDeleteScientist(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id") ?? "");
  if (!UUID.test(id)) back("scientists", { message: "Bad request" });
  const { error } = await supabase.from("scientists").delete().eq("id", id);
  back(backSci(String(f.get("q") ?? "")), error, "Scientist removed from the list.");
}

export async function adminImportScientists(f: FormData) {
  const { supabase } = await requireAdmin();
  const lines = String(f.get("lines") ?? "").slice(0, 200_000);
  if (!lines.trim()) back("scientists", { code: "P0001", message: "Paste at least one line." });
  const { data, error } = await supabase.rpc("admin_import_scientists", { lines });
  back("scientists", error, `${data ?? 0} entries added or updated.`);
}

// ─── Setup check: send the admin a test email through whichever route is configured ───
export async function adminTestEmail() {
  const { user } = await requireAdmin();
  const { sendEmail, emailConfigured } = await import("@/lib/email");
  if (!emailConfigured()) back("setup", { code: "P0001", message: "No email route is set up yet (Apps Script or Resend)." });
  if (!user.email) back("setup", { code: "P0001", message: "Your account has no email address." });
  const ok = await sendEmail({
    to: user.email!, subject: "Test email",
    content: {
      theme: "brand", icon: "✅", heading: "Email is working",
      preheader: "A test from RGCB ReConnect's Setup check",
      paragraphs: [
        "This is a test from RGCB ReConnect's Setup check. If you can read this, email is working. 🎉",
        "Below is a sample of the building blocks every ReConnect email uses.",
      ],
      quote: { text: "Members' messages appear in a box like this one.", by: "A sample member" },
      details: [["Sent to", user.email!], ["Route", process.env.RESEND_API_KEY ? "Resend" : "Google Apps Script"], ["Logo", siteUrl() ? "Shown from " + siteUrl() : "Set NEXT_PUBLIC_SITE_URL to show the logo"]],
      cta: { label: "Back to Setup check", url: `${siteUrl()}/admin?tab=setup` },
      reason: "You asked for this test from the admin Setup check.",
    },
  });
  if (!ok) back("setup", { code: "P0001", message: "The test email could not be sent. Check the Apps Script status above and Vercel → Logs for \"[mail via script]\"." });
  back("setup", null, `Test email sent to ${user.email}. Check your inbox (and spam folder).`);
}

// ─── Units: departments, facilities and sections whose names change over time ───
const yr = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isInteger(n) && n >= 1980 && n <= 2100 ? n : null; };
const txt = (f: FormData, k: string, max = 120) => String(f.get(k) ?? "").trim().slice(0, max);
const KINDS = ["department", "facility", "section"];

export async function adminAddUnit(f: FormData) {
  const { supabase } = await requireAdmin();
  const name = txt(f, "name"), kind = String(f.get("kind"));
  if (name.length < 2 || !KINDS.includes(kind)) back("units", { code: "P0001", message: "Give a name and a type." });
  const { error } = await supabase.rpc("admin_add_unit", { k: kind, n: name, since: yr(f, "since") });
  back("units", error, `Added ${name}.`);
}

export async function adminRenameUnit(f: FormData) {
  const { supabase } = await requireAdmin();
  const u = String(f.get("uid")), name = txt(f, "name"), since = yr(f, "since");
  if (!UUID.test(u) || name.length < 2 || !since) back("units", { code: "P0001", message: "Give the new name and the year it started." });
  const { error } = await supabase.rpc("admin_rename_unit", { u, n: name, since });
  back("units", error, `Renamed. The old name stays in the history, so earlier members still see it.`);
}

export async function adminAddUnitName(f: FormData) {
  const { supabase } = await requireAdmin();
  const u = String(f.get("uid")), name = txt(f, "name");
  if (!UUID.test(u) || name.length < 2) back("units", { code: "P0001", message: "Give the earlier name." });
  const { error } = await supabase.rpc("admin_add_unit_name", { u, n: name, from_y: yr(f, "from"), to_y: yr(f, "to") });
  back("units", error, `Added “${name}” as an earlier name.`);
}

export async function adminRemoveUnitName(f: FormData) {
  const { supabase } = await requireAdmin();
  const nid = String(f.get("nid"));
  if (!UUID.test(nid)) back("units", { message: "Bad request" });
  const { error } = await supabase.rpc("admin_remove_unit_name", { nid });
  back("units", error, "Name removed from the history.");
}

export async function adminUpdateUnit(f: FormData) {
  const { supabase } = await requireAdmin();
  const u = String(f.get("uid")), kind = String(f.get("kind"));
  if (!UUID.test(u) || !KINDS.includes(kind)) back("units", { message: "Bad request" });
  const { error } = await supabase.rpc("admin_update_unit", { u, k: kind, descr: txt(f, "description", 1000), closed: yr(f, "closed") });
  back("units", error, "Saved.");
}

export async function adminMergeUnits(f: FormData) {
  const { supabase } = await requireAdmin();
  const src = String(f.get("uid")), dst = String(f.get("into"));
  if (!UUID.test(src) || !UUID.test(dst)) back("units", { code: "P0001", message: "Choose the unit to merge into." });
  const { error } = await supabase.rpc("admin_merge_units", { src, dst });
  back("units", error, "Merged. Everyone and every name moved across.");
}

/** A name a member typed: link it to an existing unit (as one of its names) or add it as a new unit. */
export async function adminResolveUnitText(f: FormData) {
  const { supabase } = await requireAdmin();
  const t = txt(f, "txt"), target = String(f.get("target") ?? ""), kind = String(f.get("kind") ?? "department");
  if (!t || (target !== "new" && !UUID.test(target)) || !KINDS.includes(kind)) back("units", { code: "P0001", message: "Choose where this name belongs." });
  const { data, error } = await supabase.rpc("admin_resolve_unit_text", {
    txt: t, target: target === "new" ? null : target, k: kind, from_y: yr(f, "from"), to_y: yr(f, "to"),
  });
  back("units", error, `“${t}” linked for ${data ?? 0} ${data === 1 ? "person" : "people"}.`);
}
