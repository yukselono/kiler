"use client";

/** Tur başlangıcı: konum seç (büyük düğmeler) ya da etiketi okut (SPEC §5.5 adım 1). */
import { CheckCircle2, ChevronRight, ClipboardList, MapPinOff, PackageMinus, QrCode } from "lucide-react";
import type { OfflineLocation } from "@/lib/offline/db";
import type { LocationStats } from "@/lib/offline/hooks";
import { cn } from "@/lib/utils";

export function LocationPicker({
  locations,
  stats,
  visited,
  unlocated,
  hasActivity,
  onSelect,
  onScan,
  onSummary,
}: {
  locations: OfflineLocation[];
  stats: Map<string | null, LocationStats>;
  visited: ReadonlySet<string>;
  unlocated: number;
  hasActivity: boolean;
  onSelect: (location: OfflineLocation) => void;
  onScan: () => void;
  onSummary: () => void;
}) {
  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onScan}
        data-testid="scan-label-button"
        className="flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl bg-primary px-4 text-lg font-semibold text-primary-foreground shadow-sm active:scale-[0.99]"
      >
        <QrCode className="size-6" aria-hidden />
        Konum etiketini okut
      </button>
      {/* Mutfak "Tüket" modu (çevrimdışı çalışır; düz bağlantı: service worker önbellekteki sayfayı verir) */}
      <a
        href="/tuket"
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border px-4 text-sm font-medium hover:bg-muted"
      >
        <PackageMinus className="size-5" aria-hidden />
        Tüket modu: barkodla stoktan düş
      </a>

      <section aria-labelledby="tur-konumlar">
        <h2 id="tur-konumlar" className="mb-2 text-sm font-semibold text-muted-foreground">
          Ya da konum seçin
        </h2>
        {locations.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
            Henüz konum eklenmemiş. Ayarlar → Konumlar bölümünden dolap, kiler, balkon gibi konumları ekleyin; etiketlerini yazdırıp yapıştırın.
          </p>
        ) : (
          <ul className="space-y-2">
            {locations.map((l) => {
              const s = stats.get(l.id);
              const done = visited.has(l.id);
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(l)}
                    data-testid="location-button"
                    data-location-id={l.id}
                    className={cn(
                      "flex min-h-16 w-full items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-left hover:bg-muted active:scale-[0.99]",
                      done && "border-success/50",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-lg leading-tight font-semibold">{l.name}</span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">
                        {s?.total ? `${s.total} lot` : "Lot yok"}
                        {s?.undated ? ` · ${s.undated} tarihsiz` : ""}
                        {s?.needsCheck ? ` · ${s.needsCheck} kontrol` : ""}
                      </span>
                    </span>
                    {done ? <CheckCircle2 className="size-6 shrink-0 text-success" aria-label="Bu turda bakıldı" /> : null}
                    <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {unlocated > 0 ? (
        <p className="flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
          <MapPinOff className="mt-0.5 size-4 shrink-0" aria-hidden />
          Konumu belirsiz {unlocated} lot var. Bulduğunuz konumda “Konumu belirsiz lotlar” listesinden “Burada” deyin.
        </p>
      ) : null}

      {hasActivity ? (
        <button
          type="button"
          onClick={onSummary}
          data-testid="tour-summary-button"
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border bg-background font-medium hover:bg-muted"
        >
          <ClipboardList className="size-5" aria-hidden />
          Tur özeti ve bitir
        </button>
      ) : null}
    </div>
  );
}
