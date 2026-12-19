import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { PROGRAMS } from "@/lib/constants";
import { timeAgo } from "@/lib/feed";
import { Avatar } from "@/components/Avatar";
import {
  adminDeleteScientist, adminImportScientists, adminSaveScientist, adminReinstate, adminSetProgram, adminSuspend, superSetAdminRole,
} from "@/app/admin-actions";
import { adminResolveReport } from "@/app/community-actions";
import { reviewGuideClaim } from "@/app/actions";
import { UnitsAdmin } from "./UnitsAdmin";
import { SetupCheck } from "./SetupCheck";
import { deleteComment, deletePost } from "@/app/social-actions";
import type { FacultyEntry } from "@/lib/types";
import type { Profile } from "@/lib/types";

export const metadata = { title: "Admin" };

type SP = { tab?: string; q?: string; status?: string; error?: string; ok?: string; show?: string };
type Row = Pick<Profile, "id" | "user_id" | "full_name" | "avatar" | "program" | "batch_year" | "pi_name" | "status">;
const ROW = "id, user_id, full_name, avatar, program, batch_year, pi_name, status";

const ACTION_LABEL: Record<string, string> = {
  application_approved: "✅ approved application", application_auto_approved: "🤝 auto-approved (endorsements/supervisor)",
  application_rejected: "❌ rejected application", member_suspended: "⛔ suspended", member_removed: "🚫 removed permanently", guide_approved: "🧑‍🔬 confirmed as guide", guide_declined: "declined guide request", member_reinstated: "♻️ reinstated", polls_cleared: "🧹 cleared all poll data", contacts_exported: "📇 downloaded the contact list:", unit_added: "🏛️ added unit", unit_renamed: "✏️ renamed unit", unit_name_added: "added an earlier unit name:", unit_name_removed: "removed a unit name:", units_merged: "🔀 merged units", unit_text_linked: "🔗 linked a typed unit name:",
  member_role_set: "🎓 changed role of", admin_role_set: "🛡️ changed admin role of", admin_removed: "🛡️ removed admin",
  posts_removed: "🗑️ removed a post by", comments_removed: "🗑️ removed a comment by",
  scientist_inserted: "🔬 added scientist", scientist_updated: "🔬 edited scientist", scientist_deleted: "🔬 removed scientist",
  scientists_imported: "🔬 bulk-imported scientists:",
};

export default async function AdminPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tab = ["members", "reports", "scientists", "units", "admins", "audit", "setup"].includes(sp.tab ?? "") ? sp.tab! : "members";
  const { supabase, user, isSuperAdmin } = await requireAdmin();
  const [{ data: adminRows }, { count: guideAsks }, { data: typedUnits }] = await Promise.all([
    supabase.from("admins").select("user_id, role, created_at"),
    supabase.from("guide_claims").select("profile_id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.rpc("unit_text_queue"),
  ]);
  const unitAsks = ((typedUnits ?? []) as unknown[]).length;
  const adminRole = new Map((adminRows ?? []).map((a) => [a.user_id, a.role as string]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Admin</h1>
          <p className="text-sm text-stone-600">
            You are a <b>{isSuperAdmin ? "super admin" : "admin"}</b>.{" "}
            {isSuperAdmin ? "You can moderate members and manage who is an admin." : "You can moderate members. Super admins manage the admin list."}
          </p>
        </div>
        <nav className="-mx-1 flex max-w-full gap-1 overflow-x-auto rounded-lg bg-stone-100 p-1 text-sm whitespace-nowrap">
          {[["members", "Members"], ["reports", "Reports"], ["scientists", guideAsks ? `Scientists (${guideAsks})` : "Scientists"], ["units", unitAsks ? `Departments (${unitAsks})` : "Departments"], ["admins", "Admins"], ["audit", "Audit log"], ["setup", "Setup check"]].map(([k, l]) => (
            <Link key={k} href={`/admin?tab=${k}`} className={`rounded-md px-3 py-1.5 ${tab === k ? "bg-white font-semibold shadow-sm" : "text-stone-600"}`}>{l}</Link>
          ))}
          <Link href="/community/polls" className="rounded-md px-3 py-1.5 text-stone-600">🗳️ Polls →</Link>
          <Link href="/community/quiz" className="rounded-md px-3 py-1.5 text-stone-600">🧠 Quiz →</Link>
          <Link href="/community/spotlight" className="rounded-md px-3 py-1.5 text-stone-600">🌟 Spotlight →</Link>
          <Link href="/applications" className="rounded-md px-3 py-1.5 text-stone-600">Applications →</Link>
        </nav>
      </div>
      {sp.error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.ok && <p className="rounded-md bg-brand-50 p-3 text-sm text-brand-900">{sp.ok}</p>}

      {tab === "members" && <Members sp={sp} adminRole={adminRole} isSuperAdmin={isSuperAdmin} />}
      {tab === "reports" && <Reports />}
      {tab === "scientists" && <><GuideClaims /><Scientists sp={sp} /></>}
      {tab === "units" && <UnitsAdmin />}
      {tab === "admins" && <Admins sp={sp} adminRows={adminRows ?? []} isSuperAdmin={isSuperAdmin} me={user.id} />}
      {tab === "audit" && <Audit />}
      {tab === "setup" && <SetupCheck supabase={supabase} />}
    </div>
  );

  async function Members({ sp, adminRole, isSuperAdmin }: { sp: SP; adminRole: Map<string, string>; isSuperAdmin: boolean }) {
    let q = supabase.from("profiles").select(ROW).neq("status", "unclaimed").order("full_name").limit(50);
    if (sp.q) q = q.ilike("full_name", `%${sp.q.slice(0, 80)}%`);
    if (sp.status === "suspended") q = q.eq("status", "suspended");
    const { data } = await q;
    const rows = (data ?? []) as Row[];
    const susIds = rows.filter((r) => r.status === "suspended" && r.user_id).map((r) => r.user_id!);
    const { data: sus } = susIds.length
      ? await supabase.from("member_suspensions").select("user_id, reason, until, created_at").in("user_id", susIds)
      : { data: [] };
    const suspension = new Map(((sus ?? []) as { user_id: string; reason: string; until: string | null; created_at: string }[]).map((x) => [x.user_id, x]));
    const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    return (
      <section className="space-y-4">
        {isSuperAdmin && (
          <details className="card text-sm">
            <summary className="cursor-pointer font-semibold">📇 Download the member contact list</summary>
            <p className="mt-2 text-stone-600">
              Names, Google emails, mobile and WhatsApp numbers (where given), batch, lab and current position of every
              active member. Suspended members are left out. Each download is recorded in the Audit log. Use it only for
              alumni-network communication, and keep the file private: some members chose not to show their email to others.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {([["csv", "📊 Spreadsheet (CSV)", "Opens in Excel or Google Sheets."],
                 ["google", "👥 Google Contacts file", "In Google Contacts choose Import and pick this file. Everyone lands under the label “RGCB ReConnect”, ready for a Gmail group or a WhatsApp broadcast."]] as const)
                .map(([fmt, label, how]) => (
                  <form key={fmt} action="/api/admin/contacts" method="get">
                    <input type="hidden" name="format" value={fmt} />
                    <ConfirmButton className="btn-ghost" icon="📇" tone="warning" title="Download the member contact list?"
                      message={<>This file holds members&apos; private emails and phone numbers. The download is recorded in the Audit log. {how}</>}
                      confirmLabel="Download">{label}</ConfirmButton>
                  </form>
                ))}
            </div>
          </details>
        )}
        <form className="flex flex-wrap gap-2">
          <input type="hidden" name="tab" value="members" />
          <input name="q" defaultValue={sp.q} className="input max-w-xs" placeholder="Search by name…" />
          <select name="status" defaultValue={sp.status ?? ""} className="input max-w-44">
            <option value="">All members</option><option value="suspended">Suspended only</option>
          </select>
          <button className="btn">Search</button>
        </form>
        <ul className="card divide-y divide-stone-100 p-0">
          {rows.length === 0 && <li className="p-4 text-sm text-stone-500">No members found.</li>}
          {rows.map((m) => {
            const role = m.user_id ? adminRole.get(m.user_id) : undefined;
            const locked = !!role; // admins can't be suspended; remove admin rights first
            const roleLocked = !!role && !isSuperAdmin;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <Avatar src={m.avatar} name={m.full_name} size={36} />
                <div className="min-w-40 flex-1">
                  <Link href={`/members/${m.id}`} className="font-medium hover:text-brand-700">{m.full_name}</Link>
                  {role && <span className="chip-brand ml-2">{role === "super_admin" ? "Super admin" : "Admin"}</span>}
                  {m.status === "suspended" && <span className="chip ml-2 bg-red-100 text-red-700">Suspended</span>}
                  <p className="text-xs text-stone-500">{m.batch_year ? `Batch ${m.batch_year}` : ""}{m.pi_name ? ` · ${m.pi_name} lab` : ""}</p>
                </div>
                <form action={adminSetProgram} className="flex flex-wrap items-center gap-1" title="Their position at RGCB (shown on their profile). Not admin rights.">
                  <input type="hidden" name="pid" value={m.id} />
                  <label className="text-xs text-stone-500" htmlFor={`prog-${m.id}`}>At RGCB:</label>
                  <select id={`prog-${m.id}`} name="program" defaultValue={m.program} className="input w-auto max-w-48 py-1 text-xs" disabled={roleLocked}>
                    {Object.entries(PROGRAMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <ConfirmButton className="btn-ghost py-1 text-xs" disabled={roleLocked} icon="🎓"
                    title={`Change ${m.full_name}'s position at RGCB?`} message="This changes what their profile shows (PhD, Technical staff, Scientist…). It does not change admin rights."
                    confirmLabel="Change position">Save</ConfirmButton>
                </form>
                {locked ? (
                  <span className="text-xs text-stone-400" title="Remove admin rights first">Admin, so can&apos;t suspend</span>
                ) : m.status === "suspended" ? (
                  <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 sm:w-auto">
                    {(() => {
                      const x = m.user_id ? suspension.get(m.user_id) : undefined;
                      return x ? (
                        <span>
                          {x.until ? <>Suspended until <b>{day(x.until)}</b></> : <b>Removed permanently</b>}
                          {" · "}{x.reason}
                        </span>
                      ) : <span>Suspended</span>;
                    })()}
                    <form action={adminReinstate}>
                      <input type="hidden" name="pid" value={m.id} />
                      <ConfirmButton className="btn-ghost bg-white py-1 text-xs text-brand-700" icon="♻️"
                        title={`Reinstate ${m.full_name}?`} message="They get full access again straight away, and everything they posted reappears. They'll get a private welcome-back email."
                        confirmLabel="Reinstate">Reinstate</ConfirmButton>
                    </form>
                  </div>
                ) : (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-red-700">Suspend…</summary>
                    <form action={adminSuspend} className="mt-2 flex flex-wrap gap-1">
                      <input type="hidden" name="pid" value={m.id} />
                      <select name="period" defaultValue="30" className="input w-auto py-1 text-xs" aria-label="How long">
                        <option value="7">7 days</option><option value="30">30 days</option><option value="90">3 months</option>
                        <option value="180">6 months</option><option value="365">1 year</option>
                        <option value="permanent">Permanent removal</option>
                      </select>
                      <input name="reason" required minLength={3} maxLength={500} className="input w-48 py-1 text-xs" placeholder="Reason (only they will see it)" />
                      <ConfirmButton className="btn-ghost py-1 text-xs text-red-700" tone="danger" icon="⛔"
                        title={`Suspend ${m.full_name}?`}
                        message="They lose access straight away. Their profile and posts are hidden from members (not deleted), and only they are told, privately, with your reason. You can reinstate them at any time."
                        confirmLabel="Suspend">Suspend</ConfirmButton>
                    </form>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-stone-500">
          &ldquo;At RGCB&rdquo; corrects a member&apos;s position (PhD, Technical staff, Scientist…) if they chose the wrong one when joining.
          Admin and super admin rights are managed separately on the <Link href="/admin?tab=admins" className="underline">Admins tab</Link>.
          Suspend blocks a member from everything members-only (they canSuspended members lose access immediately. Their posts stay up until you remove them.apos;t re-apply to get around it); Reinstate restores access. The reason is private: it goes in the Audit log, not to the member. Their posts stay up until you remove them.
        </p>
      </section>
    );
  }

  async function Admins({ sp, adminRows, isSuperAdmin, me }:
    { sp: SP; adminRows: { user_id: string; role: string; created_at: string }[]; isSuperAdmin: boolean; me: string }) {
    const ids = adminRows.map((a) => a.user_id);
    const { data: people } = ids.length ? await supabase.from("profiles").select(ROW).in("user_id", ids) : { data: [] };
    const byUser = new Map(((people ?? []) as Row[]).map((p) => [p.user_id, p]));
    const supers = adminRows.filter((a) => a.role === "super_admin").length;

    const { data: found } = isSuperAdmin && sp.q
      ? await supabase.from("profiles").select(ROW).eq("status", "verified").ilike("full_name", `%${sp.q.slice(0, 80)}%`).limit(10)
      : { data: [] };
    const candidates = ((found ?? []) as Row[]).filter((p) => p.user_id && !ids.includes(p.user_id));

    const RoleButtons = ({ uid, role, name }: { uid: string; role?: string; name: string }) => (
      <div className="flex flex-wrap gap-1">
        {([["admin", "Make admin"], ["super_admin", "Make super admin"], ["remove", "Remove"]] as const)
          .filter(([v]) => (v === "remove" ? !!role : v !== role))
          .map(([v, label]) => (
            <form key={v} action={superSetAdminRole}>
              <input type="hidden" name="user_id" value={uid} />
              <input type="hidden" name="role" value={v} />
              <ConfirmButton className={`btn-ghost py-1 text-xs${v === "remove" ? " text-red-700" : ""}`}
                disabled={v === "remove" && role === "super_admin" && supers <= 1}
                tone={v === "remove" ? "danger" : "warning"} icon={v === "remove" ? "🚫" : "🛡️"}
                title={v === "remove" ? `Remove ${name}'s admin rights?` : v === "super_admin" ? `Make ${name} a super admin?` : `Make ${name} an admin?`}
                message={v === "remove"
                  ? "They stay a member but can no longer moderate."
                  : v === "super_admin"
                    ? "Super admins can do everything admins can, and also add or remove other admins."
                    : "Admins can approve and reject applications, handle reports, suspend members, and run polls and quizzes."}
                confirmLabel={label}>{label}</ConfirmButton>
            </form>
          ))}
      </div>
    );

    return (
      <section className="space-y-4">
        <ul className="card divide-y divide-stone-100 p-0">
          {adminRows.sort((a, b) => (a.role === b.role ? 0 : a.role === "super_admin" ? -1 : 1)).map((a) => {
            const p = byUser.get(a.user_id);
            return (
              <li key={a.user_id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <Avatar src={p?.avatar} name={p?.full_name ?? "Admin"} size={36} />
                <div className="flex-1">
                  <span className="font-medium">{p?.full_name ?? "Admin (no alumni profile)"}</span>
                  {a.user_id === me && <span className="ml-1 text-xs text-stone-500">(you)</span>}
                  <span className={`ml-2 ${a.role === "super_admin" ? "chip bg-amber-100 text-amber-800" : "chip-brand"}`}>
                    {a.role === "super_admin" ? "★ Super admin" : "Admin"}
                  </span>
                  <p className="text-xs text-stone-500">Since {new Date(a.created_at).toLocaleDateString("en-IN")}</p>
                </div>
                {isSuperAdmin && <RoleButtons uid={a.user_id} role={a.role} name={p?.full_name ?? "this admin"} />}
              </li>
            );
          })}
        </ul>
        {isSuperAdmin ? (
          <div className="card space-y-3">
            <h2 className="font-semibold">Add an admin</h2>
            <form className="flex gap-2">
              <input type="hidden" name="tab" value="admins" />
              <input name="q" defaultValue={sp.q} className="input max-w-xs" placeholder="Search verified members…" />
              <button className="btn-ghost">Search</button>
            </form>
            {sp.q && candidates.length === 0 && <p className="text-sm text-stone-500">No matching verified members (who aren&apos;t already admins).</p>}
            <ul className="space-y-2">
              {candidates.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 text-sm">
                  <Avatar src={p.avatar} name={p.full_name} size={30} />
                  <span className="flex-1">{p.full_name} <span className="text-xs text-stone-500">{p.batch_year ? `· Batch ${p.batch_year}` : ""}</span></span>
                  <RoleButtons uid={p.user_id!} name={p.full_name} />
                </li>
              ))}
            </ul>
            <p className="text-xs text-stone-500">There must always be at least one super admin. Keep the admin team small, and make sure every admin uses 2-factor login on their Google account.</p>
          </div>
        ) : <p className="text-sm text-stone-500">Only super admins can add or remove admins.</p>}
      </section>
    );
  }

  async function Reports() {
    const { data } = await supabase.from("reports").select("id, reason, status, created_at, reporter_id, post_id, comment_id")
      .order("status").order("created_at", { ascending: false }).limit(50);
    const rows = data ?? [];
    const postIds = rows.map((r) => r.post_id).filter(Boolean) as string[];
    const commentIds = rows.map((r) => r.comment_id).filter(Boolean) as string[];
    const [{ data: posts }, { data: comments }] = await Promise.all([
      postIds.length ? supabase.from("posts").select("id, body, author_id").in("id", postIds) : Promise.resolve({ data: [] }),
      commentIds.length ? supabase.from("comments").select("id, body, author_id, post_id").in("id", commentIds) : Promise.resolve({ data: [] }),
    ]);
    const postMap = new Map((posts ?? []).map((p) => [p.id, p]));
    const commentMap = new Map((comments ?? []).map((c) => [c.id, c]));
    const uids = [...new Set([...rows.map((r) => r.reporter_id), ...(posts ?? []).map((p) => p.author_id), ...(comments ?? []).map((c) => c.author_id)])];
    const { data: ps } = uids.length ? await supabase.from("profiles").select("user_id, full_name").in("user_id", uids) : { data: [] };
    const nm = new Map((ps ?? []).map((p) => [p.user_id, p.full_name]));
    return (
      <section className="space-y-3">
        <p className="text-sm text-stone-600">Posts and comments that members flagged. Remove the content if it breaks the rules, then mark the report resolved.</p>
        {rows.length === 0 && <p className="card text-sm text-stone-500">No reports. 🎉</p>}
        {rows.map((r) => {
          const item = r.post_id ? postMap.get(r.post_id) : commentMap.get(r.comment_id!);
          const link = r.post_id ? `/posts/${r.post_id}` : item && "post_id" in item ? `/posts/${item.post_id}` : null;
          return (
            <article key={r.id} className={`card space-y-2 text-sm ${r.status === "open" ? "border-amber-300" : "opacity-60"}`}>
              <p><span className={`chip ${r.status === "open" ? "bg-amber-100 text-amber-800" : ""}`}>{r.status === "open" ? "Open" : "Resolved"}</span>{" "}
                <b>{nm.get(r.reporter_id) ?? "A member"}</b> reported a {r.post_id ? "post" : "comment"} · {timeAgo(r.created_at)}</p>
              <p className="text-stone-700">“{r.reason}”</p>
              {item ? (
                <blockquote className="rounded-md bg-stone-50 p-3">
                  <span className="text-xs text-stone-500">{nm.get(item.author_id) ?? "A member"} wrote:</span>
                  <span className="block whitespace-pre-line">{item.body.slice(0, 600)}</span>
                </blockquote>
              ) : <p className="text-xs text-stone-500">The content has already been deleted.</p>}
              <div className="flex flex-wrap gap-2">
                {link && <Link href={link} className="btn-ghost py-1 text-xs">Open</Link>}
                {item && (
                  <form action={r.post_id ? deletePost : deleteComment}>
                    <input type="hidden" name="id" value={item.id} />
                    <ConfirmButton className="btn-ghost py-1 text-xs text-red-700" tone="danger" icon="🗑️"
                      title={`Delete this reported ${r.post_id ? "post" : "comment"}?`} message="It will be removed for everyone. This can't be undone."
                      confirmLabel={`Delete ${r.post_id ? "post" : "comment"}`}>Delete {r.post_id ? "post" : "comment"}</ConfirmButton>
                  </form>
                )}
                {r.status === "open" && (
                  <form action={adminResolveReport}><input type="hidden" name="id" value={r.id} /><button className="btn-ghost py-1 text-xs">Mark resolved</button></form>
                )}
              </div>
            </article>
          );
        })}
      </section>
    );
  }

  /** Members who studied here and became RGCB scientists, asking to head their own lab. */
  async function GuideClaims() {
    const { data, error } = await supabase.from("guide_claims")
      .select("profile_id, scientist_id, new_name, note, created_at, profiles(id, full_name, program, batch_year, pi_name), scientists(full_name)")
      .eq("status", "pending").order("created_at");
    if (error || !data?.length) return null;
    type C = { profile_id: string; new_name: string | null; note: string | null; created_at: string;
      profiles: { id: string; full_name: string; program: string; batch_year: number | null; pi_name: string | null } | null;
      scientists: { full_name: string } | null };
    return (
      <section className="card mb-5 space-y-3 border-amber-300">
        <h2 className="font-semibold">🧑‍🔬 Asking to be confirmed as a guide ({data.length})</h2>
        <p className="text-xs text-stone-500">
          Former students who became RGCB scientists. Confirming links them to their own lab so they can approve their
          own students. They stay in their own PI&apos;s lab family. Check that they really are (or were) an RGCB scientist.
        </p>
        <ul className="divide-y divide-stone-100">
          {(data as unknown as C[]).map((c) => (
            <li key={c.profile_id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <span>
                {c.profiles ? <Link href={`/members/${c.profiles.id}`} className="font-medium hover:text-brand-700">{c.profiles.full_name}</Link> : "A member"}
                <span className="text-stone-500">
                  {" "}· {c.profiles ? PROGRAMS[c.profiles.program as keyof typeof PROGRAMS] : ""}
                  {c.profiles?.batch_year ? ` ${c.profiles.batch_year}` : ""}{c.profiles?.pi_name ? ` with ${c.profiles.pi_name}` : ""}
                </span>
                <span className="block">wants to head: <b>{c.scientists?.full_name ?? c.new_name}</b>{c.new_name && <span className="chip ml-1">new to the list</span>}</span>
                {c.note && <span className="block text-xs text-stone-500">“{c.note}”</span>}
              </span>
              <span className="flex gap-2">
                <form action={reviewGuideClaim}>
                  <input type="hidden" name="pid" value={c.profile_id} /><input type="hidden" name="decision" value="approve" />
                  <ConfirmButton className="btn py-1 text-xs" icon="🧑‍🔬"
                    title={`Confirm ${c.profiles?.full_name ?? "this member"} as guide of ${c.scientists?.full_name ?? c.new_name}?`}
                    message="They will be able to approve applicants who name them as supervisor. They stay in their own PI's lab family."
                    confirmLabel="Confirm guide">Confirm</ConfirmButton>
                </form>
                <form action={reviewGuideClaim}>
                  <input type="hidden" name="pid" value={c.profile_id} /><input type="hidden" name="decision" value="decline" />
                  <ConfirmButton className="btn-ghost py-1 text-xs text-red-700" tone="warning"
                    title="Decline this guide request?" message="They'll see it was not confirmed and can ask again." confirmLabel="Decline">Decline</ConfirmButton>
                </form>
              </span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  async function Scientists({ sp }: { sp: SP }) {
    let q = supabase.from("scientists").select("id, full_name, designation, division, is_current, profile_id")
      .order("is_current", { ascending: false }).order("full_name").limit(500);
    if (sp.q) q = q.or(`full_name.ilike.%${sp.q.replace(/[%_,()\\*"]/g, "").slice(0, 80)}%,division.ilike.%${sp.q.replace(/[%_,()\\*"]/g, "").slice(0, 80)}%`);
    if (sp.show === "current") q = q.eq("is_current", true);
    if (sp.show === "former") q = q.eq("is_current", false);
    if (sp.show === "unlinked") q = q.is("profile_id", null);
    const [{ data }, { data: fac }] = await Promise.all([q, supabase.rpc("faculty_directory")]);
    const rows = data ?? [];
    const faculty = (fac ?? []) as FacultyEntry[];
    const facName = new Map(faculty.map((x) => [x.id, x.full_name]));
    const Hidden = () => <input type="hidden" name="q" value={sp.q ?? ""} />;
    const Fields = ({ s }: { s?: (typeof rows)[number] }) => (
      <>
        <input name="full_name" required minLength={3} maxLength={120} defaultValue={s?.full_name} className="input py-1 text-sm" placeholder="Dr. Full Name" />
        <input name="designation" maxLength={80} defaultValue={s?.designation ?? ""} className="input py-1 text-xs" placeholder="Designation" />
        <input name="division" maxLength={120} defaultValue={s?.division ?? ""} className="input py-1 text-xs" placeholder="Division" />
        <select name="profile_id" defaultValue={s?.profile_id ?? ""} className="input py-1 text-xs" title="Their ReConnect account">
          <option value="">Not on ReConnect</option>
          {faculty.map((x) => <option key={x.id} value={x.id}>✓ {x.full_name}</option>)}
        </select>
        <label className="flex items-center gap-1 text-xs whitespace-nowrap">
          <input type="checkbox" name="is_current" defaultChecked={s ? s.is_current : true} /> Current
        </label>
      </>
    );
    return (
      <section className="space-y-4">
        <p className="text-sm text-stone-600">
          This list powers the searchable <b>PI / Lab</b> picker on the application and profile forms.
          Link a scientist to their ReConnect account so students who pick them can be approved by them directly.
        </p>
        <form className="flex flex-wrap gap-2">
          <input type="hidden" name="tab" value="scientists" />
          <input name="q" defaultValue={sp.q} className="input max-w-xs" placeholder="Search name or division…" />
          <select name="show" defaultValue={sp.show ?? ""} className="input max-w-44">
            <option value="">Everyone</option><option value="current">Current only</option>
            <option value="former">Former only</option><option value="unlinked">Not on ReConnect</option>
          </select>
          <button className="btn">Search</button>
        </form>
        <ul className="card divide-y divide-stone-100 p-0">
          <li className="px-4 py-3">
            <form action={adminSaveScientist} className="grid items-center gap-2 sm:grid-cols-[2fr_1.3fr_1.5fr_1.3fr_auto_auto]">
              <Hidden /><Fields /><button className="btn py-1 text-xs">Add</button>
            </form>
          </li>
          {rows.length === 0 && <li className="p-4 text-sm text-stone-500">No scientists found.</li>}
          {rows.map((s) => (
            <li key={s.id} className="px-4 py-2">
              <form action={adminSaveScientist} className="grid items-center gap-2 sm:grid-cols-[2fr_1.3fr_1.5fr_1.3fr_auto_auto_auto]">
                <input type="hidden" name="id" value={s.id} /><Hidden /><Fields s={s} />
                <button className="btn-ghost py-1 text-xs">Save</button>
                <ConfirmButton action={adminDeleteScientist} className="btn-ghost py-1 text-xs text-red-700" tone="danger" icon="🗑️"
                  tooltip={s.profile_id ? `Linked to ${facName.get(s.profile_id) ?? "a member"}` : undefined}
                  title={`Remove ${s.full_name} from the scientist list?`}
                  message={s.profile_id
                    ? `This scientist is linked to ${facName.get(s.profile_id) ?? "a member"}'s account, who will no longer head this lab. Students who picked this name keep it as plain text.`
                    : "Students who picked this name keep it as plain text on their profiles."}
                  confirmLabel="Remove">Remove</ConfirmButton>
              </form>
            </li>
          ))}
        </ul>
        <p className="text-xs text-stone-500">{rows.length} shown. A linked account can approve its own students. Former students who became scientists ask from their profile and appear above for confirmation.</p>
        <details className="card">
          <summary className="cursor-pointer font-semibold">Bulk add or update</summary>
          <form action={adminImportScientists} className="mt-3 space-y-2">
            <p className="text-sm text-stone-600">
              One scientist per line: <code>Name | Designation | Division | current or former</code>. Only the name is required.
              Names already on the list are updated (matched ignoring capitals).
            </p>
            <textarea name="lines" rows={8} maxLength={200000} className="input font-mono text-xs"
              placeholder={"Dr. A. B. Example | Scientist E | Cancer Research | current\nDr. C. Former | | | former"} />
            <button className="btn">Import</button>
          </form>
        </details>
      </section>
    );
  }

  async function Audit() {
    const { data } = await supabase.from("admin_audit").select("*").order("id", { ascending: false }).limit(100);
    const rows = data ?? [];
    const actorIds = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[];
    const { data: actors } = actorIds.length ? await supabase.from("profiles").select("user_id, full_name").in("user_id", actorIds) : { data: [] };
    const name = new Map((actors ?? []).map((a) => [a.user_id, a.full_name]));
    return (
      <section>
        <ul className="card divide-y divide-stone-100 p-0 text-sm">
          {rows.length === 0 && <li className="p-4 text-stone-500">No admin actions yet.</li>}
          {rows.map((r) => (
            <li key={r.id} className="px-4 py-2.5">
              <b>{r.actor_id ? name.get(r.actor_id) ?? "An admin" : "System"}</b>{" "}
              {ACTION_LABEL[r.action] ?? r.action} <b>{r.target_name ?? ""}</b>
              {r.detail && <span className="text-stone-500"> · {r.detail}</span>}
              <span className="float-right text-xs text-stone-400">{timeAgo(r.created_at)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-stone-500">The log is append-only. Not even super admins can edit or delete it from the app.</p>
      </section>
    );
  }
}
