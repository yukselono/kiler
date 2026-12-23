"use client";

/**
 * Uyarı kartı (pano ve /uyarilar): önem derecesi simge + metinle (yalnızca renkle değil), "Gördüm" ve
 * 1 / 7 / 30 gün erteleme (SPEC §7.2).
 */
import { BellOff, Check, ChevronRight, CloudLightning, type LucideIcon, Snowflake, ThermometerSun } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { acknowledgeAlertAction, type AlertPreviousState, restoreAlertAction, snoozeAlertAction } from "@/app/(app)/pano/actions";
import { useAction } from "@/components/app/use-action";
import { SwipeRow } from "@/components/app/swipe-row";
import { useAlertSwipe } from "@/components/dashboard/use-alert-swipe";
import { SEVERITY_ICON } from "@/components/dashboard/severity-icon";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions/result";
import { formatDateTr } from "@/lib/dates";
import { severityLabel } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";

type Severity = keyof typeof severityLabel;

const tone: Record<Severity, string> = {
  critical: "border-l-destructive",
  high: "border-l-warning",
  medium: "border-l-primary/60",
  low: "border-l-border",
};

const iconTone: Record<Severity, string> = {
  critical: "text-destructive",
  high: "text-warning-foreground dark:text-warning",
  medium: "text-primary",
  low: "text-muted-foreground",
};


export const SNOOZE_DAYS = [1, 7, 30] as const;

export interface AlertItemData {
  id: string;
  title: string;
  message: string | null;
  severity: Severity;
  href: string | null;
  hrefLabel: string | null;
  /** Ertelenmişse bitiş günü (ISO) */
  snoozedUntil?: string | null;
  /** Hava uyarısı türü (başlığın yanında simge) */
  weather?: "frost" | "heat" | "storm" | null;
}

const WEATHER_ICON: Record<NonNullable<AlertItemData["weather"]>, LucideIcon> = {
  frost: Snowflake,
  heat: ThermometerSun,
  storm: CloudLightning,
};

export function SeverityTag({ severity }: { severity: Severity }) {
  const Icon = SEVERITY_ICON[severity];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-semibold", iconTone[severity])}>
      <Icon className="size-4" aria-hidden />
      {severityLabel[severity]}
    </span>
  );
}

export function AlertItem({ a, writable }: { a: AlertItemData; writable: boolean }) {
  const { pending, run } = useAction();
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const swipe = useAlertSwipe(a.id);
  const snoozeId = useId();
  const WeatherIcon = a.weather ? WEATHER_ICON[a.weather] : null;
  /** Kapatma ve erteleme geri alınabilir: uyarı önceki durumuna döner. */
  function act(fn: () => Promise<ActionResult<AlertPreviousState | null>>, ok: string) {
    void run(fn, {
      success: ok,
      onSuccess: () => setSnoozeOpen(false),
      undo: (prev) => (prev ? { action: () => restoreAlertAction(a.id, prev), success: "Geri alındı; uyarı yeniden açık." } : undefined),
    });
  }
  return (
    <SwipeRow {...swipe} disabled={!writable} className="rounded-xl" contentClassName={cn("rounded-xl border border-l-4 p-3", tone[a.severity])} data-testid="alert-item" data-severity={a.severity}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-1.5 font-medium">
          {WeatherIcon ? <WeatherIcon className="mt-0.5 size-4 shrink-0" aria-hidden /> : null}
          {a.title}
        </div>
        <SeverityTag severity={a.severity} />
      </div>
      {a.message ? <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{a.message}</p> : null}
      {a.snoozedUntil ? (
        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
          <BellOff className="size-3.5" aria-hidden /> {formatDateTr(a.snoozedUntil)} tarihine kadar ertelendi
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-1">
        {a.href ? (
          <Button asChild variant="ghost" className="h-11 px-2">
            <Link href={a.href}>
              {a.hrefLabel ?? "Aç"} <ChevronRight />
            </Link>
          </Button>
        ) : null}
        {writable ? (
          <>
            <Button variant="ghost" className="h-11 px-2" disabled={pending} onClick={() => act(() => acknowledgeAlertAction(a.id), "Tamam, kapatıldı.")}>
              <Check /> Gördüm
            </Button>
            <Button
              variant="ghost"
              className="h-11 px-2"
              disabled={pending}
              aria-expanded={snoozeOpen}
              aria-controls={snoozeId}
              onClick={() => setSnoozeOpen((o) => !o)}
            >
              <BellOff /> Ertele
            </Button>
          </>
        ) : null}
      </div>
      {writable && snoozeOpen ? (
        <div id={snoozeId} role="group" aria-label="Erteleme süresi" className="mt-2 flex flex-wrap gap-2">
          {SNOOZE_DAYS.map((d) => (
            <Button
              key={d}
              variant="outline"
              className="h-11 flex-1"
              disabled={pending}
              onClick={() => act(() => snoozeAlertAction(a.id, d), `${d} gün ertelendi.`)}
              data-testid={`snooze-${d}`}
            >
              {d} gün
            </Button>
          ))}
        </div>
      ) : null}
    </SwipeRow>
  );
}
