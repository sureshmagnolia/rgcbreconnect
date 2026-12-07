import { getViewer } from "@/lib/auth";
import { PROGRAMS } from "@/lib/constants";

export const dynamic = "force-dynamic";

type Row = { full_name: string; program: keyof typeof PROGRAMS; batch_year: number | null; end_year: number | null;
  pi_name: string | null; current_position: string | null; current_org: string | null; city: string | null; country: string | null;
  email: string | null; phone: string | null; whatsapp: string | null; email_public: boolean; joined: string };

// CSV-safe cell: a leading = + - @ would make a spreadsheet run the value as a formula, so it is neutralised.
// Phones ("+91 …", validated to digits/spaces only) get a leading tab in the spreadsheet file so Excel keeps
// them as text; the Google Contacts file keeps them exactly as they are.
type PhoneMode = "raw" | "text";
const cell = (v: unknown, phone?: PhoneMode) => {
  let s = String(v ?? "");
  if (phone !== "raw" && /^[=+\-@\t\r]/.test(s)) s = phone === "text" ? `\t${s}` : `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const csv = (rows: unknown[][], phoneCols: number[] = [], mode: PhoneMode = "text") =>
  "﻿" + rows.map((r) => r.map((v, i) => cell(v, phoneCols.includes(i) ? mode : undefined)).join(",")).join("\r\n");

/**
 * Super admins: the member contact list. ?format=csv (spreadsheet) or ?format=google (Google Contacts import).
 * The database checks the caller and records every download in the audit log.
 */
export async function GET(req: Request) {
  const { supabase, isSuperAdmin } = await getViewer();
  if (!isSuperAdmin) return new Response("Super admins only", { status: 403 });
  const format = new URL(req.url).searchParams.get("format") === "google" ? "google" : "csv";
  const { data, error } = await supabase.rpc("contact_list", { fmt: format });
  if (error) return new Response(error.code === "P0001" ? error.message : "Could not build the list. Has migration 0016 been run?", { status: 500 });
  const rows = (data ?? []) as Row[];
  const years = (r: Row) => (r.batch_year ? `${r.batch_year}${r.end_year ? `–${r.end_year}` : "–present"}` : "");
  const date = new Date().toISOString().slice(0, 10);

  let body: string;
  if (format === "google") {
    // Google Contacts → Import accepts this header layout; everyone lands in the "RGCB ReConnect" label.
    const head = ["Name", "Given Name", "Family Name", "Group Membership", "E-mail 1 - Type", "E-mail 1 - Value",
      "Phone 1 - Type", "Phone 1 - Value", "Phone 2 - Type", "Phone 2 - Value", "Organization 1 - Name", "Organization 1 - Title", "Notes"];
    body = csv([head, ...rows.map((r) => {
      const parts = r.full_name.trim().split(/\s+/);
      const wa = r.whatsapp && r.whatsapp !== r.phone ? r.whatsapp : "";
      return [r.full_name, parts.slice(0, -1).join(" ") || parts[0], parts.length > 1 ? parts.at(-1) : "",
        "RGCB ReConnect ::: * myContacts", r.email ? "Home" : "", r.email ?? "",
        r.phone ? "Mobile" : "", r.phone ?? "", wa ? "WhatsApp" : "", wa,
        r.current_org ?? "", r.current_position ?? "",
        [`RGCB ${PROGRAMS[r.program] ?? ""} ${years(r)}`.trim(), r.pi_name ? `Lab: ${r.pi_name}` : ""].filter(Boolean).join(" · ")];
    })], [7, 9], "raw");
  } else {
    const head = ["Name", "Email", "Mobile", "WhatsApp", "Position at RGCB", "Batch", "Years", "PI / Lab",
      "Current position", "Current organisation", "City", "Country", "Email visible to members", "Joined ReConnect"];
    body = csv([head, ...rows.map((r) => [r.full_name, r.email ?? "", r.phone ?? "", r.whatsapp ?? r.phone ?? "",
      PROGRAMS[r.program] ?? r.program, r.batch_year ?? "", years(r), r.pi_name ?? "", r.current_position ?? "", r.current_org ?? "",
      r.city ?? "", r.country ?? "", r.email_public ? "yes" : "no", r.joined.slice(0, 10)])], [2, 3]);
  }
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="rgcb-reconnect-${format === "google" ? "google-contacts" : "contacts"}-${date}.csv"`,
      "cache-control": "no-store",
    },
  });
}
