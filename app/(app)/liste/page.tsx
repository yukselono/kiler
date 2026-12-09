import { and, eq, gte, or, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { type ListRow, ShoppingList } from "@/components/list/shopping-list";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { catalogItem, listItem } from "@/lib/db/schema";

export const metadata: Metadata = { title: "Alışveriş listesi" };

export default async function ListPage() {
  const ctx = await requireMember("/liste");
  const rows = await db
    .select({ li: listItem, priority: catalogItem.defaultPriority })
    .from(listItem)
    .leftJoin(catalogItem, eq(catalogItem.id, listItem.catalogItemId))
    .where(and(eq(listItem.householdId, ctx.householdId), or(eq(listItem.checked, false), gte(listItem.checkedAt, sql`now() - interval '14 days'`))));
  const items: ListRow[] = rows.map(({ li, priority }) => ({
    id: li.id,
    catalogItemId: li.catalogItemId,
    title: li.title,
    quantity: li.quantity,
    unit: li.unit,
    store: li.store,
    link: li.link,
    note: li.note,
    checked: li.checked,
    priority: priority ?? null,
  }));
  const open = items.filter((i) => !i.checked).length;
  return (
    <div>
      <PageHeader title="Alışveriş listesi" description={open ? `${open} kalem alınacak · hane üyeleriyle ortak` : "Hane üyeleriyle ortak liste"} />
      <ShoppingList items={items} writable={canWrite(ctx.role)} today={todayInTz(ctx.household.timezone)} />
    </div>
  );
}

