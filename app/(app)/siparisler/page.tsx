import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { OrderList, type OrderView } from "@/components/list/orders";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { listOrders } from "@/lib/services/orders";

export const metadata: Metadata = { title: "Siparişler" };

export default async function OrdersPage() {
  const ctx = await requireMember("/siparisler");
  const rows = await listOrders(db, ctx.householdId);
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
      <OrderList orders={orders} writable={canWrite(ctx.role)} today={todayInTz(ctx.household.timezone)} />
    </div>
  );
}
