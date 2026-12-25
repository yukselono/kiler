import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { LotForm } from "@/components/inventory/lot-form";
import { aiEnabled } from "@/lib/ai/quota";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { catalogOptions, productOptions } from "@/lib/services/catalog-options";
import { listLocations } from "@/lib/services/inventory";
import { getLot } from "@/lib/services/lots";

export const metadata: Metadata = { title: "Lotu düzenle" };

export default async function EditLotPage({ params, searchParams }: PageProps<"/envanter/[id]/duzenle">) {
  const { id } = await params;
  const { baglanti } = await searchParams;
  const ctx = await requireMember(`/envanter/${id}/duzenle`);
  if (!canWrite(ctx.role)) redirect(`/envanter/${id}`);
  const l = await getLot(db, ctx.householdId, id);
  if (!l) notFound();
  const [catalog, products, locations] = await Promise.all([
    catalogOptions(db, ctx.householdId),
    productOptions(db, ctx.householdId),
    listLocations(db, ctx.householdId),
  ]);
  return (
    <div>
      <PageHeader title="Lotu düzenle" />
      <LotForm
        catalog={catalog}
        products={products}
        locations={locations.map((x) => ({ id: x.id, name: x.name }))}
        today={todayInTz(ctx.household.timezone)}
        link={aiEnabled() ? { householdId: ctx.householdId, focus: baglanti === "1" } : null}
        initial={{
          id: l.id,
          version: l.version,
          catalogItemId: l.catalogItemId,
          productId: l.productId,
          locationId: l.locationId,
          quantity: l.quantity,
          unit: l.unit,
          dateType: l.dateType,
          expiresOn: l.expiresOn,
          datePrecision: l.datePrecision,
          status: l.status,
          useWithinDaysAfterOpen: l.useWithinDaysAfterOpen,
          price: l.price,
          note: l.note,
        }}
      />
    </div>
  );
}
