/* eslint-disable @next/next/no-img-element -- quiz pictures are inline data URLs */
import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { Avatar } from "@/components/Avatar";
import { ActionForm } from "@/components/ActionForm";
import { adminCreateQuiz, adminDeleteQuiz, answerQuiz } from "@/app/community-actions";
import { QuizImageInput } from "./QuizImageInput";

export const metadata = { title: "Weekly quiz" };

type Q = { id: string; question: string; image: string | null; options: string[]; closes_at: string; closed: boolean;
  answer: number | null; explanation: string | null; my_choice: number | null; answers: number; correct: number | null };
type L = { profile_id: string; full_name: string; avatar: string | null; batch_year: number | null; correct: number };

const left = (iso: string) => {
  const h = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 3600e3));
  return h >= 48 ? `${Math.round(h / 24)} days left` : `${h} hours left`;
};

export default async function Quiz() {
  const { supabase, isAdmin } = await requireVerified();
  const [{ data }, { data: lb }] = await Promise.all([supabase.rpc("list_quizzes", { max: 20 }), supabase.rpc("quiz_leaderboard")]);
  const quizzes = (data ?? []) as Q[];
  const leaders = (lb ?? []) as L[];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold">🧠 Weekly quiz</h1>
          <p className="text-stone-600">Science and RGCB trivia, and “guess the image”. One answer each; results appear when the quiz closes.</p>
        </div>
        {quizzes.length === 0 && <p className="card text-center text-stone-500">No quiz yet. {isAdmin ? "Create the first one below." : "Check back soon!"}</p>}
        {quizzes.map((q) => (
          <article key={q.id} className="card space-y-3">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-semibold">{q.question}</h2>
              <span className={`chip shrink-0 ${q.closed ? "" : "bg-brand-50 text-brand-700"}`}>{q.closed ? "Closed" : left(q.closes_at)}</span>
            </div>
            {q.image && <img src={q.image} alt="Quiz picture" className="max-h-80 rounded-lg" loading="lazy" />}
            <div className="grid gap-2 sm:grid-cols-2">
              {q.options.map((o, i) => {
                const n = i + 1;
                const picked = q.my_choice === n, right = q.closed && q.answer === n;
                const style = right ? "border-brand-500 bg-brand-50 font-semibold" : picked ? (q.closed ? "border-red-300 bg-red-50" : "border-brand-500 bg-brand-50") : "border-stone-200";
                return q.my_choice || q.closed ? (
                  <div key={n} className={`rounded-md border px-3 py-2 text-sm ${style}`}>{right ? "✓ " : picked ? "• " : ""}{o}</div>
                ) : (
                  <form key={n} action={answerQuiz}>
                    <input type="hidden" name="quiz_id" value={q.id} />
                    <input type="hidden" name="pick" value={n} />
                    <button className="w-full rounded-md border border-stone-300 px-3 py-2 text-left text-sm hover:border-brand-500 hover:bg-brand-50">{o}</button>
                  </form>
                );
              })}
            </div>
            <p className="text-xs text-stone-500">
              {q.answers} {q.answers === 1 ? "answer" : "answers"}
              {q.closed && q.answers > 0 && q.correct !== null ? ` · ${Math.round((q.correct / q.answers) * 100)}% got it right` : ""}
              {!q.closed && q.my_choice ? " · ✓ Your answer is in" : ""}
            </p>
            {q.closed && q.explanation && <p className="rounded-md bg-stone-50 p-3 text-sm">💡 {q.explanation}</p>}
            {isAdmin && <form action={adminDeleteQuiz}><input type="hidden" name="id" value={q.id} /><ConfirmButton className="text-xs text-stone-400 hover:text-red-600" tone="danger" icon="🗑️"
              title="Delete this quiz?" message="The quiz and all members' answers (and leaderboard points from it) will be removed. This can't be undone." confirmLabel="Delete quiz">Delete quiz</ConfirmButton></form>}
          </article>
        ))}

        {isAdmin && (
          <details className="card">
            <summary className="cursor-pointer font-semibold">➕ New quiz (admins)</summary>
            <ActionForm action={adminCreateQuiz} submit="Publish quiz" className="mt-3 space-y-3">
              <div><label className="label" htmlFor="question">Question</label>
                <textarea id="question" name="question" required rows={2} maxLength={500} className="input" placeholder="Which building at RGCB housed the first confocal microscope?" /></div>
              <QuizImageInput />
              <div className="grid gap-2 sm:grid-cols-2">
                {[1, 2, 3, 4].map((i) => (
                  <label key={i} className="flex items-center gap-2">
                    <input type="radio" name="answer" value={i} required={i === 1} title="Correct answer" />
                    <input name={`option${i}`} required={i <= 2} maxLength={150} className="input" placeholder={`Option ${i}${i > 2 ? " (optional)" : ""}`} />
                  </label>
                ))}
              </div>
              <p className="text-xs text-stone-500">Tick the circle next to the correct option.</p>
              <div><label className="label" htmlFor="explanation">Explanation shown after it closes (optional)</label>
                <input id="explanation" name="explanation" maxLength={1000} className="input" /></div>
              <div><label className="label" htmlFor="days">Open for</label>
                <select id="days" name="days" defaultValue="7" className="input max-w-40">
                  {[1, 3, 7, 14].map((d) => <option key={d} value={d}>{d} {d === 1 ? "day" : "days"}</option>)}
                </select></div>
            </ActionForm>
          </details>
        )}
      </div>

      <aside className="card h-fit">
        <h2 className="mb-2 font-semibold">🏆 Leaderboard</h2>
        {leaders.length === 0 ? <p className="text-sm text-stone-500">Scores appear once the first quiz closes.</p> : (
          <ol className="space-y-2 text-sm">
            {leaders.map((l, i) => (
              <li key={l.profile_id}>
                <Link href={`/members/${l.profile_id}`} className="flex items-center gap-2 hover:text-brand-700">
                  <span className="w-6 text-center">{["🥇", "🥈", "🥉"][i] ?? i + 1}</span>
                  <Avatar src={l.avatar} name={l.full_name} size={26} />
                  <span className="flex-1 truncate">{l.full_name}</span><b>{l.correct}</b>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}
