import { redirect } from "next/navigation";
import { currentCustomerId } from "@/lib/auth/cookies";
import { SignUpForm } from "../AccountForms";

export const metadata = { title: "Create an account", robots: { index: false, follow: false } };

export default async function SignUp({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = "" } = await searchParams;
  if (await currentCustomerId()) redirect("/account");
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">Create an account</h1>
      <p className="mt-2 text-charcoal-soft">An account lets you save properties and see your enquiries in one place. You do not need one to send an enquiry.</p>
      <div className="mt-6"><SignUpForm next={next} /></div>
    </div>
  );
}
