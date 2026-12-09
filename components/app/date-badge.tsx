import { AlertTriangle, CalendarClock, CalendarX, HelpCircle } from "lucide-react";
import { formatLotDate } from "@/lib/dates";
import { dateTypeLabel } from "@/lib/i18n/tr";
import type { DateStatus } from "@/lib/inventory/status";
import { cn } from "@/lib/utils";

const styles: Record<DateStatus, string> = {
  expired: "bg-destructive/15 text-destructive border-destructive/30",
  soon: "bg-warning/20 text-warning-foreground border-warning/40 dark:text-warning",
  ok: "bg-muted text-foreground border-border",
  none: "bg-muted text-muted-foreground border-dashed border-border",
  opened: "bg-muted text-foreground border-border",
};

export function DateBadge({
  status,
  iso,
  precision,
  dateType,
  daysLeft,
  className,
}: {
  status: DateStatus;
  iso: string | null;
  precision: "day" | "month" | "year" | null;
  dateType: "STT" | "TETT" | "SKT" | "check" | "none";
  daysLeft: number | null;
  className?: string;
}) {
  // Tarih takibi olmayan kalemler (bidon, el feneri…) için rozet gösterme.
  if (status === "none" && dateType === "none") return null;
  const Icon = status === "expired" ? CalendarX : status === "soon" ? AlertTriangle : status === "none" ? HelpCircle : CalendarClock;
  const typeText = dateType === "none" || dateType === "check" ? "" : `${dateTypeLabel[dateType]} `;
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap", styles[status], className)}
      data-status={status}
    >
      <Icon className="size-3.5" aria-hidden />
      {status === "none" ? (
        "Tarih yok"
      ) : (
        <>
          {typeText}
          {formatLotDate(iso, precision)}
          {daysLeft !== null && status !== "ok" ? (
            <span className="opacity-80">· {daysLeft < 0 ? `${-daysLeft} gün geçti` : daysLeft === 0 ? "bugün" : `${daysLeft} gün`}</span>
          ) : null}
        </>
      )}
    </span>
  );
}
