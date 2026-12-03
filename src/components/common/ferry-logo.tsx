import { cn } from "@/lib/utils";

export function FerryMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-6 shrink-0", className)} aria-hidden="true">
      <defs>
        <linearGradient id="ferry-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14b8a6" />
          <stop offset="1" stopColor="#0f766e" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#ferry-g)" />
      <path d="M11 10.5h8.5m-2.6-2.6 2.6 2.6-2.6 2.6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6.5 15.5h19l-3.2 5.5H9.7z" fill="#fff" />
      <path
        d="M5.5 25.2c1.7-1.4 3.4-1.4 5.1 0s3.4 1.4 5.1 0 3.4-1.4 5.1 0 3.4 1.4 5.1 0"
        fill="none"
        stroke="#ccfbf1"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FerryLogo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 font-semibold tracking-tight", className)}>
      <FerryMark />
      <span>Ferry</span>
    </span>
  );
}
