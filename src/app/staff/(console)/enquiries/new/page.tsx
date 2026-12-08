import Link from "next/link";
import { requireStaff } from "@/lib/auth/staff";
import { NewEnquiryForm } from "./NewEnquiryForm";

export const metadata = { title: "Record an enquiry", robots: { index: false, follow: false } };

export default async function NewEnquiry() {
  await requireStaff("enquiry.manage");
  return (
    <main className="mx-auto max-w-2xl px-6 py-8">
      <Link href="/staff/enquiries" className="text-sm underline underline-offset-4">All enquiries</Link>
      <h1 className="mt-4 text-4xl">Record a call or visit</h1>
      <p className="mt-1 text-charcoal-soft">Use this when someone asks about a property by phone, on WhatsApp or in the office, so it is not lost.</p>
      <NewEnquiryForm />
    </main>
  );
}
