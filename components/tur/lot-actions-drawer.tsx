"use client";

/**
 * Lot için seyrek işlemler (SPEC §5.5 adım 4): "Hepsi tüketildi", "Başka yere taşındı" (konum seç),
 * "Burada değil" (konumu boşalt + "kontrol et"), miktarı elle yazma.
 */
import { ArrowLeft, CalendarDays, MapPin, MapPinOff, PackageCheck, Pencil } from "lucide-react";
import { useState } from "react";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { formatNumber } from "@/lib/i18n/tr";
import type { OfflineLocation } from "@/lib/offline/db";
import type { TourLot } from "@/lib/offline/view";
import type { TourActions } from "./use-tour-actions";

type Step = "menu" | "move" | "quantity";

export function LotActionsDrawer({
  target,
  locations,
  actions,
  onDate,
  onClose,
}: {
  target: TourLot | null;
  locations: OfflineLocation[];
  actions: TourActions;
  onDate: (t: TourLot) => void;
  onClose: () => void;
}) {
  return (
    <Drawer open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DrawerContent data-testid="lot-actions-drawer">
        {target ? (
          <Body key={target.lot.id} t={target} locations={locations} actions={actions} onDate={onDate} onClose={onClose} />
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

const bigButton =
  "flex min-h-14 w-full items-center gap-3 rounded-xl border bg-background px-4 text-left text-base font-medium hover:bg-muted active:scale-[0.99]";

function Body({
  t,
  locations,
  actions,
  onDate,
  onClose,
}: {
  t: TourLot;
  locations: OfflineLocation[];
  actions: TourActions;
  onDate: (t: TourLot) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>("menu");
  const [qty, setQty] = useState(String(t.lot.quantity).replace(".", ","));
  const others = locations.filter((l) => l.id !== t.lot.locationId);
  const parsedQty = Number(qty.replace(/\s/g, "").replace(",", "."));

  return (
    <>
      <DrawerHeader className="text-left">
        <DrawerTitle className="text-lg">{t.title}</DrawerTitle>
        <DrawerDescription>
          {formatNumber(t.lot.quantity, 2)} {t.lot.unit}
          {step === "move" ? " · Nereye taşındı?" : step === "quantity" ? " · Şu anki miktarı yazın" : ""}
        </DrawerDescription>
      </DrawerHeader>
      <div className="space-y-2 overflow-y-auto px-4 pb-8">
        {step === "menu" ? (
          <>
            <button
              type="button"
              className={bigButton}
              data-testid="action-consumed"
              onClick={() => {
                onClose();
                void actions.consumeAll(t.lot.id, t.title);
              }}
            >
              <PackageCheck className="size-5 text-success" aria-hidden />
              Hepsi tüketildi
            </button>
            <button type="button" className={bigButton} data-testid="action-move" onClick={() => setStep("move")} disabled={others.length === 0}>
              <MapPin className="size-5 text-primary" aria-hidden />
              Başka yere taşındı
            </button>
            <button
              type="button"
              className={bigButton}
              data-testid="action-not-here"
              onClick={() => {
                onClose();
                void actions.notHere(t.lot.id, t.title);
              }}
            >
              <MapPinOff className="size-5 text-warning-foreground dark:text-warning" aria-hidden />
              Burada değil
            </button>
            <button type="button" className={bigButton} onClick={() => setStep("quantity")}>
              <Pencil className="size-5 text-muted-foreground" aria-hidden />
              Miktarı yaz
            </button>
            <button
              type="button"
              className={bigButton}
              onClick={() => {
                onClose();
                onDate(t);
              }}
            >
              <CalendarDays className="size-5 text-muted-foreground" aria-hidden />
              Tarihi değiştir
            </button>
          </>
        ) : null}

        {step === "move" ? (
          <>
            <button type="button" onClick={() => setStep("menu")} className="mb-1 inline-flex min-h-11 items-center gap-1.5 text-sm text-primary">
              <ArrowLeft className="size-4" aria-hidden /> Geri
            </button>
            {others.map((l) => (
              <button
                key={l.id}
                type="button"
                className={bigButton}
                data-testid="move-target"
                onClick={() => {
                  onClose();
                  void actions.moveTo(t.lot.id, t.title, { id: l.id, name: l.name });
                }}
              >
                <MapPin className="size-5 text-muted-foreground" aria-hidden />
                {l.name}
              </button>
            ))}
          </>
        ) : null}

        {step === "quantity" ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!(parsedQty > 0)) return;
              onClose();
              void actions.setQuantity(t.lot.id, parsedQty);
            }}
          >
            <button type="button" onClick={() => setStep("menu")} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary">
              <ArrowLeft className="size-4" aria-hidden /> Geri
            </button>
            <label className="block text-sm font-medium" htmlFor="tour-qty">
              Miktar ({t.lot.unit})
            </label>
            <input
              id="tour-qty"
              inputMode="decimal"
              autoFocus
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="h-12 w-full rounded-xl border bg-background px-3 text-lg tabular-nums"
            />
            {!(parsedQty > 0) ? <p className="text-sm text-destructive">Sıfırdan büyük bir sayı yazın. Bittiyse “Hepsi tüketildi”yi seçin.</p> : null}
            <button
              type="submit"
              disabled={!(parsedQty > 0)}
              className="flex min-h-12 w-full items-center justify-center rounded-xl bg-primary text-base font-semibold text-primary-foreground disabled:opacity-50"
            >
              Kaydet
            </button>
          </form>
        ) : null}
      </div>
    </>
  );
}
