import { and, eq, gte, or, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { type ListRow, ShoppingList } from "@/components/list/shopping-list";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { catalogItem, listItem, lot } from "@/lib/db/schema";
import { applyRotationAutopilot } from "@/lib/services/rotation-autopilot";

export const metadata: Metadata = { title: "Alışveriş listesi" };

export default async function ListPage() {
  const ctx = await requireMember("/liste");
  const today = todayInTz(ctx.household.timezone);
  // Döner kiler otomatik pilotu: yeni ayın ilk açılışında o ayın yenileme miktarları eklenir (yalnızca düzenleyiciler)
  const autopilot = canWrite(ctx.role)
    ? await applyRotationAutopilot(db, ctx.householdId, ctx.user.id, today).catch((err: unknown) => {
        console.error("[liste] döner kiler otomatik pilotu", err);
        return null;
      })
    : null;
  const rows = await db
    .select({
      li: listItem,
      priority: catalogItem.defaultPriority,
      // Alındıktan sonra aynı kalemden lot eklendiyse satır stoğa girmiştir ("Stoğa ekle" yeniden önerilmez)
      stocked: sql<boolean>`exists (
        select 1 from ${lot}
        where ${lot.householdId} = ${listItem.householdId} and ${lot.catalogItemId} = ${listItem.catalogItemId}
          and ${lot.createdAt} >= ${listItem.checkedAt} - interval '1 minute'
      )`,
    })
    .from(listItem)
    .leftJoin(catalogItem, eq(catalogItem.id, listItem.catalogItemId))
    .where(and(eq(listItem.householdId, ctx.householdId), or(eq(listItem.checked, false), gte(listItem.checkedAt, sql`now() - interval '14 days'`))));
  const items: ListRow[] = rows.map(({ li, priority, stocked }) => ({
    id: li.id,
    catalogItemId: li.catalogItemId,
    title: li.title,
    quantity: li.quantity,
    unit: li.unit,
    store: li.store,
    link: li.link,
    note: li.note,
    checked: li.checked,
    stocked: li.checked && stocked,
    priority: priority ?? null,
  }));
  const open = items.filter((i) => !i.checked).length;
  return (
    <div>
      <PageHeader title="Alışveriş listesi" description={open ? `${open} kalem alınacak · hane üyeleriyle ortak` : "Hane üyeleriyle ortak liste"} />
      {autopilot && autopilot.added + autopilot.updated > 0 ? (
        <p role="status" className="mb-3 rounded-xl border bg-muted p-3 text-sm">
          Döner kiler otomatik pilotu bu ayın yenileme miktarlarını ekledi ({autopilot.added + autopilot.updated} kalem).
        </p>
      ) : null}
      <ShoppingList items={items} writable={canWrite(ctx.role)} today={today} />
    </div>
  );
}

