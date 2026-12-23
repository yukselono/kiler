"use client";

/**
 * Envanterde çoklu seçim: "Seç" ile satırlar seçilebilir olur, alttaki çubuktan seçilenler tek seferde taşınır ya da
 * tüketildi / atıldı işaretlenir ("Geri al" ile). Seçim yalnızca bu sayfada tutulur; süzgeç değişince sıfırlanır.
 */
import { ClipboardPaste, Ban, CheckCircle2, Circle, History, ListChecks, MapPin, PackageMinus, Printer, Utensils, X } from "lucide-react";
import Link from "next/link";
import { type ComponentProps, createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { bulkLotAction, restoreLotsAction } from "@/app/(app)/envanter/actions";
import { NativeSelect } from "@/components/app/form";
import { MoreMenu, MoreMenuItem } from "@/components/app/more-menu";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { SwipeLot } from "./swipe-lot";
import type { BulkLotPrev } from "@/lib/services/lots";
import { cn } from "@/lib/utils";

interface BulkState {
  selecting: boolean;
  selected: ReadonlySet<string>;
  setSelecting: (on: boolean) => void;
  toggle: (id: string) => void;
  setMany: (ids: string[], on: boolean) => void;
}

const BulkContext = createContext<BulkState | null>(null);

/** `resetKey` (süzgeç) değişince seçim sıfırlanır; sayfa yeniden kurulmadığından arama kutusu odağını korur. */
export function BulkSelectProvider({ resetKey, children }: { resetKey: string; children: ReactNode }) {
  const [selecting, setSelectingState] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setSelectingState(false);
    setSelected(new Set());
  }
  const value = useMemo<BulkState>(
    () => ({
      selecting,
      selected,
      setSelecting: (on) => {
        setSelectingState(on);
        if (!on) setSelected(new Set());
      },
      toggle: (id) =>
        setSelected((s) => {
          const next = new Set(s);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        }),
      setMany: (ids, on) =>
        setSelected((s) => {
          const next = new Set(s);
          for (const id of ids) {
            if (on) next.add(id);
            else next.delete(id);
          }
          return next;
        }),
    }),
    [selecting, selected],
  );
  return <BulkContext.Provider value={value}>{children}</BulkContext.Provider>;
}

/** Seçim kipinde gizlenen düğmeler ("Ekle"): ana işlem alttaki çubuktadır. */
export function HideWhileSelecting({ children }: { children: ReactNode }) {
  return useContext(BulkContext)?.selecting ? null : children;
}

/** Telefonda başlığın "⋯" menüsü: seyrek kullanılan işler. Geniş ekranda aynı bağlantılar açıkta durur. */
export function InventoryMenu({ writable }: { writable: boolean }) {
  return (
    <MoreMenu label="Diğer işlemler" testId="inventory-menu" className="lg:hidden">
      {writable ? (
        <MoreMenuItem asChild>
          <Link href="/envanter/metin" data-testid="paste-link">
            <ClipboardPaste /> Nottan güncelle
          </Link>
        </MoreMenuItem>
      ) : null}
      {writable ? (
        <MoreMenuItem asChild>
          <a href="/tuket">
            <PackageMinus /> Tüket modu
          </a>
        </MoreMenuItem>
      ) : null}
      <MoreMenuItem asChild>
        <Link href="/hareketler" data-testid="activity-link">
          <History /> Son hareketler
        </Link>
      </MoreMenuItem>
      <MoreMenuItem asChild>
        <a href="/api/yazdir?tur=envanter">
          <Printer /> Kağıt yedek (PDF)
        </a>
      </MoreMenuItem>
    </MoreMenu>
  );
}

/** Başlıktaki "Seç" / "Bitti" düğmesi */
export function SelectToggle() {
  const ctx = useContext(BulkContext);
  if (!ctx) return null;
  return (
    <Button variant="outline" className="h-11" onClick={() => ctx.setSelecting(!ctx.selecting)} aria-pressed={ctx.selecting} data-testid="bulk-toggle">
      {ctx.selecting ? (
        "Bitti"
      ) : (
        <>
          <ListChecks /> Seç
        </>
      )}
    </Button>
  );
}

/** Kaydırılabilir lot satırı; seçim kipinde ve izleyicide kaydırma kapalıdır. */
export function LotRowItem({ disabled, ...props }: ComponentProps<typeof SwipeLot>) {
  const selecting = useContext(BulkContext)?.selecting ?? false;
  return <SwipeLot {...props} disabled={disabled || selecting} />;
}

/** Lot satırının kabuğu: normalde lot sayfasına bağlantı, seçim kipinde işaretlenebilir düğme. */
export function LotRowShell({ id, label, className, children }: { id: string; label: string; className: string; children: ReactNode }) {
  const ctx = useContext(BulkContext);
  if (!ctx?.selecting) {
    return (
      <Link href={`/envanter/${id}`} className={className} data-testid="lot-row">
        {children}
      </Link>
    );
  }
  const on = ctx.selected.has(id);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      onClick={() => ctx.toggle(id)}
      data-selecting=""
      className={cn(className, "group/lot w-full text-left", on && "bg-primary/10 hover:bg-primary/15")}
      data-testid="lot-row"
    >
      {on ? <CheckCircle2 className="size-6 shrink-0 text-primary" aria-hidden /> : <Circle className="size-6 shrink-0 text-muted-foreground" aria-hidden />}
      {children}
    </button>
  );
}

/** Grup başlığında, seçim kipinde "Tümünü seç" */
export function GroupSelectAll({ ids, label }: { ids: string[]; label: string }) {
  const ctx = useContext(BulkContext);
  if (!ctx?.selecting) return null;
  const all = ids.every((id) => ctx.selected.has(id));
  return (
    <button
      type="button"
      onClick={() => ctx.setMany(ids, !all)}
      className="ml-auto min-h-11 rounded-lg px-2 text-sm font-normal text-primary hover:bg-muted"
      aria-label={`${label}: ${all ? "seçimi kaldır" : "tümünü seç"}`}
    >
      {all ? "Seçimi kaldır" : "Tümünü seç"}
    </button>
  );
}

/** Taşıma çekmecesinde "konumsuz bırak" seçeneği */
const NO_LOCATION = "__none__";

const opText = {
  move: "taşındı",
  consumed: "tüketildi olarak işaretlendi",
  discarded: "atıldı olarak işaretlendi",
  donated: "bağışlandı olarak işaretlendi",
} as const;

/** Seçim kipinde alttaki işlem çubuğu */
export function BulkBar({ locations }: { locations: { id: string; name: string }[] }) {
  const ctx = useContext(BulkContext);
  const { pending, run } = useAction();
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState("");
  if (!ctx?.selecting) return null;
  const ids = [...ctx.selected];
  const n = ids.length;

  function apply(op: keyof typeof opText) {
    // Hedef bilinçli seçilir: "Konum yok" ayrı bir seçenek (yanlışlıkla konumsuz bırakılmasın)
    const locationId = op === "move" && target !== NO_LOCATION ? target : null;
    void run(() => bulkLotAction({ lotIds: ids, op, locationId }), {
      success: (prev: BulkLotPrev[]) =>
        prev.length ? `${prev.length} lot ${opText[op]}.` : op === "move" ? "Seçilen lotlar zaten o konumda." : "Seçilen lotlar zaten stokta değil.",
      undo: (prev: BulkLotPrev[]) =>
        prev.length ? { action: () => restoreLotsAction(prev), success: "Geri alındı; lotlar önceki haline döndü." } : undefined,
      onSuccess: () => {
        setMoving(false);
        setTarget("");
        ctx?.setSelecting(false);
      },
    });
  }

  return (
    <>
      <div
        className="no-print kiler-above-nav sticky z-30 -mx-4 mt-6 space-y-2 border-t bg-background/95 px-4 py-3 lg:-mx-8 lg:px-8 backdrop-blur supports-[backdrop-filter]:bg-background/80"
        data-testid="bulk-bar"
      >
        <div className="flex items-center justify-between gap-2 text-sm">
          <span aria-live="polite" className="font-medium" data-testid="bulk-count">
            {n ? `${n} lot seçili` : "Lotlara dokunarak seçin"}
          </span>
          <button type="button" onClick={() => ctx.setSelecting(false)} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-muted-foreground hover:bg-muted">
            <X className="size-4" aria-hidden /> Vazgeç
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" className="h-12" disabled={!n || pending} onClick={() => setMoving(true)} data-testid="bulk-move">
            <MapPin /> Taşı
          </Button>
          <Button className="h-12" disabled={!n || pending} onClick={() => apply("consumed")} data-testid="bulk-consume">
            <Utensils /> Tüketildi
          </Button>
          <Button variant="destructive" className="h-12" disabled={!n || pending} onClick={() => apply("discarded")} data-testid="bulk-discard">
            <Ban /> Atıldı
          </Button>
        </div>
      </div>
      <Drawer open={moving} onOpenChange={setMoving}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>{n} lot nereye taşındı?</DrawerTitle>
          </DrawerHeader>
          <div className="px-4">
            <NativeSelect
              aria-label="Yeni konum"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="Konum seçin"
              options={[...locations.map((l) => ({ value: l.id, label: l.name })), { value: NO_LOCATION, label: "Konum yok (konumsuz bırak)" }]}
            />
          </div>
          <DrawerFooter>
            <Button className="h-12" disabled={pending || !target} onClick={() => apply("move")} data-testid="bulk-move-confirm">
              Taşı
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
}
