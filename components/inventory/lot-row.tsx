import { LotRowItem, LotRowShell } from "@/components/inventory/bulk-select";
import { formatLotDate } from "@/lib/dates";
import { dateTypeLabel, formatQuantity, lotStatusLabel } from "@/lib/i18n/tr";
import { type DateStatus, remainingText } from "@/lib/inventory/status";
import type { InventoryRow } from "@/lib/services/inventory";
import { cn } from "@/lib/utils";

/** Geniş ekranda satır ve sütun başlığı aynı ızgarayı kullanır: ürün · miktar · konum · kalan · tarih */
const columns = "lg:grid lg:grid-cols-[minmax(0,1fr)_6.5rem_12rem_7rem_9.5rem] lg:items-center lg:gap-6";

const remainingStyle: Record<DateStatus, string> = {
  expired: "bg-destructive/10 text-destructive",
  soon: "bg-warning/20 text-warning-foreground dark:text-warning",
  ok: "",
  opened: "",
  none: "text-muted-foreground",
};

/** Sütun başlıkları; telefonda yok (satırın kendisi yeterli). */
export function LotTableHead() {
  return (
    <div className={cn("hidden px-6 pb-2 text-sm text-muted-foreground", columns)} aria-hidden>
      <span>Ürün</span>
      <span className="text-right">Miktar</span>
      <span>Konum</span>
      <span className="text-right">Kalan</span>
      <span className="text-right">Son tarih</span>
    </div>
  );
}

/** Lot satırı: solda ad ve yer, sağda kalan süre. Satırlar `LotList` içinde ince çizgiyle ayrılır. */
export function LotRow({ row, writable }: { row: InventoryRow; writable: boolean }) {
  const l = row.lot;
  const quantity = formatQuantity(l.quantity, l.unit);
  const place = row.location?.name ?? "Konum yok";
  // Tarih takibi olmayan kalemlerde (bidon, el feneri…) sağ sütun boş kalır
  const tracked = row.dateStatus !== "none" || l.dateType !== "none";
  const type = l.dateType === "none" || l.dateType === "check" ? "" : `${dateTypeLabel[l.dateType]} `;
  const flags = [l.status !== "active" ? lotStatusLabel[l.status] : null, l.needsCheck ? "Kontrol et" : null].filter(Boolean).join(" · ");
  return (
    <LotRowItem lotId={l.id} title={row.title} status={l.status === "opened" || l.status === "in_bag" ? l.status : "active"} amount={quantity} disabled={!writable}>
      <LotRowShell
        id={l.id}
        label={`${row.title}, ${quantity}`}
        className="flex min-h-16 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted focus-visible:-outline-offset-2 lg:min-h-14 lg:px-6"
      >
        <span className={cn("flex min-w-0 flex-1 items-center justify-between gap-3", columns)}>
          <span className="min-w-0">
            <span className="block leading-snug font-medium break-words">{row.title}</span>
            {row.product ? <span className="hidden text-sm text-muted-foreground lg:block">{row.item.name}</span> : null}
            <span className="block text-sm text-muted-foreground group-data-selecting/lot:truncate lg:hidden">
              {quantity} · {place}
            </span>
            {flags ? <span className="block text-sm font-medium">{flags}</span> : null}
          </span>
          <span className="hidden text-right tabular-nums lg:block">{quantity}</span>
          <span className="hidden min-w-0 break-words lg:block">{place}</span>
          {tracked ? (
            <span className="shrink-0 text-right whitespace-nowrap lg:contents" data-status={row.dateStatus}>
              <span className="block lg:text-right">
                {/* Yaklaşan ve geçen tarih yalnızca renkle değil zeminle de ayrılır; sağ kenar metinle hizalı kalır */}
                <span
                  className={cn(
                    "font-medium tabular-nums",
                    remainingStyle[row.dateStatus],
                    (row.dateStatus === "soon" || row.dateStatus === "expired") && "-mr-2 rounded-full px-2 py-0.5",
                  )}
                >
                  {row.daysLeft === null ? "Tarih yok" : remainingText(row.daysLeft)}
                </span>
              </span>
              <span className="block text-sm group-data-selecting/lot:max-lg:hidden text-muted-foreground lg:text-right">
                {row.effectiveExpiry ? `${type}${formatLotDate(row.effectiveExpiry, l.status === "opened" ? "day" : l.datePrecision)}` : ""}
              </span>
            </span>
          ) : null}
        </span>
      </LotRowShell>
    </LotRowItem>
  );
}

export function LotList({ rows, writable }: { rows: InventoryRow[]; writable: boolean }) {
  return (
    <ul className="divide-y overflow-hidden rounded-[1.375rem] bg-card dark:border">
      {rows.map((r) => (
        <LotRow key={r.lot.id} row={r} writable={writable} />
      ))}
    </ul>
  );
}
