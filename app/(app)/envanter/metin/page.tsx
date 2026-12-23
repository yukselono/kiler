import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { PasteApp } from "@/components/paste/paste-app";
import { aiEnabled } from "@/lib/ai/quota";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { stockOptions } from "@/lib/services/catalog-options";
import { listLocations } from "@/lib/services/inventory";

export const metadata: Metadata = { title: "Nottan güncelle" };

export default async function PastePage() {
  const ctx = await requireMember("/envanter/metin");
  if (!canWrite(ctx.role)) redirect("/envanter");
  const [catalog, locations] = await Promise.all([stockOptions(db, ctx.householdId), listLocations(db, ctx.householdId)]);
  return (
    <div className="space-y-4">
      <PageHeader title="Nottan güncelle" description="Rafta sayıp not ettiklerinizi yapıştırın: kayıtlı ürünler güncellenir, olmayanlar eklenir." />
      <PasteApp
        key={ctx.householdId}
        today={todayInTz(ctx.household.timezone)}
        ai={aiEnabled()}
        catalog={catalog.map((c) => ({ id: c.id, name: c.name, category: c.category }))}
        locations={locations.map((l) => ({ id: l.id, name: l.name }))}
      />
    </div>
  );
}
