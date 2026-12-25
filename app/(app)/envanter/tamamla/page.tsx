import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { ProductFill } from "@/components/inventory/product-fill";
import { Button } from "@/components/ui/button";
import { aiEnabled } from "@/lib/ai/quota";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { fillRow } from "@/lib/inventory/fill";
import { listLots } from "@/lib/services/inventory";

export const metadata: Metadata = { title: "Bilgileri tamamla" };

export default async function FillPage() {
  const ctx = await requireMember("/envanter/tamamla");
  if (!canWrite(ctx.role) || !aiEnabled()) redirect("/envanter");
  const lots = await listLots(db, ctx.householdId, todayInTz(ctx.household.timezone));
  const rows = lots.flatMap((l) => fillRow(l) ?? []).filter((r) => r.category === "Gıda");
  return (
    <div className="space-y-4">
      <PageHeader title="Bilgileri tamamla" description="Yapay zekâ ürünleri market sitelerinde arar: tam ad, gram ve kalori dolar. Siz onaylamadan kayıt değişmez." />
      {rows.length ? (
        <ProductFill key={ctx.householdId} householdId={ctx.householdId} rows={rows} />
      ) : (
        <div className="rounded-[1.375rem] border border-dashed p-6 text-center">
          <p className="font-medium">Tamamlanacak ürün kalmadı.</p>
          <Button asChild variant="outline" className="mt-4 h-12">
            <Link href="/envanter">Envantere dön</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
