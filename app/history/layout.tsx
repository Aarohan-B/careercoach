import Link from "next/link";
import { AccountBar } from "@/components/account";
import { Logo } from "@/components/logo";

export default function HistoryLayout({ children }: LayoutProps<"/history">) {
  return (
    <div className="flex min-h-screen flex-col bg-white p-4 sm:p-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3">
          <Logo />
          <div>
            <p className="text-[17px] font-bold tracking-tight">Career Coach</p>
            <p className="label">Interview Simulator</p>
          </div>
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <AccountBar showHistory={false} />
          <Link href="/" className="btn btn-lime px-5 py-2.5 text-[14px]">
            New interview
          </Link>
        </div>
      </header>
      <main className="card flex min-w-0 flex-1 flex-col p-7 sm:p-10">
        {children}
      </main>
    </div>
  );
}
