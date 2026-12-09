"use client";

import { NativeSelect } from "@/components/app/form";
import { daysInMonth, MONTHS_LONG_TR } from "@/lib/dates";

export interface MonthDayValue {
  month: number;
  day: number;
}

const MONTH_OPTIONS = MONTHS_LONG_TR.map((label, i) => ({ value: String(i + 1), label }));

export const formatMonthDayTr = (v: MonthDayValue) => `${v.day} ${MONTHS_LONG_TR[v.month - 1] ?? ""}`;

/** Gün + ay seçici (yıl yok: her yıl tekrar eden tarih). 29 Şubat seçilebilir. */
export function SeasonDateField({
  idPrefix,
  label,
  value,
  onChange,
  defaultValue,
  hint,
  error,
}: {
  idPrefix: string;
  label: string;
  value: MonthDayValue;
  onChange: (next: MonthDayValue) => void;
  defaultValue: MonthDayValue;
  hint?: string;
  error?: string | null;
}) {
  const maxDay = daysInMonth(2024, value.month);
  const dayOptions = Array.from({ length: maxDay }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
  const isDefault = value.month === defaultValue.month && value.day === defaultValue.day;
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-[6rem_1fr] gap-2">
        <NativeSelect
          id={`${idPrefix}-day`}
          aria-label={`${label}: gün`}
          options={dayOptions}
          value={String(Math.min(value.day, maxDay))}
          onChange={(e) => onChange({ ...value, day: Number(e.target.value) })}
        />
        <NativeSelect
          id={`${idPrefix}-month`}
          aria-label={`${label}: ay`}
          options={MONTH_OPTIONS}
          value={String(value.month)}
          onChange={(e) => {
            const month = Number(e.target.value);
            onChange({ month, day: Math.min(value.day, daysInMonth(2024, month)) });
          }}
        />
      </div>
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {hint ? <span>{hint}</span> : null}
        {isDefault ? (
          <span>Varsayılan.</span>
        ) : (
          <button
            type="button"
            className="min-h-11 font-medium text-primary underline-offset-4 hover:underline"
            onClick={() => onChange(defaultValue)}
          >
            Varsayılana dön ({formatMonthDayTr(defaultValue)})
          </button>
        )}
      </p>
      {error ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
