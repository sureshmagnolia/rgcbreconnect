import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { Avatar } from "@/components/Avatar";
import { ActionForm } from "@/components/ActionForm";
import { adminClosePoll, adminCreatePoll, adminDeletePoll, superClearPolls, withdrawPollVote } from "@/app/community-actions";
import { CHOICE_LABEL, VoteForm } from "./VoteForm";

export const metadata = { title: "Polls" };

type Poll = { id: string; question: string; details: string | null; closes_at: string; created_at: string; closed: boolean;
  agree: number; disagree: number; neutral: number; other: number; total: number; open_votes: number;
  my_choice: string | null; my_comment: string | null; my_public: boolean | null };
type OpenVote = { profile_id: string; full_name: string; avatar: string | null; choice: string; comment: string | null };

const BAR: Record<string, string> = { agree: "bg-brand-600", disagree: "bg-red-500", neutral: "bg-stone-400", other: "bg-amber-500" };
const left = (iso: string) => {
  const h = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 3600e3));
  return h >= 48 ? `${Math.round(h / 24)} days left` : `${h} hours left`;
};

export default async function Polls() {
  const { supabase, isAdmin, isSuperAdmin } = await requireVerified();
  const { data, error } = await supabase.rpc("list_polls", { max: 30 });
  const notSetUp = !!error;
  const polls = (data ?? []) as Poll[];
  const open = await Promise.all(polls.map((p) =>
    p.open_votes ? supabase.rpc("poll_open_votes", { p: p.id }).then((r) => (r.data ?? []) as OpenVote[]) : Promise.resolve([] as OpenVote[])));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">🗳️ Polls</h1>
        <p className="text-stone-600">
          Every verified member has a vote. Vote <b>openly</b> (your name and choice are shown) or <b>secretly</b> (only the
          count is shown; nobody else, moderators included, can see how you voted). You can change your vote until the poll closes.
        </p>
      </div>

      {notSetUp && (
        <p className="card border-amber-300 bg-amber-50 text-sm text-amber-800">
          {isAdmin
            ? <>Polls aren&apos;t set up in the database yet. Run <code>supabase/migrations/0012_polls.sql</code> in Supabase → SQL Editor, then reload this page.</>
            : "Polls will be available soon."}
        </p>
      )}
      {!notSetUp && isAdmin && (
        <details className="card" open={polls.length === 0}>
          <summary className="cursor-pointer font-semibold">➕ Create a new poll (moderators)</summary>
          <ActionForm action={adminCreatePoll} submit="Publish poll" className="mt-3 space-y-3"
            confirm={{ title: "Publish this poll?", icon: "🗳️", confirmLabel: "Publish",
              message: "All members will be notified straight away. You can close or delete it later." }}>
            <div><label className="label" htmlFor="question">Question or statement</label>
              <textarea id="question" name="question" required rows={2} maxLength={300} className="input"
                placeholder="We should hold the 2027 alumni reunion at RGCB in December." /></div>
            <div><label className="label" htmlFor="details">Background (optional)</label>
              <textarea id="details" name="details" rows={3} maxLength={3000} className="input" /></div>
            <div><label className="label" htmlFor="days">Voting open for</label>
              <select id="days" name="days" defaultValue="7" className="input max-w-40">
                {[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
              </select></div>
            <p className="text-xs text-stone-500">Members vote Agree / Don&apos;t agree / Neutral / Something else to say. All members are notified.</p>
          </ActionForm>
        </details>
      )}
      {!notSetUp && polls.length === 0 && <p className="card text-center text-stone-500">No polls yet. {isAdmin ? "Create the first one above: members can vote as soon as it's published." : "Check back soon! You'll get a notification when a poll opens."}</p>}

      {polls.map((p, i) => {
        const secret = p.total - p.open_votes;
        return (
          <article key={p.id} id={p.id} className="card scroll-mt-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold">{p.question}</h2>
              <span className={`chip shrink-0 ${p.closed ? "" : "bg-brand-50 text-brand-700"}`}>{p.closed ? "Closed" : left(p.closes_at)}</span>
            </div>
            {p.details && <p className="whitespace-pre-line text-sm text-stone-700">{p.details}</p>}

            <div className="space-y-1.5">
              {(["agree", "disagree", "neutral", "other"] as const).map((c) => {
                const n = p[c], pct = p.total ? Math.round((n / p.total) * 100) : 0;
                return (
                  <div key={c} className="text-sm">
                    <div className="flex justify-between"><span>{CHOICE_LABEL[c]}</span><span className="text-stone-500">{n} · {pct}%</span></div>
                    <div className="h-2 rounded-full bg-stone-100"><div className={`h-2 rounded-full ${BAR[c]}`} style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
              <p className="text-xs text-stone-500">
                {p.total} {p.total === 1 ? "vote" : "votes"} · {p.open_votes} open · {secret} secret
              </p>
            </div>

            {open[i].length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium text-brand-700">See the {open[i].length} open {open[i].length === 1 ? "vote" : "votes"}</summary>
                <ul className="mt-2 divide-y divide-stone-100">
                  {open[i].map((v) => (
                    <li key={v.profile_id} className="flex gap-2 py-2">
                      <Avatar src={v.avatar} name={v.full_name} size={28} />
                      <span>
                        <Link href={`/members/${v.profile_id}`} className="font-medium hover:text-brand-700">{v.full_name}</Link>
                        <span className="text-stone-500">: {CHOICE_LABEL[v.choice]}</span>
                        {v.comment && <span className="block whitespace-pre-line text-stone-700">“{v.comment}”</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {p.my_choice && (
              <p className="rounded-md bg-brand-50 p-2 text-sm">
                You voted <b>{CHOICE_LABEL[p.my_choice]}</b> ({p.my_public ? "open" : "secret: only you can see this"})
                {p.my_comment ? `: “${p.my_comment}”` : ""}
              </p>
            )}

            {!p.closed && (
              <div className="border-t border-stone-100 pt-3">
                <VoteForm pollId={p.id} mine={{ choice: p.my_choice, comment: p.my_comment, open: p.my_public }} />
                {p.my_choice && (
                  <form action={withdrawPollVote} className="mt-2">
                    <input type="hidden" name="poll_id" value={p.id} />
                    <ConfirmButton className="text-xs text-stone-500 underline hover:text-red-600" tone="warning" icon="🗳️"
                      title="Withdraw your vote?" message="Your vote will be removed from the count. You can vote again while the poll is open." confirmLabel="Withdraw vote">Withdraw my vote</ConfirmButton>
                  </form>
                )}
              </div>
            )}

            {isAdmin && (
              <div className="flex gap-4 border-t border-stone-100 pt-2 text-xs">
                {!p.closed && (
                  <form action={adminClosePoll}><input type="hidden" name="id" value={p.id} />
                    <ConfirmButton className="text-stone-500 hover:text-brand-700" tone="warning" icon="⏹️"
                      title="Close voting now?" message="No one will be able to vote or change their vote after this. Results stay visible." confirmLabel="Close voting">Close voting now</ConfirmButton></form>
                )}
                <form action={adminDeletePoll}><input type="hidden" name="id" value={p.id} />
                  <ConfirmButton className="text-stone-400 hover:text-red-600" tone="danger" icon="🗑️"
                    title="Delete this poll?" message="The poll and every vote, open and secret, will be permanently deleted." confirmLabel="Delete poll">Delete poll and its votes</ConfirmButton></form>
              </div>
            )}
          </article>
        );
      })}

      {isSuperAdmin && (
        <details className="card border-red-200">
          <summary className="cursor-pointer font-semibold text-red-700">🧹 Clear all poll data (super admins)</summary>
          <p className="mt-2 text-sm text-stone-600">
            Permanently deletes every poll, every vote (open and secret) and every poll notification. Nothing else on the site
            is affected. Download the results first if you want to keep them: <a href="/api/polls/export" className="underline">results as CSV</a>{" "}
            (counts, plus open votes only; secret votes are never exported).
          </p>
          <ActionForm action={superClearPolls} submit="Clear all poll data…" busyLabel="Clearing…" className="mt-3 space-y-3" danger
            confirm={{ title: "Clear ALL poll data?", tone: "danger", icon: "🧹", requireText: "CLEAR", confirmLabel: "Clear everything",
              message: "Every poll, every vote (open and secret) and every poll notification will be permanently deleted. Download the CSV first if you want to keep the results." }}>
            {null}
          </ActionForm>
        </details>
      )}
    </div>
  );
}
