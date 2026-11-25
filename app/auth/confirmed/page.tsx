import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/safe-next";
import { getAuthedUser } from "@/lib/supabase/server";
import { ConfirmedView } from "./confirmed-view";

export const metadata: Metadata = {
  title: "Email confirmed — Career Coach",
};

/** Landing page for a confirmed email link (see app/auth/confirm/route.ts). */
export default async function ConfirmedPage({ searchParams }: PageProps<"/auth/confirmed">) {
  const params = await searchParams;
  const raw = params.next;
  const next = safeNextPath(Array.isArray(raw) ? raw[0] : raw, "/");

  // Only a confirmed, signed-in account sees "confirmed".
  if (!(await getAuthedUser())) redirect("/login");

  return (
    <div className="flex min-h-screen items-center justify-center bg-grey p-4 sm:p-6">
      <ConfirmedView next={next} />
    </div>
  );
}
