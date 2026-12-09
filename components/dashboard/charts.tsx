import { MONTHS_SHORT_TR } from "@/lib/dates";
import { formatMoney } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";

/** Kritik sütunun işareti: renge ek olarak çizgili desen ve üstte "!" (yalnızca renkle ayırt edilmesin). */
function CriticalMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex size-3.5 items-center justify-center rounded-full bg-foreground text-[9px] font-bold leading-none text-background", className)}
    >
      !
    </span>
  );
}

/** Önümüzdeki 12 ay: her ay kaç lotun tarihi doluyor (SPEC §5.13). */
export function ExpiryTimeline({ months }: { months: { key: string; count: number; critical: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.count));
  const total = months.reduce((s, m) => s + m.count, 0);
  const anyCritical = months.some((m) => m.critical > 0);
  return (
    <figure className="space-y-2" aria-label={`Önümüzdeki 12 ayda tarihi dolacak ${total} lot`}>
      {/* Ekran okuyucular için aylık döküm; görsel sütunlar gizlenir. */}
      <ul className="sr-only">
        {months.map((m) => {
          const [, mo] = m.key.split("-").map(Number);
          return (
            <li key={m.key}>
              {MONTHS_SHORT_TR[mo - 1]}: {m.count} lot{m.critical ? `, ${m.critical} kritik kalem` : ""}
            </li>
          );
        })}
      </ul>
      <div className="flex h-32 items-end gap-1" aria-hidden>
        {months.map((m) => {
          const [, mo] = m.key.split("-").map(Number);
          const critical = m.critical > 0 && m.count > 0;
          return (
            <div
              key={m.key}
              className="flex h-full flex-1 flex-col items-center justify-end gap-1"
              title={`${MONTHS_SHORT_TR[mo - 1]}: ${m.count} lot${m.critical ? `, ${m.critical} kritik` : ""}`}
            >
              {critical ? <CriticalMark /> : null}
              <span className="text-[10px] tabular-nums text-muted-foreground">{m.count || ""}</span>
              <div
                className={cn("w-full rounded-t-sm", critical ? "kiler-stripes bg-warning" : "bg-primary/70", m.count === 0 && "bg-muted")}
                style={{ height: `${m.count ? Math.max(6, (m.count / max) * 100) : 3}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-1" aria-hidden>
        {months.map((m) => {
          const [, mo] = m.key.split("-").map(Number);
          return (
            <span key={m.key} className="flex-1 text-center text-[10px] text-muted-foreground">
              {MONTHS_SHORT_TR[mo - 1]}
            </span>
          );
        })}
      </div>
      <figcaption className="space-y-1 text-xs text-muted-foreground">
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-hidden>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-primary/70" /> Lot sayısı
          </span>
          {anyCritical ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="kiler-stripes size-3 rounded-sm bg-warning" />
              <CriticalMark /> Kritik kalem var
            </span>
          ) : null}
        </span>
        {anyCritical ? <span className="block">Çizgili ve “!” işaretli sütunlarda tarihi dolacak kritik kalem var.</span> : null}
      </figcaption>
    </figure>
  );
}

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
