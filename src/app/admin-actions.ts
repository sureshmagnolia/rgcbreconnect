"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { PROGRAMS } from "@/lib/constants";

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

export async function adminSetStatus(f: FormData) {
  const { supabase } = await requireAdmin();
  const pid = String(f.get("pid")), status = String(f.get("status"));
  if (!UUID.test(pid) || !["verified", "suspended"].includes(status)) back("members", { message: "Bad request" });
  const { error } = await supabase.rpc("admin_set_member_status", {
    pid, new_status: status, reason: String(f.get("reason") ?? "").slice(0, 300) || null,
  });
  back("members", error, status === "suspended" ? "Member suspended." : "Member reinstated.");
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
