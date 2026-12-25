"use client";

import { ChevronDown, ListPlus, PackagePlus, Pencil, RotateCcw, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { addToListAction, setTargetOverrideAction } from "@/app/(app)/plan/actions";
import { TextInput } from "@/components/app/form";
import { useAction } from "@/components/app/use-action";
import { parseDecimal } from "@/components/app/household-editors";
import { type StockCatalogItem, StockDrawer } from "@/components/list/stock-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { receiveDefaults } from "@/lib/catalog/picker";
import type { PackInfo, Priority, TraceStep } from "@/lib/engine/types";
import { formatNumber, priorityLabel } from "@/lib/i18n/tr";
import { gapToListInput } from "@/lib/list-input";
import type { UncountedLot } from "@/lib/plan/uncounted";
import { cn } from "@/lib/utils";
import { Picks, type PicksData } from "./picks";
import { PrefButton, type PrefDrawerData } from "./pref-drawer";
import { UncountedRow } from "./uncounted";

export interface TargetRowData {
  planId: string;
  catalogItemId: string;
  name: string;
  unit: string;
  priority: Priority;
  quantity: number;
  computedQuantity: number;
  isOverride: boolean;
  pack: PackInfo | null;
  current: number;
  /** Diğer gıdaların fazlasından bu kaleme sayılan kalori */
  covered: number;
  /** Acil çanta: çantada eksik ama evde var */
  atHome: boolean;
  gap: number;
  ratio: number;
  expiringSoon: number;
  expired: number;
  expiredTett: number;
  reason: string;
  trace: TraceStep[];
  note: string | null;
  onList: boolean;
  /** Alışveriş listesine eklenebilir mi (görevler ve "doktora sor" kalemleri hariç) */
  listable: boolean;
  /** Stokta olup sayılmayan miktarın açıklaması (ör. ocağa uymayan kartuşlar) */
  stockNote?: string | null;
  /** Kalem tercihleri çekmecesi verisi (yalnızca düzenleyiciye) */
  prefs?: PrefDrawerData | null;
  /** Stoğa eklenebilen kalem (yalnızca düzenleyiciye; görevlerde yok) */
  stock?: StockCatalogItem | null;
  /** Kalori eksiği için ürün önerileri; eksik yoksa null */
  picks?: PicksData | null;
  /** Görev ("Yapılacak"): stok satırı yerine işaret kutusu (TaskRow) */
  isTask: boolean;
  /** Görevin yapıldı işaretlendiği gün */
  taskDoneOn: string | null;
  /** Envanterde olup bu kaleme sayılmayan kayıtlar */
  uncounted: UncountedLot[];
}

/** Stok ekleme çekmecesinin bütün satırlarda ortak verisi */
export interface StockContext {
  locations: { id: string; name: string }[];
  today: string;
  /** Acil çanta planı: eklenen stok çantaya girer */
  inBag: boolean;
}

const priorityStyle: Record<Priority, string> = {
  kritik: "bg-destructive/15 text-destructive border-destructive/30",
  onemli: "bg-warning/20 text-warning-foreground border-warning/40 dark:text-warning",
  iyi: "bg-muted text-muted-foreground",
  doktora: "bg-secondary text-secondary-foreground",
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <Badge variant="outline" className={cn("border", priorityStyle[priority])}>
      {priorityLabel[priority]}
    </Badge>
  );
}

const q = (n: number, unit: string) => `${formatNumber(n, 2)} ${unit}`;

function packText(pack: PackInfo | null, quantity: number, unit: string) {
  if (!pack || pack.size <= 0) return null;
  if (pack.unit === "kcal" || unit === "kcal") return `≈ ${Math.ceil(quantity / pack.size)} paket`;
  if (pack.unit !== unit) return `${pack.count} × ${formatNumber(pack.size, 2)} ${pack.unit}`;
  return `${Math.ceil(quantity / pack.size - 1e-9)} × ${formatNumber(pack.size, 2)} ${pack.unit}`;
}

/** `hidePriority`: başlığı zaten "kritik eksik" olan kartta öncelik satırda yinelenmez. */
export function TargetRow({
  t,
  writable,
  stockContext,
  hidePriority,
  className,
}: {
  t: TargetRowData;
  writable: boolean;
  stockContext: StockContext;
  hidePriority?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [stocking, setStocking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(t.quantity).replace(".", ","));
  const { pending, run } = useAction();
  const pt = packText(t.pack, t.quantity, t.unit);
  const done = t.gap <= 0;

  function saveOverride(quantity: number | null) {
    void run(() => setTargetOverrideAction(t.planId, t.catalogItemId, quantity), {
      success: quantity === null ? "Hesaplanan değere döndü." : "Hedef elle değiştirildi; yeniden hesaplamada korunur.",
      onSuccess: () => setEditing(false),
    });
  }

  function addToList() {
    void run(() => addToListAction([gapToListInput({ catalogItemId: t.catalogItemId, planId: t.planId, gap: t.gap, unit: t.unit, pack: t.pack })]), {
      success: (r) => (r.added ? "Alışveriş listesine eklendi." : "Listede zaten vardı; miktar güncellendi."),
    });
  }

  const warn = t.expiringSoon > 0 || t.expiredTett > 0 || !!t.stockNote || t.uncounted.length > 0;

  return (
    <li data-testid="target-row" className={className}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted focus-visible:-outline-offset-2 lg:px-6"
      >
        <span className="min-w-0 flex-1">
          <span className="block leading-snug font-medium break-words">{t.name}</span>
          <span className="block text-sm text-muted-foreground">
            {t.priority === "kritik" && !done && !hidePriority ? <span className="font-medium text-destructive">Kritik · </span> : null}
            <span className="tabular-nums">
              {formatNumber(t.current, 2)} / {q(t.quantity, t.unit)}
            </span>
            {t.covered > 0 ? (done ? " · gerisi diğer gıdalardan" : ` · diğer gıdalardan ${formatNumber(t.covered, 0)}`) : ""}
            {t.atHome ? " · evde var" : ""}
            {t.onList ? " · listede" : ""}
          </span>
        </span>
        {warn ? <TriangleAlert className="size-5 shrink-0 text-warning-foreground dark:text-warning" role="img" aria-label="Stokla ilgili uyarı var" /> : null}
        {done ? (
          <span className="shrink-0 font-medium text-success">Tamam</span>
        ) : (
          <span className="shrink-0 text-right whitespace-nowrap">
            <span className="block font-medium tabular-nums">{q(t.gap, t.unit)}</span>
            <span className="block text-sm text-muted-foreground">eksik</span>
          </span>
        )}
        <ChevronDown className={cn("size-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>

      {open ? (
      <div className="space-y-3 px-4 pt-1 pb-5 lg:px-6">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <PriorityBadge priority={t.priority} />
          {t.isOverride ? <Badge variant="secondary">elle</Badge> : null}
          <span>
            Hedef{" "}
            <span className="font-medium tabular-nums" data-testid="target-quantity">
              {q(t.quantity, t.unit)}
            </span>
            {pt ? <span className="text-muted-foreground"> · {pt}</span> : null}
          </span>
        </div>
        {t.picks ? <Picks planId={t.planId} catalogItemId={t.catalogItemId} name={t.name} gap={t.gap} data={t.picks} writable={writable} /> : null}
        {t.atHome ? <p>Evdeki stoğunuz yetiyor, almanız gerekmiyor. Envanterde ürünü açıp “Çantaya ayır”a basın.</p> : null}
        {t.covered > 0 ? (
          <p data-testid="target-covered">
            Bu kalemin {q(t.covered, t.unit)}&apos;lik eksiğini diğer gıdalarınızın fazlası karşılıyor.{" "}
            {done ? "Toplam gıdanız plan süresine yetiyor, bunu ayrıca almanız gerekmiyor." : "Kalan eksik, toplam gıdanızın plan süresine yetmeyen kısmı."}
          </p>
        ) : null}
        {t.expiringSoon > 0 ? (
          <p className="text-sm text-warning-foreground dark:text-warning">
            {q(t.expiringSoon, t.unit)} plan bitmeden doluyor; sayılmadı (yakında dolacak).
          </p>
        ) : null}
        {t.expiredTett > 0 ? (
          <p className="text-sm text-destructive">{q(t.expiredTett, t.unit)} TETT geçmiş: kalite düşmüş olabilir, kontrol edip tüketin ya da yenileyin.</p>
        ) : null}
        {t.stockNote ? (
          <p className="text-sm text-warning-foreground dark:text-warning" data-testid="target-stock-note">
            {t.stockNote}
          </p>
        ) : null}
        {t.uncounted.length ? (
          <div className="space-y-4 rounded-xl border border-warning/40 bg-warning/10 p-3">
            {t.uncounted.map((u) => (
              <UncountedRow key={u.lotId} u={u} writable={writable} />
            ))}
          </div>
        ) : null}
        <div data-testid="target-reason" className="space-y-2">
          <p>{t.reason}</p>
          {t.isOverride ? (
            <p className="text-sm text-muted-foreground">
              Hesaplanan değer: {q(t.computedQuantity, t.unit)}. Elle girdiğiniz değer yeniden hesaplamada korunur.
            </p>
          ) : null}
          {t.note ? <p className="text-sm text-muted-foreground">{t.note}</p> : null}
        </div>
        {t.trace.length ? (
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
              Nasıl hesaplandı? <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 pt-1 text-sm">
              {t.trace.map((s, i) => (
                <div key={i} className="contents">
                  <dt className="text-muted-foreground">
                    {s.label}
                    {s.overridden ? <span className="ml-1 rounded bg-secondary px-1 text-xs text-secondary-foreground">elle</span> : null}
                  </dt>
                  <dd className="text-right font-medium tabular-nums">
                    {typeof s.value === "number" ? formatNumber(s.value, 2) : s.value}
                    {s.unit ? ` ${s.unit}` : ""}
                  </dd>
                </div>
              ))}
            </dl>
            {writable ? <p className="pt-2 text-sm text-muted-foreground">Katsayıları Ayarlar → Katsayılar&apos;dan değiştirebilirsiniz.</p> : null}
          </details>
        ) : null}

        {writable ? (
          <div className="flex flex-wrap gap-2">
            {t.stock ? (
              <Button variant={done || t.picks ? "outline" : "default"} className="h-11" onClick={() => setStocking(true)}>
                <PackagePlus /> Stok ekle
              </Button>
            ) : null}
            {!done && t.listable && !t.picks ? (
              <Button variant="outline" className="h-11" disabled={pending} onClick={addToList}>
                <ListPlus /> Listeye ekle
              </Button>
            ) : null}
            <Button variant="outline" className="h-11" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
              <Pencil /> Hedefi değiştir
            </Button>
            {t.isOverride ? (
              <Button variant="ghost" className="h-11" disabled={pending} onClick={() => saveOverride(null)}>
                <RotateCcw /> Sıfırla
              </Button>
            ) : null}
            {t.prefs ? <PrefButton data={t.prefs} /> : null}
          </div>
        ) : null}

        {editing ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = parseDecimal(value);
              if (n === null || n < 0) return toast.error("Geçerli bir miktar girin.");
              saveOverride(n);
            }}
          >
            <TextInput aria-label="Elle hedef" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="max-w-36" />
            <span className="text-sm text-muted-foreground">{t.unit}</span>
            <Button type="submit" className="h-12" disabled={pending}>
              Kaydet
            </Button>
          </form>
        ) : null}
      </div>
      ) : null}
      {stocking && t.stock ? (
        <StockDrawer
          title={`Stok ekle: ${t.name}`}
          item={t.stock}
          defaultsFor={(i) => receiveDefaults(i, 1)}
          inBag={stockContext.inBag}
          success={(i) => `${i.name} ${stockContext.inBag ? "acil çantaya" : "stoğa"} eklendi.`}
          locations={stockContext.locations}
          today={stockContext.today}
          open
          onOpenChange={(o) => !o && setStocking(false)}
        />
      ) : null}
    </li>
  );
}
