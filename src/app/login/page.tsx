import { LoginForm } from "./LoginForm";
import { safeNext } from "@/lib/security";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <div className="mx-auto max-w-md">
      <div className="card">
        <h1 className="text-2xl font-bold">Sign in</h1>
        <p className="mt-1 text-sm text-stone-600">
          New here? Sign in with Google, then tell us about your time at RGCB. Three existing members (or a moderator) vouch for you, and the full app opens up.
        </p>
        {error && <p className="mt-3 rounded-md bg-red-50 p-2 text-sm text-red-700">Sign-in failed or the link expired. Please try again.</p>}
        <LoginForm next={safeNext(next)} />
      </div>
    </div>
  );
}
