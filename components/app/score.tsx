import { cn } from "@/lib/utils";

function tone(v: number) {
  if (v >= 0.8) return "text-success";
  if (v >= 0.5) return "text-warning";
  return "text-destructive";
}

/** Hazırlık skoru halkası (0..1). */
export function ScoreRing({ value, label, size = 112 }: { value: number; label: string; size?: number }) {
  const pct = Math.round(value * 100);
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <figure className="flex flex-col items-center gap-2" aria-label={`${label}: yüzde ${pct}`}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" className={cn("absolute inset-0 -rotate-90", tone(value))} aria-hidden>
          <circle cx="50" cy="50" r={r} fill="none" strokeWidth="10" className="stroke-foreground/10" />
          {pct > 0 ? (
            <circle
              cx="50"
              cy="50"
              r={r}
              fill="none"
              strokeWidth="10"
              strokeLinecap="round"
              stroke="currentColor"
              className="kiler-score-arc"
              strokeDasharray={`${(c * pct) / 100} ${c}`}
            />
          ) : null}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-2xl font-bold tabular-nums">%{pct}</div>
      </div>
      <figcaption className="text-xs font-medium text-muted-foreground">{label}</figcaption>
    </figure>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cn("h-full rounded-full", value >= 1 ? "bg-success" : value >= 0.5 ? "bg-warning" : "bg-destructive")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
