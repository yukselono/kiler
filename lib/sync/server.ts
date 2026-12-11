/**
 * Sunucu tarafı senkron (SPEC §10.3): mutasyonları sırayla uygular, `since`'ten beri değişenleri toplar.
 *
 * Next.js'e (çerez, başlık) bağlı değildir: `app/api/sync/route.ts` kimliği ve haneyi doğrulayıp
 * buraya verir; testler (tests/sync) PGlite ile doğrudan çağırır. Bu yüzden "server-only" içe
 * aktarılmaz — yine de yalnızca sunucu kodundan kullanın (veritabanına yazar).
 */
import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { auditLog, catalogItem, type CatalogItem, location, type Location, lot, type Lot, product, type Product } from "@/lib/db/schema";
import type { SettledListItem } from "@/lib/list-settle";
import { settleListForLot } from "@/lib/services/list";
import { createLot, getLot, updateLot } from "@/lib/services/lots";
import { loadCatalog } from "@/lib/services/model";
import { isTransientDbError, rejectionMessage } from "./errors";
import { clampMutationTime, filterConflicts, sinceWithSkew } from "./merge";
import {
  ACTIVE_LOT_STATUSES,
  emptyChanges,
  FULL_SNAPSHOT_RECENT_DAYS,
  type ProductCreatePayload,
  type SyncCatalogItem,
  type SyncChanges,
  type SyncConflict,
  type SyncErrorBody,
  type SyncLocation,
  type SyncLot,
  type SyncMutation,
  syncMutationSchema,
  type SyncProduct,
  type SyncRejection,
  type SyncRequest,
  type SyncResponse,
} from "./protocol";

export type SyncRole = "owner" | "editor" | "viewer";

/** Kimliği ve üyeliği doğrulanmış istek sahibi. */
export interface SyncActor {
  userId: string;
  householdId: string;
  role: SyncRole;
}

export interface ApplyResult {
  applied: string[];
  conflicts: SyncConflict[];
  rejected: SyncRejection[];
  /** Eklenen lotların karşıladığı alışveriş listesi satırları */
  settled: SettledListItem[];
  /** Geçici bir hata yüzünden yarıda kesildiyse o hata; kalan mutasyonlar ne uygulandı ne reddedildi. */
  aborted: unknown;
  /** Çakışan ya da reddedilen lotlar: güncel halleri yanıtta her durumda gönderilir. */
  touchedLotIds: Set<string>;
}

/* ------------------------------------------------------------------ */
/* Mutasyonları uygulama                                               */
/* ------------------------------------------------------------------ */

/**
 * Mutasyonları geldiği sırayla, her birini kendi işleminde (transaction) uygular.
 * Kalıcı hata yalnızca o mutasyonu reddeder; geçici hata (bağlantı vb.) işlemi durdurur.
 */
export async function applyMutations(db: Db, actor: SyncActor, raw: readonly unknown[], now: Date = new Date()): Promise<ApplyResult> {
  const result: ApplyResult = { applied: [], conflicts: [], rejected: [], settled: [], aborted: null, touchedLotIds: new Set() };
  for (let i = 0; i < raw.length; i++) {
    const parsed = syncMutationSchema.safeParse(raw[i]);
    if (!parsed.success) {
      const ids = looseIds(raw[i], i);
      result.rejected.push({ ...ids, error: rejectionMessage(parsed.error) });
      if (ids.lotId) result.touchedLotIds.add(ids.lotId);
      continue;
    }
    const m = parsed.data;
    try {
      const { conflict, settled } = await db.transaction((tx) => applyOne(tx, actor, m, now));
      result.applied.push(m.id);
      if (settled) result.settled.push(...settled);
      if (conflict) {
        result.conflicts.push(conflict);
        result.touchedLotIds.add(conflict.lotId);
      }
    } catch (err) {
      if (isTransientDbError(err)) {
        result.aborted = err;
        break;
      }
      result.rejected.push({
        mutationId: m.id,
        lotId: m.entity === "lot" ? m.lotId : null,
        productId: m.entity === "product" ? m.productId : null,
        error: rejectionMessage(err),
      });
      if (m.entity === "lot") result.touchedLotIds.add(m.lotId);
    }
  }
  return result;
}

interface Applied {
  conflict?: SyncConflict;
  settled?: SettledListItem[];
}

async function applyOne(db: Db, actor: SyncActor, m: SyncMutation, now: Date): Promise<Applied> {
  const at = clampMutationTime(m.at, now);
  const hh = actor.householdId;

  if (m.entity === "product") {
    await createProductFromSync(db, hh, m.productId, m.patch);
    return {};
  }

  if (m.op === "create") {
    // Ürün kaydı reddedildiyse (ya da hiç gelmediyse) lot yine de kalem üzerinden eklenir.
    let productId = m.patch.productId ?? null;
    if (productId && !(await productVisible(db, hh, productId))) productId = null;
    const resent = !!(await getLot(db, hh, m.lotId)); // tekrar gönderim listeyi ikinci kez düşürmesin
    const created = await createLot(db, hh, actor.userId, { ...m.patch, id: m.lotId, productId });
    return m.settleList && !resent ? { settled: await settleListForLot(db, hh, actor.userId, created) } : {};
  }

  const before = await getLot(db, hh, m.lotId);
  if (!before) throw new Error("Lot bulunamadı.");
  const { conflicts } = await updateLot(db, hh, actor.userId, m.lotId, m.patch, {
    baseVersion: m.baseVersion ?? undefined,
    action: m.action ?? "sync",
    at,
  });
  if (conflicts.length === 0 || m.baseVersion == null) return {};
  const auditRows = await db
    .select({ change: auditLog.change, version: auditLog.version, userId: auditLog.userId })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.householdId, hh),
        eq(auditLog.entity, "lot"),
        eq(auditLog.entityId, m.lotId),
        gt(auditLog.version, m.baseVersion),
      ),
    );
  const fields = filterConflicts({
    conflicts,
    auditRows,
    baseVersion: m.baseVersion,
    userId: actor.userId,
    before: before as unknown as Record<string, unknown>,
    patch: m.patch as Record<string, unknown>,
  });
  return fields.length ? { conflict: { mutationId: m.id, lotId: m.lotId, fields } } : {};
}

async function productVisible(db: Db, householdId: string, productId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: product.id })
    .from(product)
    .where(and(eq(product.id, productId), or(isNull(product.householdId), eq(product.householdId, householdId))));
  return !!row;
}

/** Tur modunda barkodla eklenen ürün. Kimlik istemciden gelir; tekrar gönderim var olanı korur. */
async function createProductFromSync(db: Db, householdId: string, productId: string, p: ProductCreatePayload) {
  if (p.catalogItemId) {
    const [c] = await db
      .select({ householdId: catalogItem.householdId })
      .from(catalogItem)
      .where(eq(catalogItem.id, p.catalogItemId));
    if (!c || (c.householdId && c.householdId !== householdId)) throw new Error("Katalog kalemi bulunamadı.");
  }
  await db
    .insert(product)
    .values({
      id: productId,
      householdId,
      catalogItemId: p.catalogItemId,
      brand: p.brand,
      name: p.name,
      barcode: p.barcode,
      packSize: p.packSize,
      packUnit: p.packUnit,
      imageUrl: p.imageUrl,
      source: p.source,
      kcalPerPack: p.kcalPerPack ?? null,
      valveType: p.valveType ?? null,
    })
    .onConflictDoNothing({ target: product.id });
  const [row] = await db.select({ householdId: product.householdId }).from(product).where(eq(product.id, productId));
  if (!row || row.householdId !== householdId) throw new Error("Ürün kaydedilemedi.");
}

function looseIds(item: unknown, index: number): Omit<SyncRejection, "error"> {
  const o = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.length <= 64 ? v : null);
  return { mutationId: str(o.id) ?? `#${index}`, lotId: str(o.lotId), productId: str(o.productId) };
}

/* ------------------------------------------------------------------ */
/* Değişiklikleri toplama                                              */
/* ------------------------------------------------------------------ */

/**
 * `since` null → tam görüntü: etkin lotlar + son 30 günde değişen (tüketilmiş vb.) lotlar, tüm konumlar,
 * katalog (`loadCatalog`) ve hanenin ürünleri (+ lotlarının bağlı olduğu genel ürünler).
 * Aksi halde `updatedAt > since − pay` olan satırlar. Konumlar her zaman eksiksizdir.
 */
export async function collectChanges(
  db: Db,
  householdId: string,
  since: string | null,
  opts: { now: Date; extraLotIds?: Iterable<string> },
): Promise<SyncChanges> {
  const sinceDate = sinceWithSkew(since, opts.now);
  const full = sinceDate === null;
  const recentCutoff = new Date(opts.now.getTime() - FULL_SNAPSHOT_RECENT_DAYS * 86_400_000);

  const lotRows: Lot[] = await db
    .select()
    .from(lot)
    .where(
      and(
        eq(lot.householdId, householdId),
        full ? or(inArray(lot.status, [...ACTIVE_LOT_STATUSES]), gt(lot.updatedAt, recentCutoff)) : gt(lot.updatedAt, sinceDate),
      ),
    );
  const have = new Set(lotRows.map((r) => r.id));
  const extra = [...(opts.extraLotIds ?? [])].filter((id) => !have.has(id));
  if (extra.length) {
    lotRows.push(...(await db.select().from(lot).where(and(eq(lot.householdId, householdId), inArray(lot.id, extra)))));
  }

  const locationRows = await db
    .select()
    .from(location)
    .where(eq(location.householdId, householdId))
    .orderBy(asc(location.sort), asc(location.name));

  const referenced = [...new Set(lotRows.map((r) => r.productId).filter((x): x is string => !!x))];
  const productRows: Product[] = await db
    .select()
    .from(product)
    .where(
      or(
        full ? eq(product.householdId, householdId) : and(eq(product.householdId, householdId), gt(product.updatedAt, sinceDate)),
        referenced.length
          ? and(inArray(product.id, referenced), or(isNull(product.householdId), eq(product.householdId, householdId)))
          : undefined,
      ),
    );

  let catalog: SyncCatalogItem[];
  if (full) {
    catalog = (await loadCatalog(db, householdId)).map((e) => toSyncCatalogItem(e.item));
  } else {
    const rows = await db
      .select()
      .from(catalogItem)
      .where(and(or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId)), gt(catalogItem.createdAt, sinceDate)))
      .orderBy(asc(catalogItem.sort), asc(catalogItem.name));
    catalog = rows.map(toSyncCatalogItem);
  }

  return {
    full,
    lots: lotRows.map(toSyncLot),
    locations: locationRows.map(toSyncLocation),
    catalog,
    products: productRows.map(toSyncProduct),
  };
}

/* ------------------------------------------------------------------ */
/* İstek işleme                                                        */
/* ------------------------------------------------------------------ */

export type SyncResult = { status: 200; body: SyncResponse } | { status: 403 | 503; body: SyncErrorBody };

/** Doğrulanmış bir senkron isteğini işler: önce gönder (mutasyonlar), sonra çek (değişiklikler). */
export async function handleSync(db: Db, actor: SyncActor, req: SyncRequest, clock: () => Date = () => new Date()): Promise<SyncResult> {
  if (req.mutations.length > 0 && actor.role === "viewer") {
    return { status: 403, body: { error: "İzleyiciler değişiklik yapamaz.", code: "read_only" } };
  }
  const result = await applyMutations(db, actor, req.mutations, clock());
  if (result.aborted) {
    console.error("[sync] geçici hata, kalan değişiklikler sonra denenecek:", result.aborted);
    return {
      status: 503,
      body: { error: "Sunucu şu anda değişiklikleri kaydedemiyor; daha sonra yeniden denenecek.", code: "unavailable", applied: result.applied },
    };
  }
  const serverTime = clock();
  const changes =
    req.pull === false
      ? emptyChanges()
      : await collectChanges(db, actor.householdId, req.since, { now: serverTime, extraLotIds: result.touchedLotIds });
  return {
    status: 200,
    body: {
      householdId: actor.householdId,
      applied: result.applied,
      conflicts: result.conflicts,
      rejected: result.rejected,
      ...(result.settled.length ? { settled: result.settled } : {}),
      changes,
      serverTime: serverTime.toISOString(),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Satır → tel biçimi                                                  */
/* ------------------------------------------------------------------ */

export function toSyncLot(r: Lot): SyncLot {
  return {
    id: r.id,
    catalogItemId: r.catalogItemId,
    productId: r.productId,
    locationId: r.locationId,
    quantity: r.quantity,
    unit: r.unit,
    dateType: r.dateType,
    expiresOn: r.expiresOn,
    datePrecision: r.datePrecision,
    status: r.status,
    openedOn: r.openedOn,
    useWithinDaysAfterOpen: r.useWithinDaysAfterOpen,
    acquiredOn: r.acquiredOn,
    note: r.note,
    needsCheck: r.needsCheck,
    lastVerifiedAt: r.lastVerifiedAt ? r.lastVerifiedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    version: r.version,
  };
}

export function toSyncLocation(r: Location): SyncLocation {
  return { id: r.id, name: r.name, qrToken: r.qrToken, sort: r.sort };
}

export function toSyncCatalogItem(r: CatalogItem): SyncCatalogItem {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    category: r.category,
    unit: r.unit,
    dateTypeDefault: r.dateTypeDefault,
    packSize: r.packSize,
    packUnit: r.packUnit,
    householdId: r.householdId,
    sort: r.sort,
  };
}

export function toSyncProduct(r: Product): SyncProduct {
  return {
    id: r.id,
    catalogItemId: r.catalogItemId,
    householdId: r.householdId,
    brand: r.brand,
    name: r.name,
    barcode: r.barcode,
    packSize: r.packSize,
    packUnit: r.packUnit,
    imageUrl: r.imageUrl,
    source: r.source,
    updatedAt: r.updatedAt.toISOString(),
  };
}
