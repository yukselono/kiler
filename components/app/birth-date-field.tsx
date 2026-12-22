"use client";

import { daysInMonth, isoDate, isValidIso, MONTHS_LONG_TR, parseIso } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { NativeSelect } from "./form";

/**
 * Doğum tarihi: ay + yıl (bebeklerde gün de). Asgari veri ilkesi: yetişkinde gün istenmez.
 * Değer: { iso, precision } — ay hassasiyetinde ayın 1'i saklanır.
 */
export function BirthDateField({
  value,
  precision,
  withDay,
  onChange,
  today,
  idPrefix,
}: {
  value: string;
  precision: "day" | "month" | "year";
  withDay: boolean;
  onChange: (iso: string, precision: "day" | "month") => void;
  today: string;
  idPrefix: string;
}) {
  const { y: ty } = parseIso(today);
  const cur = isValidIso(value) ? parseIso(value) : { y: ty - 30, m: 1, d: 1 };
  const years = Array.from({ length: 105 }, (_, i) => ty - i);
  const maxDay = daysInMonth(cur.y, cur.m);

  function emit(y: number, m: number, d: number | null) {
    if (withDay && d) {
      onChange(isoDate(y, m, Math.min(d, daysInMonth(y, m))), "day");
    } else {
      onChange(isoDate(y, m, 1), "month");
    }
  }

  return (
    <div className={cn("grid grid-cols-[1fr_1.4fr_1.2fr] gap-2", !withDay && "in-data-settings:grid-cols-[1.4fr_1.2fr]")}>
      {withDay ? (
        <NativeSelect
          id={`${idPrefix}-day`}
          aria-label="Gün"
          value={precision === "day" ? String(cur.d) : ""}
          onChange={(e) => emit(cur.y, cur.m, e.target.value ? Number(e.target.value) : null)}
          placeholder="Gün"
          options={Array.from({ length: maxDay }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
        />
      ) : (
        <div className="flex items-center text-xs text-muted-foreground in-data-settings:hidden">Gün gerekmez</div>
      )}
      <NativeSelect
        id={`${idPrefix}-month`}
        aria-label="Ay"
        value={String(cur.m)}
        onChange={(e) => emit(cur.y, Number(e.target.value), precision === "day" ? cur.d : null)}
        options={MONTHS_LONG_TR.map((m, i) => ({ value: String(i + 1), label: m }))}
      />
      <NativeSelect
        id={`${idPrefix}-year`}
        aria-label="Yıl"
        value={String(cur.y)}
        onChange={(e) => emit(Number(e.target.value), cur.m, precision === "day" ? cur.d : null)}
        options={years.map((y) => ({ value: String(y), label: String(y) }))}
      />
    </div>
  );
}
