import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { LotForm } from "@/components/inventory/lot-form";
import { aiEnabled } from "@/lib/ai/quota";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { catalogOptions, productOptions } from "@/lib/services/catalog-options";
import { listLocations } from "@/lib/services/inventory";

export const metadata: Metadata = { title: "Stoğa ekle" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? undefined;

export default async function NewLotPage({ searchParams }: PageProps<"/envanter/yeni">) {
  const ctx = await requireMember("/envanter/yeni");
  if (!canWrite(ctx.role)) redirect("/envanter");
  const sp = await searchParams;
  const [catalog, products, locations] = await Promise.all([
    catalogOptions(db, ctx.householdId),
    productOptions(db, ctx.householdId),
    listLocations(db, ctx.householdId),
  ]);
  const kalem = one(sp.kalem);
  const item = catalog.find((c) => c.id === kalem || c.slug === kalem);
  const qty = Number(one(sp.miktar));
  return (
    <div>
      <PageHeader title="Stoğa ekle" description="Her parti (farklı tarih ya da konum) ayrı bir lottur." />
      <LotForm
        catalog={catalog}
        products={products}
        locations={locations.map((l) => ({ id: l.id, name: l.name }))}
        today={todayInTz(ctx.household.timezone)}
        link={aiEnabled() ? { householdId: ctx.householdId, focus: one(sp.baglanti) === "1" } : null}
        initial={
          item
            ? {
                catalogItemId: item.id,
                unit: item.unit,
                dateType: item.dateTypeDefault,
                quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
                locationId: one(sp.konum) ?? null,
                orderLineId: one(sp.siparis) ?? null,
              }
            : { locationId: one(sp.konum) ?? null, orderLineId: one(sp.siparis) ?? null }
        }
      />
    </div>
  );
}
