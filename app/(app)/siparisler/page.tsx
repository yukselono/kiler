import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { OrderList, type OrderView } from "@/components/list/orders";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { catalogOptions } from "@/lib/services/catalog-options";
import { listLocations } from "@/lib/services/inventory";
import { listOrders } from "@/lib/services/orders";

export const metadata: Metadata = { title: "Siparişler" };

export default async function OrdersPage() {
  const ctx = await requireMember("/siparisler");
  const writable = canWrite(ctx.role);
  const [rows, catalog, locations] = await Promise.all([
    listOrders(db, ctx.householdId),
    writable ? catalogOptions(db, ctx.householdId) : Promise.resolve([]),
    writable ? listLocations(db, ctx.householdId) : Promise.resolve([]),
  ]);
  const orders: OrderView[] = rows.map(({ order: o, lines }) => ({
    id: o.id,
    site: o.site,
    orderNo: o.orderNo,
    orderedOn: o.orderedOn,
    status: o.status,
    note: o.note,
    lines: lines.map(({ line: l, item }) => ({
      id: l.id,
      title: l.title,
      quantity: l.quantity,
      amount: l.amount,
      eta: l.eta,
      receivedOn: l.receivedOn,
      catalogItemId: l.catalogItemId,
      itemName: item?.name ?? null,
    })),
  }));
  return (
    <div>
      <PageHeader title="Siparişler" description="Teslim günü gelince tarihleri girip stoğa ekleyin." />
      <OrderList
        orders={orders}
        writable={writable}
        today={todayInTz(ctx.household.timezone)}
        catalog={catalog
          // Görevler stoğa girmez
          .filter((c) => c.category !== "Yapılacak")
          .map((c) => ({
            id: c.id,
            name: c.name,
            category: c.category,
            unit: c.unit,
            dateTypeDefault: c.dateTypeDefault,
            packSize: c.packSize,
            packUnit: c.packUnit,
          }))}
        locations={locations.map((l) => ({ id: l.id, name: l.name }))}
      />
    </div>
  );
}
