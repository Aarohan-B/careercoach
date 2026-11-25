import type { Metadata } from "next";
import { Logo, LogoMark } from "@/components/logo";
import { safeNextPath } from "@/lib/safe-next";
import { getAuthedUser } from "@/lib/supabase/server";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in — Career Coach",
};

const POINTS = [
  {
    title: "Answer out loud",
    body: "An AI hiring manager asks questions for your role and follows up on what you say.",
  },
  {
    title: "Get graded on a rubric",
    body: "Relevance, substance, insight, impact and delivery, scored for every answer.",
  },
  {
    title: "Watch yourself improve",
    body: "Every report is saved to your account, so you can see the trend.",
  },
];

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const error = one(params.error);
  const next = safeNextPath(one(params.next), "/");
  // Where a password-reset link or "Change password" lands.
  const setPassword = one(params.set) === "password";
  const startWithSignUp = one(params.mode) === "sign-up";

  const user = await getAuthedUser();
  let email: string | null = null;
  if (user) {
    const { data } = await user.supabase.auth.getUser();
    email = data.user?.email ?? null;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-grey p-4 sm:p-6 lg:p-10">
      <div className="rise grid w-full max-w-5xl gap-6 lg:grid-cols-[1.05fr_1fr]">
        {/* Brand panel: large screens only; phones get the compact header below. */}
        <aside className="card card-dark relative hidden min-h-[600px] flex-col justify-between gap-10 overflow-hidden p-10 lg:flex [&>*]:shrink-0">
          <LogoMark className="pointer-events-none absolute -right-24 -bottom-24 h-[380px] w-[380px] text-lime opacity-[0.07]" />

          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lime text-ink">
              <LogoMark className="h-full w-full" />
            </div>
            <div>
              <p className="text-[17px] font-bold tracking-tight">Career Coach</p>
              <p className="label !text-white/50">Interview Simulator</p>
            </div>
          </div>

          <div className="relative">
            <h2 className="text-[40px] leading-[1.08] font-bold tracking-tight">
              Walk into your next interview{" "}
              <span className="mark text-ink">ready</span>.
            </h2>
            <ol className="mt-9 flex flex-col gap-6">
              {POINTS.map((p, i) => (
                <li key={p.title} className="flex gap-4">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lime text-sm font-bold text-ink">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold">{p.title}</p>
                    <p className="mt-1 text-[14px] leading-relaxed text-white/60">{p.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <figure className="relative rounded-2xl border border-white/15 bg-white/5 p-5">
            <p className="label !text-white/40">Hiring manager</p>
            <blockquote className="mt-2 text-[15px] leading-relaxed text-white/85">
              &ldquo;Tell me about a time you had to change someone&rsquo;s mind.
              What did you do first?&rdquo;
            </blockquote>
          </figure>
        </aside>

        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-3 lg:hidden">
            <Logo />
            <div>
              <p className="text-[17px] font-bold tracking-tight">Career Coach</p>
              <p className="label">Interview Simulator</p>
            </div>
          </div>

          <main className="card flex flex-1 flex-col justify-center gap-6 p-7 sm:p-10">
            {error && (
              <p role="alert" className="rounded-2xl border border-ink bg-ink px-5 py-4 text-sm text-white">
                {error}
              </p>
            )}
            <LoginForm
              state={user ? "member" : "signed-out"}
              email={email}
              next={next}
              setPassword={setPassword}
              startWithSignUp={startWithSignUp}
            />
          </main>
        </div>
      </div>
    </div>
  );
}
