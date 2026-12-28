import { ChevronRight, ClipboardPaste, History, PackageMinus, Plus, Printer, ScanLine, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { categoryIcon, KilerIcon } from "@/components/app/kiler-icon";
import { PageHeader } from "@/components/app/page-header";
import { headLink } from "@/components/dashboard/pano-card";
import { BulkBar, BulkSelectProvider, GroupSelectAll, HideWhileSelecting, InventoryMenu, SelectToggle } from "@/components/inventory/bulk-select";
import { DuplicatesCard } from "@/components/inventory/duplicates";
import { InventoryFilters } from "@/components/inventory/filters";
import { SwipeHint } from "@/components/app/swipe-hint";
import { RememberOrder } from "@/components/inventory/lot-pager";
import { LotList, LotTableHead } from "@/components/inventory/lot-row";
import { Button } from "@/components/ui/button";
import { aiEnabled } from "@/lib/ai/quota";
import { canWrite, requireMember } from "@/lib/dal";
import { formatLotDate, todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { mergeParams } from "@/lib/engine/params";
import { formatQuantity } from "@/lib/i18n/tr";
import { groupTotals, lotAmounts } from "@/lib/inventory/amounts";
import { duplicateGroups, totalQuantity } from "@/lib/inventory/duplicates";
import { fillRow } from "@/lib/inventory/fill";
import { groupRows } from "@/lib/inventory/order";
import type { DateStatus } from "@/lib/inventory/status";
import { receiptTextOf } from "@/lib/paste/match";
import { loadFoodFacts } from "@/lib/services/food-facts";
import { consumeFirst, listLocations, listLots } from "@/lib/services/inventory";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Envanter" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function InventoryPage({ searchParams }: PageProps<"/envanter">) {
  const ctx = await requireMember("/envanter");
  const sp = await searchParams;
  const today = todayInTz(ctx.household.timezone);
  const view = one(sp.gorunum) === "konum" ? "konum" : "liste";
  const filters = {
    category: one(sp.kategori),
    locationId: one(sp.konum),
    dateStatus: one(sp.tarih) as DateStatus | null,
    priority: one(sp.oncelik),
    q: one(sp.q),
    includeInactive: one(sp.hepsi) === "1",
  };
  const unfiltered = !filters.category && !filters.locationId && !filters.dateStatus && !filters.priority && !filters.q;
  const [rows, locations, facts] = await Promise.all([
    listLots(db, ctx.householdId, today, filters),
    listLocations(db, ctx.householdId),
    loadFoodFacts(db, ctx.householdId),
  ]);
  const params = mergeParams(ctx.household.params);
  const amounts = new Map(rows.map((r) => [r.lot.id, lotAmounts(r, { facts, params, today })]));

  const groups = groupRows(rows, view, locations.map((l) => l.name));
  const fifo = unfiltered && !filters.includeInactive ? consumeFirst(rows, 3) : [];
  const expired = unfiltered && !filters.includeInactive ? rows.filter((r) => r.dateStatus === "expired").sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0)) : [];
  const writable = canWrite(ctx.role);

  const duplicates =
    writable && unfiltered
      ? duplicateGroups(rows).map((g) => ({
          id: g[0].lot.id,
          title: g[0].title,
          amount: `${g.length} kayıt → ${formatQuantity(totalQuantity(g), g[0].lot.unit)}`,
          receipt: g[0].product ? null : receiptTextOf(g[0].lot.note),
          undated: g[0].lot.expiresOn ? g.filter((r) => !r.lot.expiresOn).length : 0,
          where: [g[0].location?.name ?? "Konum yok", g[0].lot.expiresOn ? formatLotDate(g[0].lot.expiresOn, g[0].lot.datePrecision) : "Tarih yok"].join(" · "),
        }))
      : [];
  const toFill = writable && unfiltered && !filters.includeInactive && aiEnabled() ? rows.flatMap((r) => fillRow(r) ?? []).filter((r) => r.category === "Gıda").length : 0;
  const soonCount = rows.filter((r) => r.dateStatus === "soon").length;

  return (
    <BulkSelectProvider resetKey={JSON.stringify(sp)}>
      <div className="space-y-5 lg:space-y-6" data-wide>
        <PageHeader
          title="Envanter"
          description={`${rows.length} lot`}
          action={
            <div className="flex gap-2">
              {/* Kenar menüsüyle ancak 1280 px'te sığar; daha darda "⋯" menüsünde */}
              <div className="hidden gap-2 xl:flex">
                {writable ? (
                  <Button asChild variant="ghost" className="h-11">
                    <Link href="/envanter/metin">
                      <ClipboardPaste /> Nottan güncelle
                    </Link>
                  </Button>
                ) : null}
                {writable ? (
                  <Button asChild variant="ghost" className="h-11">
                    <a href="/tuket">
                      <PackageMinus /> Tüket modu
                    </a>
                  </Button>
                ) : null}
                <Button asChild variant="ghost" className="h-11">
                  <Link href="/hareketler">
                    <History /> Son hareketler
                  </Link>
                </Button>
                <Button asChild variant="ghost" className="h-11">
                  <a href="/api/yazdir?tur=envanter">
                    <Printer /> Kağıt yedek (PDF)
                  </a>
                </Button>
              </div>
              <InventoryMenu writable={writable} />
              {writable && rows.length ? <SelectToggle /> : null}
              {writable ? (
                <HideWhileSelecting>
                  <Button asChild className="h-11">
                    <Link href="/envanter/yeni">
                      <Plus /> Ekle
                    </Link>
                  </Button>
                </HideWhileSelecting>
              ) : null}
            </div>
          }
        />
        {/* Süzülmüş listeden açılan üründe kaydırma da o listede kalır */}
        <RememberOrder ids={unfiltered && view === "liste" ? null : groups.flatMap(([, items]) => items.map((r) => r.lot.id))} />
        <InventoryFilters locations={locations.map((l) => ({ id: l.id, name: l.name }))} />
        {writable && rows.length ? <SwipeHint right="tüketildi" left="atıldı" /> : null}

        <DuplicatesCard groups={duplicates} />
        {toFill ? (
          <Link href="/envanter/tamamla" className="flex min-h-16 items-center gap-3 rounded-[1.375rem] bg-card px-4 py-2.5 hover:bg-muted lg:px-6 dark:border" data-testid="fill-card">
            <Sparkles className="size-6 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{toFill} gıdanın kalorisi bilinmiyor</span>
              <span className="block text-sm text-muted-foreground">Yapay zekâyla bul ve tamamla</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ) : null}

        {expired.length ? (
          <section aria-labelledby="gecen">
            <div className="flex min-h-12 items-center justify-between gap-3">
              <h2 id="gecen" className="text-[1.1875rem] leading-tight font-semibold tracking-tight">
                Tarihi geçti, kontrol edin
              </h2>
              {expired.length > 3 ? (
                <Link href="/envanter?tarih=expired" className={headLink}>
                  Tümü ({expired.length})
                </Link>
              ) : null}
            </div>
            <LotTableHead />
            <LotList rows={expired.slice(0, 3)} amounts={amounts} writable={writable} />
          </section>
        ) : null}

        {fifo.length ? (
          <section aria-labelledby="fifo">
            <div className="flex min-h-12 items-center justify-between gap-3">
              <h2 id="fifo" className="text-[1.1875rem] leading-tight font-semibold tracking-tight">
                Önce bunu tüketin
              </h2>
              {soonCount > fifo.length ? (
                <Link href="/envanter?tarih=soon" className={headLink}>
                  Tümü ({soonCount})
                </Link>
              ) : null}
            </div>
            {expired.length ? null : <LotTableHead />}
            <LotList rows={fifo} amounts={amounts} writable={writable} />
          </section>
        ) : null}

        {rows.length === 0 ? (
          <div className="rounded-[1.375rem] border border-dashed p-6 text-center">
            <p className="font-medium">{unfiltered ? "Henüz stok kaydı yok." : "Filtreye uyan lot yok."}</p>
            {unfiltered && writable ? (
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Button asChild className="h-12">
                  <Link href="/tur">
                    <ScanLine /> Tur modunu başlat
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-12">
                  <Link href="/ayarlar/aktar">Tablomu içe aktar</Link>
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          groups.map(([group, items], i) => {
            const totals = groupTotals(items.flatMap((r) => amounts.get(r.lot.id) ?? []));
            return (
            <section key={group} aria-label={group}>
              <div className="sticky top-0 z-10 -mx-4 flex min-h-12 flex-wrap items-center gap-x-3 bg-background/95 px-4 backdrop-blur lg:mx-0 lg:px-0">
                <h2 className="flex items-center gap-2.5 text-[1.1875rem] leading-tight font-semibold tracking-tight">
                  <KilerIcon name={view === "konum" ? "dolap" : categoryIcon(group)} />
                  <span>
                    {group} <span className="text-sm font-normal tracking-normal text-muted-foreground">{items.length}</span>
                  </span>
                </h2>
                {totals.length ? (
                  <HideWhileSelecting>
                    {/* Bir konumda su, gıda ve pil birlikte durur: telefonda adın altına, ad hizasına iner */}
                    <p className={cn("ml-auto text-right text-sm font-medium tabular-nums xl:pr-6", view === "konum" && "max-sm:-mt-1 max-sm:basis-full max-sm:pb-2 max-sm:pl-[2.625rem] max-sm:text-left")} data-testid="group-total">
                      <span className="sr-only">Toplam: </span>
                      {totals.join(" · ")}
                    </p>
                  </HideWhileSelecting>
                ) : null}
                {writable ? <GroupSelectAll ids={items.map((r) => r.lot.id)} label={group} /> : null}
              </div>
              {/* Sütun başlıkları yalnızca ilk tabloda */}
              {i === 0 && !fifo.length && !expired.length ? <LotTableHead /> : null}
              <LotList rows={items} amounts={amounts} writable={writable} />
            </section>
            );
          })
        )}
        {writable ? <BulkBar locations={locations.map((l) => ({ id: l.id, name: l.name }))} /> : null}
      </div>
    </BulkSelectProvider>
  );
}
