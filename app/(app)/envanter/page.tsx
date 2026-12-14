import { PackageMinus, Plus, Printer, ScanLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { categoryIcon, KilerIcon } from "@/components/app/kiler-icon";
import { PageHeader } from "@/components/app/page-header";
import { BulkBar, BulkSelectProvider, GroupSelectAll, SelectToggle } from "@/components/inventory/bulk-select";
import { InventoryFilters } from "@/components/inventory/filters";
import { LotRow } from "@/components/inventory/lot-row";
import { Button } from "@/components/ui/button";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import type { DateStatus } from "@/lib/inventory/status";
import { consumeFirst, type InventoryRow, listLocations, listLots } from "@/lib/services/inventory";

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
  const [rows, locations] = await Promise.all([
    listLots(db, ctx.householdId, today, filters),
    listLocations(db, ctx.householdId),
  ]);

  const groups = new Map<string, InventoryRow[]>();
  for (const r of rows) {
    const key = view === "konum" ? (r.location?.name ?? "Konum yok") : r.item.category;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  if (view === "konum") {
    const order = [...locations.map((l) => l.name), "Konum yok"];
    const sorted = [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
    groups.clear();
    for (const [k, v] of sorted) groups.set(k, v);
  }
  const fifo = unfiltered && !filters.includeInactive ? consumeFirst(rows) : [];
  const writable = canWrite(ctx.role);

  return (
    <BulkSelectProvider key={JSON.stringify(sp)}>
      <div className="space-y-5">
        <PageHeader
          title="Envanter"
          description={
            <>
              {rows.length} lot ·{" "}
              <Link href="/hareketler" className="text-primary underline-offset-2 hover:underline" data-testid="activity-link">
                Son hareketler
              </Link>
            </>
          }
          action={
            writable ? (
              <div className="flex gap-2">
                {rows.length ? <SelectToggle /> : null}
                <Button asChild className="h-11">
                  <Link href="/envanter/yeni">
                    <Plus /> Ekle
                  </Link>
                </Button>
              </div>
            ) : null
          }
        />
        <div className="grid grid-cols-2 gap-2">
          {writable ? (
            <Button asChild variant="outline" className="h-12">
              <a href="/tuket">
                <PackageMinus /> Tüket modu
              </a>
            </Button>
          ) : null}
          <Button asChild variant="outline" className={writable ? "h-12" : "col-span-2 h-12"}>
            <a href="/api/yazdir?tur=envanter">
              <Printer /> Kağıt yedek (PDF)
            </a>
          </Button>
        </div>
        <InventoryFilters locations={locations.map((l) => ({ id: l.id, name: l.name }))} />

        {fifo.length ? (
          <section aria-labelledby="fifo" className="space-y-2">
            <h2 id="fifo" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Önce bunu tüket
            </h2>
            <p className="text-xs text-muted-foreground">Tarihi en yakın ürünler: gündelik yemeklerde kullanın, yerine yenisini alın.</p>
            <ul className="space-y-2">
              {fifo.map((r) => (
                <LotRow key={r.lot.id} row={r} />
              ))}
            </ul>
          </section>
        ) : null}

        {rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed p-6 text-center">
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
          [...groups.entries()].map(([group, items]) => (
            <section key={group} className="space-y-2" aria-label={group}>
              <div className="sticky top-0 z-10 -mx-4 flex items-center bg-background/95 px-4 py-1.5 backdrop-blur">
                <h2 className="flex items-center gap-2.5 text-base font-semibold">
                  <KilerIcon name={view === "konum" ? "dolap" : categoryIcon(group)} />
                  <span>
                    {group} <span className="text-sm font-normal text-muted-foreground">· {items.length}</span>
                  </span>
                </h2>
                {writable ? <GroupSelectAll ids={items.map((r) => r.lot.id)} label={group} /> : null}
              </div>
              <ul className="space-y-2">
                {items.map((r) => (
                  <LotRow key={r.lot.id} row={r} showLocation={view !== "konum"} />
                ))}
              </ul>
            </section>
          ))
        )}
        {writable ? <BulkBar locations={locations.map((l) => ({ id: l.id, name: l.name }))} /> : null}
      </div>
    </BulkSelectProvider>
  );
}
