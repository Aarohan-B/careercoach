import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { safeNextPath } from "@/lib/safe-next";
import { getAuthedUser } from "@/lib/supabase/server";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in — Career Coach",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const error = one(params.error);
  const next = safeNextPath(one(params.next), "/history");
  // Where a confirmed guest email, a reset link, or "Change password" lands.
  const setPassword = one(params.set) === "password";

  const user = await getAuthedUser();
  let email: string | null = null;
  if (user && !user.isAnonymous) {
    const { data } = await user.supabase.auth.getUser();
    email = data.user?.email ?? null;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white p-4 sm:p-6">
      <div className="rise flex w-full max-w-lg flex-col gap-6">
        <Link href="/" className="flex items-center gap-3 self-start">
          <Logo />
          <div>
            <p className="text-[17px] font-bold tracking-tight">Career Coach</p>
            <p className="label">Interview Simulator</p>
          </div>
        </Link>

        <main className="card flex flex-col gap-6 p-7 sm:p-10">
          {error && (
            <p className="rounded-2xl border border-ink bg-ink px-5 py-4 text-sm text-white">
              {error}
            </p>
          )}
          <LoginForm
            state={!user ? "signed-out" : user.isAnonymous ? "guest" : "member"}
            email={email}
            next={next}
            setPassword={setPassword}
          />
        </main>

        <Link href="/" className="label self-center hover:text-ink">
          &larr; Back to practice
        </Link>
      </div>
    </div>
  );
}
