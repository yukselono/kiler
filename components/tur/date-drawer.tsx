"use client";

/**
 * Tarih girişi (SPEC §5.5 adım 3; AC-TOUR-01): karttaki tarihe dokun (1) → aya dokun (2) kaydedilir.
 * Yıl önceden seçili gelir; başka yıl bir dokunuş daha (3). Tarih türü tek dokunuşla değişir.
 * Varsayılan "Bu tarihi tüm adetlere uygula"; istenirse N adet farklı tarihli yeni lot olarak ayrılır.
 */
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MonthYearPicker } from "@/components/app/month-year-picker";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { formatLotDate } from "@/lib/dates";
import { dateTypeHelp, dateTypeLabel, formatNumber } from "@/lib/i18n/tr";
import { DATED_TYPES, type DatedType, defaultDateType, quantityStep, roundQty, type TourLot } from "@/lib/offline/view";
import { cn } from "@/lib/utils";
import type { TourActions } from "./use-tour-actions";

export function DateDrawer({
  target,
  today,
  actions,
  onClose,
}: {
  target: TourLot | null;
  today: string;
  actions: TourActions;
  onClose: () => void;
}) {
  return (
    <Drawer open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DrawerContent data-testid="date-drawer">
        {target ? <DateDrawerBody key={target.lot.id} t={target} today={today} actions={actions} onDone={onClose} /> : null}
      </DrawerContent>
    </Drawer>
  );
}

export function DateTypeChips({ value, onChange }: { value: DatedType; onChange: (t: DatedType) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tarih türü">
      {DATED_TYPES.map((dt) => (
        <button
          key={dt}
          type="button"
          role="radio"
          aria-checked={value === dt}
          title={dateTypeHelp[dt]}
          data-testid={`date-type-${dt}`}
          onClick={() => onChange(dt)}
          className={cn(
            "min-h-12 rounded-xl border px-2 text-sm font-semibold",
            value === dt ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
          )}
        >
          {dateTypeLabel[dt]}
        </button>
      ))}
    </div>
  );
}

function DateDrawerBody({ t, today, actions, onDone }: { t: TourLot; today: string; actions: TourActions; onDone: () => void }) {
  const { lot } = t;
  const [dateType, setDateType] = useState<DatedType>(defaultDateType(lot, t.item));
  const [mode, setMode] = useState<"all" | "split">("all");
  const step = quantityStep(lot.unit, t.product, t.item);
  const canSplit = lot.quantity >= 2 * step;
  const [units, setUnits] = useState(step);
  const maxUnits = roundQty(lot.quantity - step);
  const [saving, setSaving] = useState(false);

  async function changeType(next: DatedType) {
    setDateType(next);
    // Tarihi olan lotta tür değişikliği hemen kaydedilir (tek dokunuş).
    if (mode === "all" && lot.expiresOn && next !== lot.dateType) {
      await actions.setDateType(lot.id, next);
      toast.success(`Tarih türü: ${dateTypeLabel[next]}`);
    }
  }

  async function save(v: { iso: string; precision: "day" | "month" | "year" }) {
    if (saving) return;
    setSaving(true);
    const date = { dateType, expiresOn: v.iso, datePrecision: v.precision };
    const ok = mode === "all" ? await actions.setDate(lot.id, date) : await actions.splitDate(lot.id, units, date);
    setSaving(false);
    if (!ok) return;
    toast.success(
      mode === "all"
        ? `Tarih kaydedildi: ${dateTypeLabel[dateType]} ${formatLotDate(v.iso, v.precision)}`
        : `${formatNumber(units, 2)} ${lot.unit} ayrı lot olarak kaydedildi: ${formatLotDate(v.iso, v.precision)}`,
    );
    onDone();
  }

  return (
    <>
      <DrawerHeader className="text-left">
        <DrawerTitle className="text-lg">{t.title}</DrawerTitle>
        <DrawerDescription>
          {formatNumber(lot.quantity, 2)} {lot.unit} · Ambalajdaki ayı seçin; aya dokununca kaydedilir.
        </DrawerDescription>
      </DrawerHeader>
      <div className="space-y-4 overflow-y-auto px-4 pb-8">
        <DateTypeChips value={dateType} onChange={(v) => void changeType(v)} />

        {canSplit ? (
          <div className="space-y-2" role="radiogroup" aria-label="Tarih hangi adetlere uygulanacak">
            <button
              type="button"
              role="radio"
              aria-checked={mode === "all"}
              onClick={() => setMode("all")}
              data-testid="date-apply-all"
              className={cn(
                "flex min-h-12 w-full items-center rounded-xl border px-3 text-left text-sm font-medium",
                mode === "all" ? "border-primary bg-primary/10" : "bg-background hover:bg-muted",
              )}
            >
              Bu tarihi tüm adetlere uygula ({formatNumber(lot.quantity, 2)} {lot.unit})
            </button>
            <div
              className={cn(
                "flex min-h-12 w-full flex-wrap items-center gap-2 rounded-xl border px-3 py-1.5 text-sm",
                mode === "split" ? "border-primary bg-primary/10" : "bg-background",
              )}
            >
              <button
                type="button"
                role="radio"
                aria-checked={mode === "split"}
                onClick={() => setMode("split")}
                data-testid="date-split"
                className="min-h-10 flex-1 text-left font-medium"
              >
                Bir kısmı farklı tarihli: ayrı lot yap
              </button>
              {mode === "split" ? (
                <div className="flex items-center gap-1" role="group" aria-label="Ayrılacak miktar">
                  <button
                    type="button"
                    aria-label="Azalt"
                    onClick={() => setUnits((u) => Math.max(step, roundQty(u - step)))}
                    className="flex size-11 items-center justify-center rounded-lg border bg-background"
                  >
                    <Minus className="size-4" aria-hidden />
                  </button>
                  <output className="min-w-14 text-center font-semibold tabular-nums" data-testid="split-units">
                    {formatNumber(units, 2)} {lot.unit}
                  </output>
                  <button
                    type="button"
                    aria-label="Artır"
                    onClick={() => setUnits((u) => Math.min(maxUnits, roundQty(u + step)))}
                    className="flex size-11 items-center justify-center rounded-lg border bg-background"
                  >
                    <Plus className="size-4" aria-hidden />
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        <MonthYearPicker
          value={mode === "all" && lot.expiresOn ? { iso: lot.expiresOn, precision: lot.datePrecision ?? "day" } : null}
          today={today}
          onSelect={(v) => void save(v)}
        />
      </div>
    </>
  );
}
