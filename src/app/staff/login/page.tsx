import { LoginForm } from "./LoginForm";
import { Logo } from "@/components/Logo";
import { channelLive } from "@/lib/notify/providers";

export const metadata = { title: "Staff sign in", robots: { index: false, follow: false } };

export default function StaffLogin() {
  return (
    <main className="grid min-h-dvh place-items-center bg-ivory-deep px-6">
      <div className="w-full max-w-sm rounded-xl border border-line bg-ivory p-8 shadow-sm">
        <Logo />
        <h1 className="mt-8 text-3xl">Staff sign in</h1>
        <p className="mt-1 text-sm text-charcoal-soft">For White Glory employees only.</p>
        <LoginForm canReset={channelLive("email")} />
      </div>
    </main>
  );
}
