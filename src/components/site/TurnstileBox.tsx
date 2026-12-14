"use client";

import { useEffect, useRef } from "react";

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window { turnstile?: TurnstileApi }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<void> | null = null;

/** Loads Cloudflare's script once. It runs under the page's security policy because this code was itself loaded with the page's one-time code. */
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("Turnstile did not load"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * The "are you a person" box for public forms. Renders nothing when the check is off (no site key).
 * The widget adds a hidden field with its answer to the surrounding form. `resetKey` changes after each send, so a used answer is replaced with a fresh one.
 */
export function TurnstileBox({ siteKey, action, resetKey }: { siteKey: string | null | undefined; action: string; resetKey?: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);

  useEffect(() => {
    if (!siteKey || !box.current) return;
    let gone = false;
    loadScript()
      .then(() => {
        if (gone || !box.current || !window.turnstile || id.current) return;
        id.current = window.turnstile.render(box.current, { sitekey: siteKey, action, "refresh-expired": "auto", appearance: "always" });
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      if (id.current && window.turnstile) window.turnstile.remove(id.current);
      id.current = null;
    };
  }, [siteKey, action]);

  useEffect(() => {
    if (id.current && window.turnstile) window.turnstile.reset(id.current);
  }, [resetKey]);

  if (!siteKey) return null;
  return <div ref={box} className="min-h-[65px]" />;
}
