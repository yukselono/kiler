/**
 * Envanter sorguları: lot listesi (kalem, ürün, konum ile) ve lot detayı (geçmişiyle).
 */
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { auditLog, catalogItem, check, location, lot, product, user } from "@/lib/db/schema";
import { dateStatus, type DateStatus, daysLeft, effectiveExpiry } from "@/lib/inventory/status";
import { productTitle } from "@/lib/inventory/title";

export interface InventoryFilters {
  category?: string | null;
  locationId?: string | null; // "none" → konumsuz
  dateStatus?: DateStatus | null;
  priority?: string | null;
  q?: string | null;
  includeInactive?: boolean;
}

export async function listLots(db: Db, householdId: string, today: string, f: InventoryFilters = {}) {
  const statusFilter = f.includeInactive ? undefined : inArray(lot.status, ["active", "opened", "in_bag"]);
  const rows = await db
    .select({ lot, item: catalogItem, product, location })
    .from(lot)
    .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
    .leftJoin(product, eq(product.id, lot.productId))
    .leftJoin(location, eq(location.id, lot.locationId))
    .where(
      and(
        eq(lot.householdId, householdId),
        statusFilter,
        f.category ? eq(catalogItem.category, f.category) : undefined,
        f.locationId === "none" ? isNull(lot.locationId) : f.locationId ? eq(lot.locationId, f.locationId) : undefined,
      ),
    )
    .orderBy(asc(catalogItem.sort), asc(catalogItem.name), asc(lot.expiresOn));

  const q = f.q?.trim().toLocaleLowerCase("tr");
  return rows
    .map((r) => {
      const status = dateStatus(r.lot, today);
      return {
        ...r,
        title: r.product ? productTitle(r.product) : r.item.name,
        dateStatus: status,
        daysLeft: daysLeft(r.lot, today),
        effectiveExpiry: effectiveExpiry(r.lot),
      };
    })
    .filter((r) => (f.dateStatus ? r.dateStatus === f.dateStatus : true))
    .filter((r) => (f.priority ? r.item.defaultPriority === f.priority : true))
    .filter((r) =>
      q
        ? `${r.title} ${r.item.name} ${r.item.category} ${r.location?.name ?? ""}`.toLocaleLowerCase("tr").includes(q)
        : true,
    );
}

export type InventoryRow = Awaited<ReturnType<typeof listLots>>[number];

/** "Önce bunu tüket": tarihi en yakın etkin lotlar (FIFO). */
export function consumeFirst(rows: InventoryRow[], limit = 6) {
  return rows
    .filter((r) => r.effectiveExpiry && r.lot.status !== "in_bag" && (r.daysLeft ?? 0) >= 0)
    .sort((a, b) => (a.effectiveExpiry! < b.effectiveExpiry! ? -1 : 1))
    .slice(0, limit);
}

export async function getLotDetail(db: Db, householdId: string, lotId: string) {
  const [row] = await db
    .select({ lot, item: catalogItem, product, location })
    .from(lot)
    .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
    .leftJoin(product, eq(product.id, lot.productId))
    .leftJoin(location, eq(location.id, lot.locationId))
    .where(and(eq(lot.id, lotId), eq(lot.householdId, householdId)));
  if (!row) return null;
  const history = await db
    .select({ log: auditLog, userName: user.name, userEmail: user.email })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.userId))
    .where(and(eq(auditLog.householdId, householdId), eq(auditLog.entity, "lot"), eq(auditLog.entityId, lotId)))
    .orderBy(desc(auditLog.at))
    .limit(50);
  const checks = await db
    .select()
    .from(check)
    .where(and(eq(check.householdId, householdId), eq(check.lotId, lotId)));
  return { ...row, history, checks };
}

export async function listLocations(db: Db, householdId: string) {
  return db.select().from(location).where(eq(location.householdId, householdId)).orderBy(asc(location.sort), asc(location.name));
}

/** Haneye görünür ürünler (genel + haneye ait), bir kalem için. */
export async function listProductsForItem(db: Db, householdId: string, catalogItemId: string) {
  return db
    .select()
    .from(product)
    .where(
      and(eq(product.catalogItemId, catalogItemId), or(isNull(product.householdId), eq(product.householdId, householdId))),
    )
    .orderBy(asc(product.name));
}
