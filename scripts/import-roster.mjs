// Import a roster CSV as UNCLAIMED profiles.
//   node scripts/import-roster.mjs path/to/roster.csv
// Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.
// Only import information that is already public (name, program, batch, PI, division).
// Never import emails, phone numbers or other personal contact details.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const file = process.argv[2];
if (!file) { console.error("Usage: node scripts/import-roster.mjs roster.csv"); process.exit(1); }
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY"); process.exit(1); }

function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}

const PROGRAMS = new Set(["phd","msc","postdoc","project_fellow","faculty","staff","other"]);
const [header, ...lines] = parseCsv(readFileSync(file, "utf8"));
const idx = Object.fromEntries(header.map((h, i) => [h.trim(), i]));
const records = lines.map((r, n) => {
  const get = k => (r[idx[k]] ?? "").trim() || null;
  const program = (get("program") ?? "").toLowerCase();
  if (!get("full_name") || !PROGRAMS.has(program)) throw new Error(`Row ${n + 2}: need full_name and a valid program`);
  return {
    full_name: get("full_name"), program,
    batch_year: get("batch_year") ? Number(get("batch_year")) : null,
    end_year: get("end_year") ? Number(get("end_year")) : null,
    pi_name: get("pi_name"), division: get("division"),
    status: "unclaimed", is_seeded: true,
  };
});

const db = createClient(url, key, { auth: { persistSession: false } });
for (let i = 0; i < records.length; i += 500) {
  const { error } = await db.from("profiles").insert(records.slice(i, i + 500));
  if (error) { console.error(error); process.exit(1); }
}
console.log(`Imported ${records.length} unclaimed profiles.`);
