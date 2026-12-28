/**
 * "Son hareketler" (SPEC §5.17): hanenin stok hareketleri, en yeniden eskiye, sayfa sayfa. Kaynak `audit_log`
 * (lot ekleme, tüketme, taşıma, güncelleme ve tablo içe aktarma); kişi ve türe göre süzülebilir.
 */
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { ACTIVITY_ACTIONS, type ActivityEntry, type ActivityKind, describeActivity } from "@/lib/activity/describe";
import type { Db } from "@/lib/db/client";
import { auditLog, catalogItem, location, lot, membership, product, user } from "@/lib/db/schema";
import { productTitle } from "@/lib/inventory/title";

export const ACTIVITY_PAGE_SIZE = 50;

export interface ActivityQuery {
  /** Bu kayıttan daha eskiler (sayfalama) */
  before?: number | null;
  userId?: string | null;
  kind?: ActivityKind | null;
  limit?: number;
}

export interface ActivityPage {
  entries: ActivityEntry[];
  /** Sonraki sayfa için `before`; yoksa null */
  nextBefore: number | null;
}

/**
 * Tür süzgeci, `describeActivity` ile aynı ayrımı SQL'de yapar: yalnızca konumu değişen kayıt (geri alma, formdan
 * konum değişikliği) taşıma; durumu tüketildi / atıldı / bağışlandı olan ya da miktarı düşen kayıt tüketimdir.
 */
function kindFilter(kind: ActivityKind) {
  const c = auditLog.change;
  const moveOnly = sql`(${auditLog.action} = 'move' or (${c} ? 'locationId' and (${c} - 'locationId') = '{}'::jsonb))`;
  const used = sql`((${c} -> 'status' ->> 'to') in ('consumed', 'discarded', 'donated') or (${auditLog.action} = 'consume' and ${c} ? 'quantity'))`;
  const changes = inArray(auditLog.action, ["update", "sync", "consume", "move"]);
  switch (kind) {
    case "ekleme":
      return inArray(auditLog.action, ACTIVITY_ACTIONS.ekleme);
    case "tasima":
      return and(changes, moveOnly);
    case "tuketim":
      return and(changes, sql`not ${moveOnly}`, used);
    case "guncelleme":
      return or(eq(auditLog.action, "merge"), and(changes, sql`not ${moveOnly}`, sql`not ${used}`));
  }
}

export async function listActivity(db: Db, householdId: string, q: ActivityQuery = {}): Promise<ActivityPage> {
  const limit = Math.min(Math.max(q.limit ?? ACTIVITY_PAGE_SIZE, 1), 200);
  const actions = [...new Set(Object.values(ACTIVITY_ACTIONS).flat())];
  const rows = await db
    .select({
      log: auditLog,
      userName: user.name,
      userEmail: user.email,
      itemName: catalogItem.name,
      productBrand: product.brand,
      productName: product.name,
      unit: lot.unit,
    })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.userId))
    .leftJoin(lot, and(eq(auditLog.entity, "lot"), eq(sql`${lot.id}::text`, auditLog.entityId), eq(lot.householdId, householdId)))
    .leftJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
    .leftJoin(product, eq(product.id, lot.productId))
    .where(
      and(
        eq(auditLog.householdId, householdId),
        inArray(auditLog.entity, ["lot", "import"]),
        inArray(auditLog.action, actions),
        q.kind ? kindFilter(q.kind) : undefined,
        q.userId ? eq(auditLog.userId, q.userId) : undefined,
        q.before ? lt(auditLog.id, q.before) : undefined,
      ),
    )
    .orderBy(desc(auditLog.id))
    .limit(limit + 1);

  const locations = await db.select({ id: location.id, name: location.name }).from(location).where(eq(location.householdId, householdId));
  const locName = new Map(locations.map((l) => [l.id, l.name]));
  const page = rows.slice(0, limit);
  const entries = page.map((r) =>
    describeActivity(
      {
        id: r.log.id,
        at: r.log.at,
        userId: r.log.userId,
        who: r.userName || r.userEmail || null,
        entity: r.log.entity,
        entityId: r.log.entityId,
        action: r.log.action,
        change: r.log.change,
        title: r.productName ? productTitle({ brand: r.productBrand, name: r.productName }) : (r.itemName ?? null),
        unit: r.unit ?? null,
      },
      { locationName: (id) => locName.get(id) ?? null },
    ),
  );
  return { entries, nextBefore: rows.length > limit ? (page.at(-1)?.log.id ?? null) : null };
}

/** Kişi süzgeci için hanenin üyeleri (ad, yoksa e-posta). */
export async function activityMembers(db: Db, householdId: string) {
  const rows = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.householdId, householdId));
  return rows.map((r) => ({ id: r.id, label: r.name || r.email })).sort((a, b) => a.label.localeCompare(b.label, "tr"));
}
