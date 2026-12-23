"use client";

/** Bir konumdaki lotlar (SPEC §5.5 adım 2–5): büyük kartlar, alt kısımda ana düğmeler. */
import { Check, ChevronDown, LayoutList, MapPin, MapPinOff, PackagePlus } from "lucide-react";
import { useState } from "react";
import { useStartParam } from "@/components/app/use-start-param";
import { formatNumber } from "@/lib/i18n/tr";
import type { OfflineCatalogItem, OfflineLocation, TourState } from "@/lib/offline/db";
import { lotMissingDate, type TourLot } from "@/lib/offline/view";
import { AddProduct } from "./add-product";
import { DateDrawer } from "./date-drawer";
import { LotActionsDrawer } from "./lot-actions-drawer";
import { SwipeRow } from "@/components/app/swipe-row";
import { LotCard } from "./lot-card";
import type { TourActions } from "./use-tour-actions";

export function LocationView({
  householdId,
  aiLabel = false,
  location,
  locations,
  lots,
  unlocated,
  catalog,
  tour,
  pendingLotIds,
  today,
  actions,
  onBack,
  onSummary,
}: {
  householdId: string;
  aiLabel?: boolean;
  location: OfflineLocation;
  locations: OfflineLocation[];
  lots: TourLot[];
  unlocated: TourLot[];
  catalog: OfflineCatalogItem[];
  tour: TourState | null;
  pendingLotIds: ReadonlySet<string>;
  today: string;
  actions: TourActions;
  onBack: () => void;
  onSummary: () => void;
}) {
  const [dateTarget, setDateTarget] = useState<string | null>(null);
  const [moreTarget, setMoreTarget] = useState<string | null>(null);
  const [adding, setAdding] = useState<"scan" | "photo" | null>(null);
  const [showUnlocated, setShowUnlocated] = useState(false);
  // Panodaki "+" menüsü: /tur/{konum}?ekle=foto|barkod
  useStartParam("ekle", (mode) => {
    if (actions.canEdit) setAdding(mode === "foto" && aiLabel ? "photo" : "scan");
  });
  const verified = new Set(tour?.verifiedLotIds ?? []);
  const undated = lots.filter((t) => lotMissingDate(t.lot, t.item)).length;
  const byId = (id: string | null) => (id ? (lots.find((t) => t.lot.id === id) ?? null) : null);

  return (
    <div className="space-y-4" data-testid="location-view" data-location-id={location.id}>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin className="size-4" aria-hidden /> Konum
          </p>
          <h2 className="text-2xl leading-tight font-semibold break-words" data-testid="location-name">
            {location.name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {lots.length} lot{undated ? ` · ${undated} tarihsiz` : ""} · {lots.filter((t) => verified.has(t.lot.id)).length} doğrulandı
          </p>
        </div>
      </div>

      {lots.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          Bu konumda kayıtlı lot yok. Buradaki ürünleri “Ürün ekle” ile ekleyin.
        </p>
      ) : (
        <ul className="space-y-3">
          {lots.map((t) => (
            <SwipeRow
              key={t.lot.id}
              className="rounded-2xl"
              contentClassName="rounded-2xl"
              disabled={!actions.canEdit}
              right={{ label: "Doğru", icon: Check, stays: true, run: () => actions.verify(t.lot.id).then(() => true) }}
              left={{ label: "Burada değil", icon: MapPinOff, run: () => actions.notHere(t.lot.id, t.title).then(() => true) }}
            >
              <LotCard
                t={t}
                today={today}
                verified={verified.has(t.lot.id)}
                pending={pendingLotIds.has(t.lot.id)}
                canEdit={actions.canEdit}
                onDate={() => setDateTarget(t.lot.id)}
                onMore={() => setMoreTarget(t.lot.id)}
                onVerify={() => void actions.verify(t.lot.id)}
                onAdjust={(delta) => void actions.adjustQuantity(t.lot.id, delta)}
              />
            </SwipeRow>
          ))}
        </ul>
      )}

      {unlocated.length > 0 && actions.canEdit ? (
        <section className="rounded-2xl border">
          <button
            type="button"
            onClick={() => setShowUnlocated((v) => !v)}
            aria-expanded={showUnlocated}
            className="flex min-h-12 w-full items-center justify-between gap-2 px-4 text-left text-sm font-medium"
          >
            Konumu belirsiz lotlar ({unlocated.length})
            <ChevronDown className={`size-5 transition-transform ${showUnlocated ? "rotate-180" : ""}`} aria-hidden />
          </button>
          {showUnlocated ? (
            <ul className="divide-y border-t">
              {unlocated.map((t) => (
                <li key={t.lot.id} className="flex items-center gap-3 px-4 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{t.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatNumber(t.lot.quantity, 2)} {t.lot.unit}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void actions.claimHere(t.lot.id, location.id)}
                    className="min-h-12 shrink-0 rounded-xl border px-4 text-sm font-semibold hover:bg-muted"
                  >
                    Burada
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <div className="no-print kiler-above-nav sticky z-30 -mx-4 flex gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        {actions.canEdit ? (
          <button
            type="button"
            onClick={() => setAdding("scan")}
            data-testid="add-product-button"
            className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground active:scale-[0.99]"
          >
            <PackagePlus className="size-5" aria-hidden />
            Ürün ekle
          </button>
        ) : null}
        <button
          type="button"
          onClick={onBack}
          data-testid="back-to-locations"
          className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border bg-background text-base font-medium hover:bg-muted"
        >
          <LayoutList className="size-5" aria-hidden />
          Konumlar
        </button>
        <button
          type="button"
          onClick={onSummary}
          className="flex min-h-12 items-center justify-center rounded-xl border bg-background px-4 text-base font-medium hover:bg-muted"
        >
          Özet
        </button>
      </div>

      <DateDrawer target={byId(dateTarget)} today={today} actions={actions} onClose={() => setDateTarget(null)} />
      <LotActionsDrawer
        target={byId(moreTarget)}
        locations={locations}
        actions={actions}
        onDate={(t) => setDateTarget(t.lot.id)}
        onClose={() => setMoreTarget(null)}
      />
      {adding ? (
        <AddProduct
          householdId={householdId}
          aiLabel={aiLabel}
          start={adding}
          location={location}
          catalog={catalog}
          lotsHere={lots}
          today={today}
          actions={actions}
          onClose={() => setAdding(null)}
        />
      ) : null}
    </div>
  );
}
