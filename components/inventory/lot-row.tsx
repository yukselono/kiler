import { ChevronRight, MapPin } from "lucide-react";
import { DateBadge } from "@/components/app/date-badge";
import { LotRowShell } from "@/components/inventory/bulk-select";
import { Badge } from "@/components/ui/badge";
import { formatQuantity, lotStatusLabel } from "@/lib/i18n/tr";
import type { InventoryRow } from "@/lib/services/inventory";

export function LotRow({ row, showLocation = true }: { row: InventoryRow; showLocation?: boolean }) {
  const l = row.lot;
  return (
    <li>
      <LotRowShell
        id={l.id}
        label={`${row.title}, ${formatQuantity(l.quantity, l.unit)}`}
        className="flex min-h-16 items-center gap-3 rounded-xl border bg-card px-3 py-2.5 transition-colors hover:bg-muted/60"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate font-medium">{row.title}</span>
            <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{formatQuantity(l.quantity, l.unit)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <DateBadge
              status={row.dateStatus}
              iso={row.effectiveExpiry}
              precision={l.status === "opened" ? "day" : l.datePrecision}
              dateType={l.dateType}
              daysLeft={row.daysLeft}
            />
            {l.status !== "active" ? <Badge variant="secondary">{lotStatusLabel[l.status]}</Badge> : null}
            {l.needsCheck ? <Badge variant="outline">Kontrol et</Badge> : null}
            {showLocation ? (
              <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                <MapPin className="size-3" aria-hidden />
                {row.location?.name ?? "Konum yok"}
              </span>
            ) : null}
          </div>
          {row.product ? <div className="truncate text-xs text-muted-foreground">{row.item.name}</div> : null}
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </LotRowShell>
    </li>
  );
}
