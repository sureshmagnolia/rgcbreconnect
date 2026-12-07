import { getViewer } from "@/lib/auth";

export const dynamic = "force-dynamic";

type Poll = { id: string; question: string; closes_at: string; created_at: string;
  agree: number; disagree: number; neutral: number; other: number; total: number; open_votes: number };
type OpenVote = { full_name: string; choice: string; comment: string | null; voted_at: string };

// CSV-safe cell; a leading = + - @ is neutralised so spreadsheets don't run it as a formula.
const cell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

/** Moderators: poll results as CSV. Counts for every poll, plus OPEN votes only; secret votes are never exported. */
export async function GET() {
  const { supabase, isAdmin } = await getViewer();
  if (!isAdmin) return new Response("Moderators only", { status: 403 });
  const { data } = await supabase.rpc("list_polls", { max: 100 });
  const polls = (data ?? []) as Poll[];
  const rows: unknown[][] = [["poll", "created", "closes", "agree", "disagree", "neutral", "something_else", "total", "open_votes", "secret_votes", "open_voter", "open_choice", "open_comment"]];
  for (const p of polls) {
    const base = [p.question, p.created_at.slice(0, 10), p.closes_at.slice(0, 10), p.agree, p.disagree, p.neutral, p.other, p.total, p.open_votes, p.total - p.open_votes];
    const { data: ov } = p.open_votes ? await supabase.rpc("poll_open_votes", { p: p.id }) : { data: [] };
    const votes = (ov ?? []) as OpenVote[];
    if (!votes.length) rows.push([...base, "", "", ""]);
    for (const v of votes) rows.push([...base, v.full_name, v.choice, v.comment ?? ""]);
  }
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="rgcb-polls-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
