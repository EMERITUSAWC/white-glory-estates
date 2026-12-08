import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { CHALLENGE_COOKIE, readChallenge } from "@/lib/auth/challenge";
import { CodeForm } from "./CodeForm";

export const metadata = { title: "Enter your code", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function StaffCode() {
  if (!readChallenge((await cookies()).get(CHALLENGE_COOKIE)?.value ?? "")) redirect("/staff/login");
  return (
    <main className="grid min-h-dvh place-items-center bg-ivory-deep px-6">
      <div className="w-full max-w-sm rounded-xl border border-line bg-ivory p-8 shadow-sm">
        <Logo />
        <h1 className="mt-8 text-3xl">Enter your code</h1>
        <p className="mt-1 text-sm text-charcoal-soft">Open your authenticator app and type the 6 digit code for White Glory. If you have lost your phone, use one of your recovery codes.</p>
        <CodeForm />
        <p className="mt-6 text-sm"><a className="underline underline-offset-4" href="/staff/login">Start again</a></p>
      </div>
    </main>
  );
}
