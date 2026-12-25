import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { ListFitCard } from "@/components/list/list-fit";
import { type ListRow, ShoppingList } from "@/components/list/shopping-list";
import { canWrite, requireMember } from "@/lib/dal";
import { diffDays, todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { stockOptions } from "@/lib/services/catalog-options";
import { listLocations } from "@/lib/services/inventory";
import { listPageRows } from "@/lib/services/list";
import { listFits } from "@/lib/services/list-fit";
import { loadHouseholdModel } from "@/lib/services/model";
import { applyRotationAutopilot } from "@/lib/services/rotation-autopilot";

export const metadata: Metadata = { title: "Alışveriş listesi" };

/** Stoğa eklenmeyen kalem bu kadar gün "Alınanlar"da bekler, sonra geçmişe geçer. */
const BOUGHT_DAYS = 14;

export default async function ListPage() {
  const ctx = await requireMember("/liste");
  const today = todayInTz(ctx.household.timezone);
  const writable = canWrite(ctx.role);
  // Döner kiler otomatik pilotu: yeni ayın ilk açılışında o ayın yenileme miktarları eklenir (yalnızca düzenleyiciler)
  const autopilot = writable
    ? await applyRotationAutopilot(db, ctx.householdId, ctx.user.id, today).catch((err: unknown) => {
        console.error("[liste] döner kiler otomatik pilotu", err);
        return null;
      })
    : null;
  const [{ open, bought }, catalog, locations] = await Promise.all([
    listPageRows(db, ctx.householdId),
    writable ? stockOptions(db, ctx.householdId) : Promise.resolve([]),
    writable ? listLocations(db, ctx.householdId) : Promise.resolve([]),
  ]);
  // Yalnızca plandan eklenmiş satır varsa: hane modeli boşuna okunmaz
  const fits = writable && open.some(({ li }) => li.planId && li.catalogItemId) ? await listFits(db, await loadHouseholdModel(db, ctx.householdId), today) : [];
  const items: ListRow[] = [...open, ...bought].map(({ li, priority, stocked }) => {
    const checkedOn = li.checked && li.checkedAt ? todayInTz(ctx.household.timezone, li.checkedAt) : null;
    return {
      id: li.id,
      catalogItemId: li.catalogItemId,
      title: li.title,
      quantity: li.quantity,
      unit: li.unit,
      store: li.store,
      link: li.link,
      note: li.note,
      checked: li.checked,
      checkedOn,
      stocked,
      past: li.checked && (stocked || !checkedOn || diffDays(checkedOn, today) >= BOUGHT_DAYS),
      priority: priority ?? null,
    };
  });
  return (
    <div data-wide>
      <PageHeader title="Alışveriş listesi" description={open.length ? `${open.length} kalem alınacak · hane üyeleriyle ortak` : "Hane üyeleriyle ortak liste"} />
      {autopilot && autopilot.added + autopilot.updated > 0 ? (
        <p role="status" className="mb-3 rounded-xl border bg-muted p-3 text-sm">
          Döner kiler otomatik pilotu bu ayın yenileme miktarlarını ekledi ({autopilot.added + autopilot.updated} kalem).
        </p>
      ) : null}
      <ListFitCard fits={fits} />
      <ShoppingList items={items} writable={writable} today={today} catalog={catalog} locations={locations.map((l) => ({ id: l.id, name: l.name }))} />
    </div>
  );
}
