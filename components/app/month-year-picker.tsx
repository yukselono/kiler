"use client";

/**
 * Ay/yıl tarih seçici (SPEC §5.5): çoğu ambalajda gün yazmaz. Yıl önceden seçili gelir;
 * bir aya dokunmak tarihi o ayın son günü olarak hemen kaydeder (hassasiyet: ay).
 * İstenirse gün de seçilebilir.
 */
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { daysInMonth, endOfMonthIso, isoDate, isValidIso, MONTHS_SHORT_TR, parseIso } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type DateValue = { iso: string; precision: "day" | "month" | "year" } | null;

export function MonthYearPicker({
  value,
  today,
  onSelect,
  yearsBack = 2,
  yearsAhead = 8,
}: {
  value: DateValue;
  today: string;
  onSelect: (v: { iso: string; precision: "day" | "month" | "year" }) => void;
  yearsBack?: number;
  yearsAhead?: number;
}) {
  const t = parseIso(today);
  const cur = value && isValidIso(value.iso) ? parseIso(value.iso) : null;
  const [year, setYear] = useState<number>(cur?.y ?? t.y + 1);
  const [month, setMonth] = useState<number | null>(cur?.m ?? null);
  const [withDay, setWithDay] = useState(value?.precision === "day");
  const years = Array.from({ length: yearsBack + yearsAhead + 1 }, (_, i) => t.y - yearsBack + i);

  return (
    <div className="space-y-4" data-testid="month-year-picker">
      <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Yıl">
        {years.map((y) => (
          <button
            key={y}
            type="button"
            role="radio"
            aria-checked={y === year}
            onClick={() => setYear(y)}
            className={cn(
              "min-h-12 min-w-16 snap-start rounded-xl border px-3 text-base font-semibold tabular-nums",
              y === year ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
              y < t.y && "text-muted-foreground",
            )}
          >
            {y}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Ay">
        {MONTHS_SHORT_TR.map((label, i) => {
          const m = i + 1;
          const selected = cur?.y === year && cur?.m === m;
          const past = isoDate(year, m, daysInMonth(year, m)) < today;
          return (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`month-${m}`}
              onClick={() => {
                setMonth(m);
                if (!withDay) onSelect({ iso: endOfMonthIso(year, m), precision: "month" });
              }}
              className={cn(
                "min-h-14 rounded-xl border text-base font-medium",
                selected || (withDay && month === m)
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-background hover:bg-muted",
                past && !selected && "border-dashed text-muted-foreground",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      {withDay && month ? (
        <div className="grid grid-cols-7 gap-1.5" role="radiogroup" aria-label="Gün">
          {Array.from({ length: daysInMonth(year, month) }, (_, i) => i + 1).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={cur?.d === d && cur?.m === month && cur?.y === year}
              onClick={() => onSelect({ iso: isoDate(year, month, d), precision: "day" })}
              className="min-h-11 rounded-lg border text-sm tabular-nums hover:bg-muted"
            >
              {d}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setWithDay((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm text-primary hover:bg-muted"
        >
          <CalendarDays className="size-4" aria-hidden />
          {withDay ? "Yalnızca ay/yıl" : "Gün de gir"}
        </button>
        <button
          type="button"
          onClick={() => onSelect({ iso: isoDate(year, 12, 31), precision: "year" })}
          className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-muted-foreground hover:bg-muted"
        >
          Yalnızca yıl ({year})
        </button>
      </div>
    </div>
  );
}
