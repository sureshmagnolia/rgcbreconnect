"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireVerified } from "@/lib/auth";
import { EVENT_KINDS } from "@/lib/constants";

export type CState = { error?: string; ok?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (f: FormData, k: string, max = 500) => {
  const v = String(f.get(k) ?? "").trim().slice(0, max);
  return v || null;
};
/** Our own database messages (P0001) and rate limits (P0429) are safe to show; anything else is logged. */
function msg(e: { code?: string; message: string }): string {
  if (e.code === "P0001" || e.code === "P0429") return e.message;
  console.error("[community]", e.code, e.message);
  return e.code === "42501" ? "You can't do that." : "Something went wrong. Please try again.";
}
/** "2026-12-20T18:30" typed in India time → ISO timestamp. */
const istToIso = (v: string | null) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = new Date(`${v}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// ─── I'm in town ───
export async function addTrip(_: CState, f: FormData): Promise<CState> {
  const { supabase, user } = await requireVerified();
  const city = str(f, "city", 80), starts = str(f, "starts_on", 10), ends = str(f, "ends_on", 10);
  if (!city || city.length < 2) return { error: "Which city are you visiting?" };
  if (!starts || !ends || !DATE.test(starts) || !DATE.test(ends)) return { error: "Choose your dates." };
  if (ends < starts) return { error: "The last day can't be before the first." };
  const { error } = await supabase.from("trips").insert({
    author_id: user.id, city, country: str(f, "country", 80), starts_on: starts, ends_on: ends, note: str(f, "note", 500),
  });
  if (error) return { error: error.code === "42501" ? "Dates must be today or later, and at most 90 days long." : msg(error) };
  revalidatePath("/community/town");
  return { ok: `Posted! Alumni who live in ${city} have been told.` };
}

export async function deleteTrip(f: FormData) {
  const { supabase } = await requireVerified();
  const id = String(f.get("id"));
  if (UUID.test(id)) await supabase.from("trips").delete().eq("id", id);
  revalidatePath("/community/town");
}

// ─── Events ───
export async function createEvent(_: CState, f: FormData): Promise<CState> {
  const { supabase, user } = await requireVerified();
  const title = str(f, "title", 150);
  const kind = String(f.get("kind"));
  const starts_at = istToIso(str(f, "starts_at", 16));
  const ends_at = istToIso(str(f, "ends_at", 16));
  const link = str(f, "link", 300);
  if (!title || title.length < 3) return { error: "Give the event a title." };
  if (!(kind in EVENT_KINDS)) return { error: "Choose what kind of event it is." };
  if (!starts_at) return { error: "Choose when it starts." };
  if (ends_at && ends_at < starts_at) return { error: "It can't end before it starts." };
  if (link && !/^https?:\/\//i.test(link)) return { error: "The link should start with https://" };
  const { error } = await supabase.from("events").insert({
    author_id: user.id, title, kind, starts_at, ends_at, link,
    location: str(f, "location", 200), description: str(f, "description", 3000),
  });
  if (error) return { error: msg(error) };
  revalidatePath("/community/events");
  return { ok: "Event created. Share it with your batch!" };
}

export async function deleteEvent(f: FormData) {
  const { supabase } = await requireVerified();
  const id = String(f.get("id"));
  if (UUID.test(id)) await supabase.from("events").delete().eq("id", id);
  revalidatePath("/community/events");
}

export async function rsvp(f: FormData) {
  const { supabase, user } = await requireVerified();
  const id = String(f.get("event_id")), status = String(f.get("status"));
  if (!UUID.test(id)) return;
  if (status === "none") await supabase.from("event_rsvps").delete().eq("event_id", id).eq("user_id", user.id);
  else if (status === "going" || status === "maybe")
    await supabase.from("event_rsvps").upsert({ event_id: id, user_id: user.id, status }, { onConflict: "event_id,user_id" });
  revalidatePath("/community/events");
}

// ─── Quiz ───
export async function answerQuiz(f: FormData) {
  const { supabase } = await requireVerified();
  const q = String(f.get("quiz_id")), pick = Number(f.get("pick"));
  if (!UUID.test(q) || !Number.isInteger(pick)) return;
  const { error } = await supabase.rpc("answer_quiz", { q, pick });
  if (error && error.code !== "P0001") console.error("[quiz]", error.message);
  revalidatePath("/community/quiz");
}

export async function adminCreateQuiz(_: CState, f: FormData): Promise<CState> {
  const { supabase } = await requireAdmin();
  const question = str(f, "question", 500);
  const options = [1, 2, 3, 4, 5, 6].map((i) => str(f, `option${i}`, 150)).filter((o): o is string => !!o);
  const answer = Number(f.get("answer"));
  const days = Math.min(Math.max(Number(f.get("days")) || 7, 1), 30);
  const image = str(f, "image", 200_000);
  if (!question || question.length < 5) return { error: "Write the question." };
  if (options.length < 2) return { error: "Give at least two options." };
  if (!Number.isInteger(answer) || answer < 1 || answer > options.length) return { error: "Mark which option is correct." };
  if (image && !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(image)) return { error: "That image could not be used." };
  const { error } = await supabase.from("quizzes").insert({
    question, options, answer, image, explanation: str(f, "explanation", 1000),
    closes_at: new Date(Date.now() + days * 86400e3).toISOString(),
  });
  if (error) return { error: msg(error) };
  revalidatePath("/community/quiz");
  return { ok: "Quiz is live." };
}

export async function adminDeleteQuiz(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id"));
  if (UUID.test(id)) await supabase.from("quizzes").delete().eq("id", id);
  revalidatePath("/community/quiz");
}

// ─── Reports ───
export async function reportContent(_: CState, f: FormData): Promise<CState> {
  const { supabase, user } = await requireVerified();
  const target = String(f.get("target")), id = String(f.get("id"));
  const reason = str(f, "reason", 500);
  if (!UUID.test(id) || !["post", "comment"].includes(target)) return { error: "Bad request" };
  if (!reason || reason.length < 3) return { error: "Tell the moderators briefly what's wrong." };
  const { error } = await supabase.from("reports").insert({
    reporter_id: user.id, reason, ...(target === "post" ? { post_id: id } : { comment_id: id }),
  });
  if (error) return { error: msg(error) };
  return { ok: "Thanks. A moderator will take a look." };
}

export async function adminResolveReport(f: FormData) {
  const { supabase, user } = await requireAdmin();
  const id = String(f.get("id"));
  if (UUID.test(id)) await supabase.from("reports").update({ status: "resolved", resolved_by: user.id }).eq("id", id);
  revalidatePath("/admin");
}

// ─── Alumnus of the month ───
export async function adminCreateSpotlight(_: CState, f: FormData): Promise<CState> {
  const { supabase } = await requireAdmin();
  const pid = String(f.get("profile_id"));
  const title = str(f, "title", 150), body = str(f, "body", 6000);
  if (!UUID.test(pid)) return { error: "Choose who to feature." };
  if (!title || title.length < 3) return { error: "Add a headline." };
  if (!body || body.length < 10) return { error: "Write the story or interview." };
  const { error } = await supabase.from("spotlights").insert({ profile_id: pid, title, body });
  if (error) return { error: msg(error) };
  revalidatePath("/community/spotlight");
  revalidatePath("/home");
  return { ok: "Published. They've been notified." };
}

export async function adminDeleteSpotlight(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id"));
  if (UUID.test(id)) await supabase.from("spotlights").delete().eq("id", id);
  revalidatePath("/community/spotlight");
}

// ─── Polls ───
// Votes go through cast_poll_vote(); secret votes are never readable by anyone else (enforced in the database).
const CHOICES = ["agree", "disagree", "neutral", "other"];

export async function castPollVote(_: CState, f: FormData): Promise<CState> {
  const { supabase } = await requireVerified();
  const p = String(f.get("poll_id")), pick = String(f.get("choice") ?? "");
  const vis = String(f.get("visibility") ?? "");
  if (!UUID.test(p)) return { error: "Bad request" };
  if (!CHOICES.includes(pick)) return { error: "Choose agree, disagree, neutral or something else." };
  if (vis !== "open" && vis !== "secret") return { error: "Choose whether your vote is open or secret." };
  const note = str(f, "comment", 500);
  if (pick === "other" && (!note || note.length < 2)) return { error: "Write what you'd like to say." };
  const { error } = await supabase.rpc("cast_poll_vote", { p, pick, note, open_vote: vis === "open" });
  if (error) return { error: msg(error) };
  revalidatePath("/community/polls");
  return { ok: vis === "open" ? "Vote saved. Members can see your choice." : "Vote saved secretly. Only the count is shown." };
}

export async function withdrawPollVote(f: FormData) {
  const { supabase } = await requireVerified();
  const p = String(f.get("poll_id"));
  if (UUID.test(p)) await supabase.rpc("withdraw_poll_vote", { p });
  revalidatePath("/community/polls");
}

export async function adminCreatePoll(_: CState, f: FormData): Promise<CState> {
  const { supabase } = await requireAdmin();
  const question = str(f, "question", 300);
  const days = Math.min(Math.max(Number(f.get("days")) || 7, 1), 60);
  if (!question || question.length < 5) return { error: "Write the question or statement to vote on." };
  const { error } = await supabase.from("polls").insert({
    question, details: str(f, "details", 3000), closes_at: new Date(Date.now() + days * 86400e3).toISOString(),
  });
  if (error) return { error: msg(error) };
  revalidatePath("/community/polls");
  return { ok: "Poll is live. Members have been notified." };
}

export async function adminClosePoll(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id"));
  if (UUID.test(id)) await supabase.from("polls").update({ closes_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/community/polls");
}

export async function adminDeletePoll(f: FormData) {
  const { supabase } = await requireAdmin();
  const id = String(f.get("id"));
  if (UUID.test(id)) await supabase.from("polls").delete().eq("id", id);
  revalidatePath("/community/polls");
}

export async function superClearPolls(_: CState, f: FormData): Promise<CState> {
  const { supabase, isSuperAdmin } = await requireAdmin();
  if (!isSuperAdmin) return { error: "Only super admins can clear poll data." };
  if (String(f.get("confirm")).trim().toUpperCase() !== "CLEAR") return { error: "Type CLEAR to confirm." };
  const { data, error } = await supabase.rpc("clear_poll_data");
  if (error) return { error: msg(error) };
  revalidatePath("/community/polls");
  return { ok: `Cleared ${data ?? 0} polls and all their votes.` };
}
