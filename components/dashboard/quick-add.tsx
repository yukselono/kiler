"use client";

/**
 * Panonun sağ üstündeki "+" düğmesi: "Ne yapmak istiyorsunuz?" penceresi. Her seçenek ilgili sayfayı, ekleme formu
 * açık halde getirir (adresteki tek seferlik parametre: components/app/use-start-param.ts). Fotoğraf ve barkod tur
 * ekranındaki ürün ekleme akışını kullanır; orada lot bir konuma yazıldığı için önce konum sorulur.
 */
import { ArrowLeft, ChevronRight, MapPin, Plus } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { KilerIcon, type KilerIconName } from "@/components/app/kiler-icon";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

type ScanMode = "foto" | "barkod";

const tileClass =
  "flex min-h-28 w-full flex-col items-center justify-center gap-2 rounded-2xl border bg-card px-2 py-3 text-center text-sm font-medium transition-colors hover:bg-muted active:scale-[0.98]";
const rowClass = "flex min-h-16 w-full items-center gap-3 rounded-2xl border bg-card px-3 py-2.5 text-left transition-colors hover:bg-muted active:scale-[0.99]";

export function QuickAdd({ locations, aiLabel }: { locations: { id: string; name: string }[]; aiLabel: boolean }) {
  const [open, setOpen] = useState(false);
  const [scan, setScan] = useState<ScanMode | null>(null);

  // Sayfa gizlenince (Activity) pencere kapanır: panoya dönünce açık kalmasın.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setScan(null);
    },
    [],
  );

  const close = () => setOpen(false);
  const scanHref = (mode: ScanMode, locationId: string) => `/tur/${locationId}?ekle=${mode}`;

  /** Tek konum varsa sorulmaz; hiç yoksa tur sayfası konum eklemeyi anlatır. */
  const scanTile = (mode: ScanMode, icon: KilerIconName, label: string) => {
    const content = (
      <>
        <KilerIcon name={icon} className="size-11" />
        {label}
      </>
    );
    return locations.length > 1 ? (
      <button type="button" className={tileClass} onClick={() => setScan(mode)} data-testid={`quick-${mode}`}>
        {content}
      </button>
    ) : (
      <Link href={locations[0] ? scanHref(mode, locations[0].id) : "/tur"} className={tileClass} onClick={close} data-testid={`quick-${mode}`}>
        {content}
      </Link>
    );
  };

  return (
    <>
      <button
        type="button"
        aria-label="Ekle"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setScan(null);
          setOpen(true);
        }}
        data-testid="quick-add"
        className="ml-auto flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-md shadow-primary/25 transition-transform hover:scale-105 active:scale-95"
      >
        <Plus className={cn("size-6 transition-transform duration-300", open && "rotate-45")} strokeWidth={2.6} aria-hidden />
      </button>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92dvh]">
          <div className="mx-auto flex min-h-0 w-full max-w-md flex-col" data-testid="quick-add-menu">
            <DrawerHeader className="relative px-12">
              {scan ? (
                <button
                  type="button"
                  onClick={() => setScan(null)}
                  aria-label="Geri"
                  className="absolute top-2 left-2 flex size-11 items-center justify-center rounded-xl hover:bg-muted"
                >
                  <ArrowLeft className="size-5" aria-hidden />
                </button>
              ) : null}
              <DrawerTitle className="text-lg font-semibold">{scan ? "Nereye koyuyorsunuz?" : "Ne yapmak istiyorsunuz?"}</DrawerTitle>
              <DrawerDescription className={scan ? undefined : "sr-only"}>
                {scan ? "Ürün bu konuma kaydedilir." : "Stoğa, siparişlere ya da listeye ekleyin."}
              </DrawerDescription>
            </DrawerHeader>

            <div className="pb-safe min-h-0 overflow-y-auto overscroll-contain px-4">
              {scan ? (
                <ul className="space-y-2 pb-6">
                  {locations.map((l) => (
                    <li key={l.id}>
                      <Link href={scanHref(scan, l.id)} onClick={close} className={cn(rowClass, "min-h-14 font-medium")} data-testid="quick-location">
                        <MapPin className="size-5 shrink-0 text-primary" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{l.name}</span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="space-y-4 pb-6">
                  <section aria-labelledby="quick-stock" className="space-y-2">
                    <h3 id="quick-stock" className="text-sm font-semibold text-muted-foreground">
                      Envantere ekle
                    </h3>
                    <div className={cn("grid gap-2", aiLabel ? "grid-cols-3" : "grid-cols-2")}>
                      {aiLabel ? scanTile("foto", "kamera", "Fotoğrafla") : null}
                      {scanTile("barkod", "barkod", "Barkodla")}
                      <Link href="/envanter/yeni" className={tileClass} onClick={close}>
                        <KilerIcon name="kalem" className="size-11" />
                        Elle
                      </Link>
                    </div>
                    {aiLabel ? (
                      <Link href="/envanter/fis" className={rowClass} onClick={close} data-testid="quick-receipt">
                        <Row icon="fis" title="Fişten toplu ekle" text="Fiş fotoğrafından ya da PDF faturadan" />
                      </Link>
                    ) : null}
                    <Link href="/envanter/metin" className={rowClass} onClick={close} data-testid="quick-paste">
                      <Row icon="belge" title="Nottan güncelle" text="Yapıştırdığınız listeden miktar ve tarihler" />
                    </Link>
                  </section>
                  <section aria-labelledby="quick-other" className="space-y-2">
                    <h3 id="quick-other" className="text-sm font-semibold text-muted-foreground">
                      Diğer işlemler
                    </h3>
                    <ul className="space-y-2">
                      <li>
                        <Link href="/siparisler?ekle=1" className={rowClass} onClick={close}>
                          <Row icon="koli" title="Sipariş ekle" text="Verdiğiniz sipariş ve teslim günü" />
                        </Link>
                      </li>
                      <li>
                        <Link href="/liste?ekle=1" className={rowClass} onClick={close}>
                          <Row icon="sepet" title="Alışveriş listesine ekle" text="Stoğa girince kendiliğinden işaretlenir" />
                        </Link>
                      </li>
                      <li>
                        {/* Düz bağlantı: çevrimdışıyken service worker önbellekteki sayfayı verir */}
                        <a href="/tuket" className={rowClass}>
                          <Row icon="eksilt" title="Stoktan düş" text="Kullandığınız ürünü azaltın" />
                        </a>
                      </li>
                    </ul>
                  </section>
                </div>
              )}
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}

function Row({ icon, title, text }: { icon: KilerIconName; title: ReactNode; text: ReactNode }) {
  return (
    <>
      <KilerIcon name={icon} className="size-10" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{text}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </>
  );
}
