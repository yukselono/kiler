import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { ReceiptApp } from "@/components/receipt/receipt-app";
import { Button } from "@/components/ui/button";
import { aiEnabled } from "@/lib/ai/quota";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { stockOptions } from "@/lib/services/catalog-options";
import { listLocations } from "@/lib/services/inventory";

export const metadata: Metadata = { title: "Fişten toplu ekle" };

export default async function ReceiptPage() {
  const ctx = await requireMember("/envanter/fis");
  if (!canWrite(ctx.role)) redirect("/envanter");
  const header = <PageHeader title="Fişten toplu ekle" description="Market fişinin fotoğrafından ya da PDF faturadan aldıklarınızı tek seferde stoğa ekleyin." />;
  if (!aiEnabled()) {
    return (
      <div className="space-y-4">
        {header}
        <p className="rounded-2xl border bg-card p-4 text-sm">Fotoğraftan okuma şu an kapalı. Ürünleri elle ya da barkodla ekleyebilirsiniz.</p>
        <Button asChild className="h-12">
          <Link href="/envanter/yeni">Elle ekle</Link>
        </Button>
      </div>
    );
  }
  const [catalog, locations] = await Promise.all([stockOptions(db, ctx.householdId), listLocations(db, ctx.householdId)]);
  return (
    <div className="space-y-4">
      {header}
      <ReceiptApp
        key={ctx.householdId}
        householdId={ctx.householdId}
        today={todayInTz(ctx.household.timezone)}
        catalog={catalog.map((c) => ({ id: c.id, name: c.name, category: c.category }))}
        locations={locations.map((l) => ({ id: l.id, name: l.name }))}
      />
    </div>
  );
}
