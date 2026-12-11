/**
 * Değişiklik kuyruğu (SPEC §10.3): her değişiklik önce Dexie'ye iyimser olarak yazılır, sonra
 * `{ id, entity, op, lotId, patch, baseVersion, at }` biçiminde kuyruğa eklenir. Değerler mutlaktır
 * ({quantity: 3}, {status: "consumed"}, {locationId}); tekrar gönderim aynı sonucu verir.
 * Lot ve ürün kimlikleri burada (istemcide) üretilir.
 */
import { applyLotPatch, canCoalesce, coalesceUpdates, lotFromCreate } from "@/lib/sync/merge";
import {
  type LotCreatePayload,
  type LotPatchPayload,
  type LotSyncAction,
  mutationLotId,
  type ProductCreatePayload,
  type SyncMutation,
  syncMutationSchema,
} from "@/lib/sync/protocol";
import type { KilerOfflineDb, OfflineLot, QueuedMutation } from "./db";

export interface QueueContext {
  db: KilerOfflineDb;
  householdId: string;
  userId: string;
  /** Hanenin saat dilimindeki bugün ('YYYY-MM-DD'): "açıldı" gibi tarihli varsayılanlar için */
  today: string;
  now?: () => Date;
}

type EnqueueListener = (householdId: string) => void;
const enqueueListeners = new Set<EnqueueListener>();

/** Kuyruğa her ekleme sonrası çağrılır (senkron motoru "bağlantı varsa hemen gönder" için dinler). */
export function onEnqueue(listener: EnqueueListener): () => void {
  enqueueListeners.add(listener);
  return () => enqueueListeners.delete(listener);
}

export function newId(): string {
  return crypto.randomUUID();
}

/**
 * Mutasyonu doğrular, yerel depoya iyimser olarak uygular ve kuyruğa ekler (tek işlemde).
 * Art arda yalnızca-miktar güncellemeleri son kayıtla birleştirilir (bkz. `canCoalesce`).
 */
export async function enqueue(ctx: QueueContext, mutation: SyncMutation): Promise<void> {
  const m = syncMutationSchema.parse(mutation);
  const { db, householdId, userId, today } = ctx;
  const nowMs = (ctx.now?.() ?? new Date()).getTime();
  await db.transaction("rw", [db.queue, db.lots, db.products], async () => {
    if (m.entity === "lot" && m.op === "update") {
      const lot = await db.lots.get(m.lotId);
      if (lot) await db.lots.put(applyLotPatch(lot, m.patch, m.at, today));
    } else if (m.entity === "lot" && m.op === "create") {
      if (!(await db.lots.get(m.lotId))) await db.lots.put(lotFromCreate(m.lotId, m.patch, m.at));
    } else if (m.entity === "product") {
      if (!(await db.products.get(m.productId))) {
        await db.products.put({ id: m.productId, householdId, ...m.patch, updatedAt: m.at });
      }
    }

    const last = await db.queue.where("householdId").equals(householdId).last();
    if (last?.seq != null && canCoalesce(last, m, nowMs)) {
      await db.queue.update(last.seq, { mutation: coalesceUpdates(last.mutation, m) });
      return;
    }
    const entry: QueuedMutation = {
      id: m.id,
      householdId,
      userId,
      lotId: mutationLotId(m),
      mutation: m,
      createdAt: new Date(nowMs).toISOString(),
      sending: 0,
      attempts: 0,
      lastError: null,
    };
    await db.queue.add(entry);
  });
  for (const l of enqueueListeners) l(householdId);
}

function at(ctx: QueueContext): string {
  return (ctx.now?.() ?? new Date()).toISOString();
}

/** Lot güncellemesi; `baseVersion` lotun yerelde görülen (sunucu) sürümüdür. */
export async function queueLotUpdate(ctx: QueueContext, lot: Pick<OfflineLot, "id" | "version">, patch: LotPatchPayload, action?: LotSyncAction) {
  await enqueue(ctx, {
    id: newId(),
    entity: "lot",
    op: "update",
    lotId: lot.id,
    patch,
    baseVersion: lot.version,
    ...(action ? { action } : {}),
    at: at(ctx),
  });
}

/** Yeni lot; kimliği döner. `settleList`: stoğa yeni giren ürün, alışveriş listesindeki karşılığı işaretlensin. */
export async function queueLotCreate(
  ctx: QueueContext,
  patch: LotCreatePayload,
  { lotId = newId(), settleList = false }: { lotId?: string; settleList?: boolean } = {},
): Promise<string> {
  await enqueue(ctx, { id: newId(), entity: "lot", op: "create", lotId, patch, ...(settleList ? { settleList } : {}), at: at(ctx) });
  return lotId;
}

/** Yeni ürün (barkodla eklenen); kimliği döner. Lot kaydından ÖNCE kuyruğa girmelidir. */
export async function queueProductCreate(ctx: QueueContext, patch: ProductCreatePayload, productId: string = newId()): Promise<string> {
  await enqueue(ctx, { id: newId(), entity: "product", op: "create", productId, patch, at: at(ctx) });
  return productId;
}

/**
 * Lotun bir kısmını farklı tarihle ayırır: asıl lotun miktarı azalır (mutlak değer), ayrılan adetler
 * aynı kalem/ürün/konumda yeni bir lot olur. Yeni lotun kimliği döner.
 */
export async function queueLotSplit(
  ctx: QueueContext,
  lot: OfflineLot,
  units: number,
  date: Pick<LotCreatePayload, "dateType" | "expiresOn" | "datePrecision">,
): Promise<string> {
  const remaining = Math.round((lot.quantity - units) * 1000) / 1000;
  if (!(units > 0) || !(remaining > 0)) throw new Error("Ayrılacak miktar lotun miktarından az olmalı.");
  await queueLotUpdate(ctx, lot, { quantity: remaining });
  return queueLotCreate(ctx, {
    catalogItemId: lot.catalogItemId,
    productId: lot.productId,
    locationId: lot.locationId,
    quantity: units,
    unit: lot.unit,
    dateType: date.dateType,
    expiresOn: date.expiresOn ?? null,
    datePrecision: date.expiresOn ? (date.datePrecision ?? "month") : null,
    status: lot.status === "opened" ? "active" : lot.status,
    acquiredOn: lot.acquiredOn,
    note: lot.note,
  });
}

/** Bu hanenin bekleyen kayıtları (gönderim sırasıyla). */
export async function pendingFor(db: KilerOfflineDb, householdId: string): Promise<QueuedMutation[]> {
  return db.queue.where("householdId").equals(householdId).toArray();
}
