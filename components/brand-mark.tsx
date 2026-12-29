import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary text-cream shadow-sm",
        className,
      )}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="M5 3v7a3 3 0 0 0 3 3v8" />
        <path d="M8 3v4" />
        <path d="M11 3v4" />
        <path d="M18 3c-1.7 0-3 2.2-3 5s1.3 5 3 5v8" />
      </svg>
    </span>
  );
}
