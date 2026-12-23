import { formatMoney } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";

/** Skor geçmişi için küçük çizgi. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const w = 120;
  const h = 32;
  const step = w / (values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - v * h).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn("h-8 w-[120px] text-primary", className)} aria-hidden>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function SpendingBars({ rows, total }: { rows: [string, number][]; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="space-y-2">
      {rows.map(([cat, amount]) => (
        <div key={cat} className="space-y-1">
          <div className="flex justify-between text-sm">
            <span>{cat}</span>
            <span className="tabular-nums">{formatMoney(amount)}</span>
          </div>
          <div className="h-2 rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary/70" style={{ width: `${(amount / max) * 100}%` }} />
          </div>
        </div>
      ))}
      <div className="flex justify-between border-t pt-2 text-sm font-semibold">
        <span>Toplam</span>
        <span className="tabular-nums">{formatMoney(total)}</span>
      </div>
    </div>
  );
}
