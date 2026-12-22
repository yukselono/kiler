"use client";

import { CalendarPlus, Check, CloudOff, Minus, MoreHorizontal, Plus } from "lucide-react";
import { DateBadge } from "@/components/app/date-badge";
import { formatNumber, lotStatusLabel } from "@/lib/i18n/tr";
import { dateStatus, daysLeft, needsDate } from "@/lib/inventory/status";
import { lotMissingDate, quantityStep, type TourLot } from "@/lib/offline/view";
import { cn } from "@/lib/utils";

export function LotCard({
  t,
  today,
  verified,
  pending,
  canEdit,
  onDate,
  onMore,
  onVerify,
  onAdjust,
}: {
  t: TourLot;
  today: string;
  verified: boolean;
  pending: boolean;
  canEdit: boolean;
  onDate: () => void;
  onMore: () => void;
  onVerify: () => void;
  onAdjust: (delta: number) => void;
}) {
  const { lot, item, product } = t;
  const missing = lotMissingDate(lot, item);
  const showsDate = !!lot.expiresOn || needsDate(lot.dateType, item?.dateTypeDefault ?? "none");
  const step = quantityStep(lot.unit, product, item);
  const status = dateStatus(lot, today);

  return (
    <article
      data-testid="lot-card"
      data-lot-id={lot.id}
      aria-label={t.title}
      className={cn(
        "rounded-2xl border bg-card p-4 text-card-foreground shadow-xs transition-colors",
        verified && "border-success/60 bg-success/5",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg leading-tight font-semibold break-words">{t.title}</h3>
          {t.subtitle ? <p className="mt-0.5 text-sm text-muted-foreground">{t.subtitle}</p> : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {verified ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-success/15 px-2 py-0.5 text-xs font-medium text-success" data-testid="lot-verified">
              <Check className="size-3.5" aria-hidden />
              Doğrulandı
            </span>
          ) : null}
          {pending ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title="Bu değişiklik henüz sunucuya gönderilmedi">
              <CloudOff className="size-3.5" aria-hidden />
              Eşitlenmedi
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {lot.needsCheck ? (
          <span className="rounded-md border border-warning/50 bg-warning/20 px-2 py-0.5 text-xs font-semibold text-warning-foreground dark:text-warning" data-testid="badge-needs-check">
            Kontrol et
          </span>
        ) : null}
        {lot.status !== "active" ? (
          <span className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground">{lotStatusLabel[lot.status]}</span>
        ) : null}
      </div>

      {/* Tarih rozeti sığmazsa alt satıra iner; miktar düğmelerinin üstüne binmez. */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Miktar">
          <button
            type="button"
            onClick={() => onAdjust(-step)}
            disabled={!canEdit}
            aria-label={`Miktarı azalt (${formatNumber(step, 2)} ${lot.unit})`}
            data-testid="qty-minus"
            className="flex size-12 items-center justify-center rounded-xl border bg-background text-foreground hover:bg-muted active:scale-95 disabled:opacity-40"
          >
            <Minus className="size-5" aria-hidden />
          </button>
          <output className="min-w-16 px-1 text-center text-lg font-semibold tabular-nums" data-testid="qty-value" aria-live="polite">
            {formatNumber(lot.quantity, 2)}
            <span className="ml-1 text-sm font-normal text-muted-foreground">{lot.unit}</span>
          </output>
          <button
            type="button"
            onClick={() => onAdjust(step)}
            disabled={!canEdit}
            aria-label={`Miktarı artır (${formatNumber(step, 2)} ${lot.unit})`}
            data-testid="qty-plus"
            className="flex size-12 items-center justify-center rounded-xl border bg-background text-foreground hover:bg-muted active:scale-95 disabled:opacity-40"
          >
            <Plus className="size-5" aria-hidden />
          </button>
        </div>

        {showsDate ? (
          <button
            type="button"
            onClick={onDate}
            disabled={!canEdit}
            data-testid="lot-date-button"
            aria-label={missing ? "Tarih gir" : "Tarihi değiştir"}
            className={cn(
              "-mx-2 ml-auto flex min-h-12 max-w-full items-center justify-end gap-1.5 rounded-xl px-2 text-right hover:bg-muted disabled:opacity-70",
              missing && "border border-dashed",
            )}
          >
            {missing ? (
              <>
                <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground" data-testid="badge-no-date">
                  Tarih yok
                </span>
                <CalendarPlus className="size-5 text-primary" aria-hidden />
              </>
            ) : (
              <DateBadge
                status={status}
                iso={lot.expiresOn}
                precision={lot.datePrecision}
                dateType={lot.dateType}
                daysLeft={daysLeft(lot, today)}
                className="py-1 text-sm"
              />
            )}
          </button>
        ) : null}
      </div>

      {canEdit ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onVerify}
            data-testid="verify-button"
            className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-success/50 bg-success/10 text-base font-semibold text-success hover:bg-success/20 active:scale-[0.99]"
          >
            <Check className="size-5" aria-hidden />
            Doğru
          </button>
          <button
            type="button"
            onClick={onMore}
            aria-label="Diğer işlemler: hepsi tüketildi, başka yere taşındı, burada değil"
            data-testid="lot-more-button"
            className="flex min-h-12 min-w-14 items-center justify-center rounded-xl border bg-background hover:bg-muted"
          >
            <MoreHorizontal className="size-5" aria-hidden />
          </button>
        </div>
      ) : null}
    </article>
  );
}
