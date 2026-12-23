/** Siparişler (SPEC §5.7): sipariş + satırlar, teslim günü, "teslim alındı → tarihleri gir". */
import { and, asc, desc, eq, inArray, isNull, like, ne } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { pickByTitle } from "@/lib/plan/picks";
import { catalogItem, type ListItem, listItem, type Order, orderLine, orders } from "@/lib/db/schema";
import { optionalIsoDate } from "@/lib/schemas";
import { linkBoughtItem } from "@/lib/services/list";

export const orderLineSchema = z.object({
  title: z.string().trim().min(1, "Ürün adı gerekli.").max(200),
  quantity: z.number().positive().max(100_000).default(1),
  amount: z.number().min(0).max(10_000_000).nullish(),
  eta: optionalIsoDate,
  catalogItemId: z.string().uuid().nullish(),
});

export const orderSchema = z.object({
  site: z.string().trim().max(80).default(""),
  orderNo: z.string().trim().max(80).nullish(),
  orderedOn: optionalIsoDate,
  status: z.enum(["placed", "shipped", "delivered", "cancelled"]).default("placed"),
  note: z.string().trim().max(500).nullish(),
  lines: z.array(orderLineSchema).min(1, "En az bir satır gerekli.").max(200),
});
export type OrderInput = z.input<typeof orderSchema>;

export async function createOrder(db: Db, householdId: string, raw: OrderInput) {
  const data = orderSchema.parse(raw);
  const itemIds = data.lines.map((l) => l.catalogItemId).filter((x): x is string => !!x);
  if (itemIds.length) {
    const items = await db.select({ id: catalogItem.id, householdId: catalogItem.householdId }).from(catalogItem).where(inArray(catalogItem.id, itemIds));
    const ok = new Set(items.filter((i) => !i.householdId || i.householdId === householdId).map((i) => i.id));
    for (const l of data.lines) if (l.catalogItemId && !ok.has(l.catalogItemId)) l.catalogItemId = null;
  }
  return db.transaction(async (tx) => {
    const [o] = await tx
      .insert(orders)
      .values({
        householdId,
        site: data.site,
        orderNo: data.orderNo ?? null,
        orderedOn: data.orderedOn ?? null,
        status: data.status,
        note: data.note ?? null,
      })
      .returning();
    await tx.insert(orderLine).values(
      data.lines.map((l) => ({
        orderId: o.id,
        title: l.title,
        quantity: l.quantity,
        amount: l.amount ?? null,
        eta: l.eta ?? null,
        catalogItemId: l.catalogItemId ?? null,
      })),
    );
    return o;
  });
}

/** Liste kaleminin sipariş satırındaki adı: "adet" dışındaki birim ve miktar ada yazılır. */
const lineTitle = (i: { title: string; quantity: number; unit: string }) =>
  `${i.title}${i.unit && i.unit !== "adet" ? ` (${i.quantity} ${i.unit})` : ""}`;

const LIST_NOTE = "Sipariş: ";
/** Siparişe dönüşen liste kalemine düşülen not. */
const listNote = (o: { site: string; orderNo?: string | null }) => `${LIST_NOTE}${o.site}${o.orderNo ? ` #${o.orderNo}` : ""}`;

/** Alışveriş listesindeki kalemlerden sipariş oluşturur; kalemler "alındı" olarak işaretlenir. */
export async function createOrderFromList(
  db: Db,
  householdId: string,
  userId: string,
  itemIds: string[],
  meta: { site: string; orderNo?: string | null; orderedOn?: string | null; eta?: string | null },
) {
  const items = await db
    .select()
    .from(listItem)
    .where(and(eq(listItem.householdId, householdId), inArray(listItem.id, itemIds)));
  if (!items.length) throw new Error("Liste kalemi bulunamadı.");
  const order = await createOrder(db, householdId, {
    site: meta.site,
    orderNo: meta.orderNo ?? null,
    orderedOn: meta.orderedOn ?? null,
    lines: items.map((i) => ({
      title: lineTitle(i),
      quantity: i.unit === "adet" ? i.quantity : 1,
      eta: meta.eta ?? null,
      catalogItemId: i.catalogItemId,
    })),
  });
  await db
    .update(listItem)
    .set({ checked: true, checkedAt: new Date(), checkedBy: userId, note: listNote(meta) })
    .where(and(eq(listItem.householdId, householdId), inArray(listItem.id, itemIds)));
  return order;
}

export async function listOrders(db: Db, householdId: string) {
  const os = await db.select().from(orders).where(eq(orders.householdId, householdId)).orderBy(desc(orders.orderedOn), desc(orders.createdAt));
  if (!os.length) return [];
  const lines = await db
    .select({ line: orderLine, item: catalogItem })
    .from(orderLine)
    .leftJoin(catalogItem, eq(catalogItem.id, orderLine.catalogItemId))
    .where(inArray(orderLine.orderId, os.map((o) => o.id)))
    .orderBy(asc(orderLine.createdAt));
  return os.map((o) => ({ order: o, lines: lines.filter((l) => l.line.orderId === o.id) }));
}

export async function ownedOrderLine(db: Db, householdId: string, lineId: string) {
  const [row] = await db
    .select({ line: orderLine, order: orders })
    .from(orderLine)
    .innerJoin(orders, eq(orders.id, orderLine.orderId))
    .where(and(eq(orderLine.id, lineId), eq(orders.householdId, householdId)));
  return row ?? null;
}

/** Satırı teslim alındı olarak işaretler; siparişin tüm satırları geldiyse sipariş de teslim alındı olur. */
export async function markLineReceived(db: Db, householdId: string, lineId: string, today: string, received = true) {
  const row = await ownedOrderLine(db, householdId, lineId);
  if (!row) throw new Error("Sipariş satırı bulunamadı.");
  await db.update(orderLine).set({ receivedOn: received ? (row.line.receivedOn ?? today) : null }).where(eq(orderLine.id, lineId));
  const siblings = await db.select({ receivedOn: orderLine.receivedOn }).from(orderLine).where(eq(orderLine.orderId, row.order.id));
  const all = siblings.every((s) => s.receivedOn);
  if (all && row.order.status !== "delivered") await db.update(orders).set({ status: "delivered" }).where(eq(orders.id, row.order.id));
  if (!all && row.order.status === "delivered") await db.update(orders).set({ status: "shipped" }).where(eq(orders.id, row.order.id));
  return row;
}

/* ------------------------------------------------------------------ */
/* Listeden verilen sipariş: liste satırı ↔ sipariş satırı             */
/* ------------------------------------------------------------------ */

/** Sipariş ve liste satırları aynı istekte yazılır; pay, uygulamayla veritabanının saat farkı içindir. */
const SAME_MOMENT_MS = 10_000;

/**
 * Liste satırı bu siparişe mi dönüşmüştü? 0: hayır. Aradaki bağ saklanmadığı için satırın notuna ("Sipariş: Migros #42")
 * ve işaretlendiği ana bakılır: ikisi de uyuyorsa en güçlü; site ya da numara sonradan değiştirilmişse an, satırın
 * işareti kaldırılıp yeniden konmuşsa not yeter.
 */
function orderedWith(row: Pick<ListItem, "note" | "checkedAt">, o: Pick<Order, "site" | "orderNo" | "createdAt">): number {
  if (!row.note?.startsWith(LIST_NOTE)) return 0;
  const apart = row.checkedAt ? Math.abs(row.checkedAt.getTime() - o.createdAt.getTime()) : Infinity;
  // Art arda verilen siparişlerde aynı ürün varsa anı en yakın olan seçilsin
  const moment = Math.max(0, 1 - apart / SAME_MOMENT_MS);
  return (row.note === listNote(o) ? 2 : 0) + moment;
}

/** En yüksek puanlı aday; hiçbiri uymuyorsa null. */
function best<T>(rows: T[], score: (r: T) => number): T | null {
  let top: T | null = null;
  for (const r of rows) if (score(r) > (top ? score(top) : 0)) top = r;
  return top;
}

/**
 * Alınanlar'daki liste satırının dönüştüğü ve hâlâ beklenen sipariş satırı; yoksa null. Ürün listeden stoğa eklenince bu
 * satır da teslim alınmış olur (hatırlatma gitmez, sipariş sayfasından ikinci kez eklenmez).
 */
export async function pendingLineOfListItem(db: Db, householdId: string, listItemId: string): Promise<string | null> {
  const [item] = await db
    .select()
    .from(listItem)
    .where(and(eq(listItem.id, listItemId), eq(listItem.householdId, householdId), eq(listItem.checked, true)));
  if (!item?.note?.startsWith(LIST_NOTE)) return null;
  const waiting = await db
    .select({ line: orderLine, order: orders })
    .from(orderLine)
    .innerJoin(orders, eq(orders.id, orderLine.orderId))
    .where(and(eq(orders.householdId, householdId), ne(orders.status, "cancelled"), isNull(orderLine.receivedOn)));
  const same = waiting.filter(({ line }) => line.title === lineTitle(item) || (!!item.catalogItemId && !pickByTitle(item.title) && line.catalogItemId === item.catalogItemId));
  return best(same, ({ order }) => orderedWith(item, order))?.line.id ?? null;
}

/**
 * Elle yazılmış sipariş satırını, stoğa girerken seçilen katalog kalemine bağlar (harcama kalemin kategorisine yazılır).
 * Sipariş alışveriş listesinden verildiyse listedeki elle yazılmış satır da bağlanır: orada "Stokta" görünür, ikinci kez
 * eklenmesi önerilmez. `listItemId`: ürün zaten listedeki bu satırdan ekleniyor, aranmaz. Kaleme bağlı satır değişmez.
 */
export async function linkReceivedLine(
  db: Db,
  householdId: string,
  lineId: string,
  catalogItemId: string,
  listItemId?: string | null,
): Promise<void> {
  const row = await ownedOrderLine(db, householdId, lineId);
  if (!row || row.line.catalogItemId) return;
  await db.update(orderLine).set({ catalogItemId }).where(eq(orderLine.id, lineId));
  if (listItemId) return linkBoughtItem(db, householdId, listItemId, catalogItemId);
  const unlinked = await db
    .select()
    .from(listItem)
    .where(and(eq(listItem.householdId, householdId), eq(listItem.checked, true), isNull(listItem.catalogItemId), like(listItem.note, `${LIST_NOTE}%`)));
  const bought = best(
    unlinked.filter((i) => lineTitle(i) === row.line.title),
    (i) => orderedWith(i, row.order),
  );
  if (bought) await linkBoughtItem(db, householdId, bought.id, catalogItemId);
}

/* ------------------------------------------------------------------ */
/* Düzenleme (SPEC §5.7)                                               */
/* ------------------------------------------------------------------ */

export class OrderError extends Error {}

export const orderLinePatchSchema = z
  .object({
    title: z.string().trim().min(1, "Ürün adı gerekli.").max(200),
    quantity: z.number({ error: "Adet sayı olmalı." }).positive("Adet sıfırdan büyük olmalı.").max(100_000),
    amount: z.number({ error: "Tutar sayı olmalı." }).min(0, "Tutar eksi olamaz.").max(10_000_000).nullable(),
    eta: optionalIsoDate,
    catalogItemId: z.uuid({ error: "Kalem bulunamadı." }).nullable(),
  })
  .partial();
export type OrderLinePatch = z.input<typeof orderLinePatchSchema>;

export const orderPatchSchema = z
  .object({
    site: z.string().trim().max(80),
    orderNo: z.string().trim().max(80).nullable(),
    orderedOn: optionalIsoDate,
    note: z.string().trim().max(500).nullable(),
  })
  .partial();
export type OrderPatch = z.input<typeof orderPatchSchema>;

async function assertVisibleItem(db: Db, householdId: string, catalogItemId: string) {
  const [item] = await db.select({ id: catalogItem.id, householdId: catalogItem.householdId }).from(catalogItem).where(eq(catalogItem.id, catalogItemId));
  if (!item || (item.householdId && item.householdId !== householdId)) throw new OrderError("Kalem bulunamadı.");
}

/** Sipariş satırını günceller (ad, adet, tutar, teslim tarihi, katalog kalemi bağlantısı). */
export async function updateOrderLine(db: Db, householdId: string, lineId: string, raw: OrderLinePatch) {
  const row = await ownedOrderLine(db, householdId, lineId);
  if (!row) throw new OrderError("Sipariş satırı bulunamadı.");
  const p = orderLinePatchSchema.parse(raw);
  if (p.catalogItemId) await assertVisibleItem(db, householdId, p.catalogItemId);
  const set = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));
  if (!Object.keys(set).length) return row.line;
  const [line] = await db.update(orderLine).set(set).where(eq(orderLine.id, lineId)).returning();
  return line;
}

/** Sipariş bilgilerini günceller (site, sipariş no, tarih, not). */
export async function updateOrder(db: Db, householdId: string, orderId: string, raw: OrderPatch) {
  const p = orderPatchSchema.parse(raw);
  const set = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));
  const where = and(eq(orders.id, orderId), eq(orders.householdId, householdId));
  const [o] = Object.keys(set).length
    ? await db.update(orders).set(set).where(where).returning()
    : await db.select().from(orders).where(where);
  if (!o) throw new OrderError("Sipariş bulunamadı.");
  return o;
}
