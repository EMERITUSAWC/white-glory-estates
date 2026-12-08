type Props = { variant?: "full" | "stacked" | "mark"; tone?: "dark" | "light"; className?: string };

function Mark({ tone, size }: { tone: "dark" | "light"; size: number }) {
  const roof = tone === "dark" ? "#B8935A" : "#D8BD8A";
  const w = tone === "dark" ? "#1F4430" : "#FAF6EC";
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M8 29 L32 9 L56 29" fill="none" stroke={roof} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 53 L22 34 L32 47 L42 34 L51 53" fill="none" stroke={w} strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Logo variants: full (header), stacked (footer), mark (mobile nav). The favicon is src/app/icon.svg. */
export function Logo({ variant = "full", tone = "dark", className = "" }: Props) {
  const text = tone === "dark" ? "text-forest-800" : "text-ivory";
  const sub = tone === "dark" ? "text-charcoal-soft" : "text-gold-light";
  if (variant === "mark") {
    return (
      <span className={className} role="img" aria-label="White Glory Estates and Properties">
        <Mark tone={tone} size={36} />
      </span>
    );
  }
  if (variant === "stacked") {
    return (
      <span className={`inline-flex flex-col items-center text-center ${className}`} role="img" aria-label="White Glory Estates and Properties">
        <Mark tone={tone} size={56} />
        <span className={`mt-2 font-display text-2xl font-semibold tracking-[0.18em] ${text}`}>WHITE GLORY</span>
        <span className={`text-[0.62rem] font-medium tracking-[0.32em] ${sub}`}>ESTATES AND PROPERTIES</span>
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center gap-3 ${className}`} role="img" aria-label="White Glory Estates and Properties">
      <Mark tone={tone} size={40} />
      <span className="flex flex-col leading-none">
        <span className={`font-display text-[1.45rem] font-semibold tracking-[0.16em] ${text}`}>WHITE GLORY</span>
        <span className={`mt-1 text-[0.58rem] font-medium tracking-[0.3em] ${sub}`}>ESTATES AND PROPERTIES</span>
      </span>
    </span>
  );
}
