/** Gıdaların saklanan paket bilgisi (SPEC §5.4): okuma, eksik olanları bulma ve yapay zekâdan alma. */
import type Anthropic from "@anthropic-ai/sdk";
import { and, eq, inArray, sql } from "drizzle-orm";
import { askFoodFacts, FOOD_BATCH, FOOD_MODEL, type FoodQuestion } from "@/lib/ai/food";
import { LabelReadError } from "@/lib/ai/label";
import { recordAiUsage } from "@/lib/ai/quota";
import type { Db } from "@/lib/db/client";
import { catalogItem, foodFact, lot, product } from "@/lib/db/schema";
import { type FoodFact, type FoodFacts, foodKey, isFoodRecord } from "@/lib/inventory/food-pack";
import { receiptTextOf } from "@/lib/paste/match";

export async function loadFoodFacts(db: Db, householdId: string): Promise<FoodFacts> {
  const rows = await db.select().from(foodFact).where(eq(foodFact.householdId, householdId));
  return Object.fromEntries(
    rows.map((r): [string, FoodFact] => [r.foodKey, { pieces: r.pieces, packG: r.packG, kcalPer100: r.kcalPer100, shelfStable: r.shelfStable }]),
  );
}

/** Stokta olup paket bilgisi henüz alınmamış gıdalar (aynı ürün bir kez). */
export async function missingFoodFacts(db: Db, householdId: string): Promise<FoodQuestion[]> {
  const [rows, known] = await Promise.all([
    db
      .select({ lot, item: catalogItem, product })
      .from(lot)
      .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
      .leftJoin(product, eq(product.id, lot.productId))
      .where(and(eq(lot.householdId, householdId), inArray(lot.status, ["active", "opened", "in_bag"]))),
    loadFoodFacts(db, householdId),
  ]);
  const out = new Map<string, FoodQuestion>();
  for (const { lot: l, item, product: p } of rows) {
    if (!isFoodRecord(item, l.unit)) continue;
    const names = { product: p ? [p.brand, p.name].filter(Boolean).join(" ") : null, receipt: receiptTextOf(l.note) };
    const key = foodKey(item.slug, l.unit, names, p);
    if (key in known || out.has(key)) continue;
    // Hanenin kendi açtığı kalemin adı ürünün adıdır
    const own = !!item.householdId && !names.product;
    out.set(key, {
      key,
      product: own ? item.name : names.product,
      receipt: names.receipt,
      item: own ? item.category : item.name,
      quantity: l.quantity,
      unit: l.unit,
      pack: p?.packSize && p.packUnit ? `${p.packSize} ${p.packUnit}` : null,
    });
  }
  return [...out.values()];
}

/** Bir grup ürünü sorar ve saklar. Kalan ürün sayısını döndürür; hata çağırana gider (kullanım yine kaydedilir). */
export async function fetchFoodFacts(db: Db, householdId: string, userId: string, client?: Anthropic): Promise<{ added: number; remaining: number }> {
  const missing = await missingFoodFacts(db, householdId);
  const questions = missing.slice(0, FOOD_BATCH);
  if (!questions.length) return { added: 0, remaining: 0 };
  let result: Awaited<ReturnType<typeof askFoodFacts>>;
  try {
    result = await askFoodFacts({ questions, client });
  } catch (err) {
    const usage = err instanceof LabelReadError ? err.usage : { model: FOOD_MODEL, inputTokens: 0, outputTokens: 0 };
    await recordAiUsage(db, { householdId, userId, kind: "food", ...usage, ok: false });
    throw err;
  }
  const { facts, model, inputTokens, outputTokens } = result;
  await recordAiUsage(db, { householdId, userId, kind: "food", model, inputTokens, outputTokens, ok: true });
  if (facts.size) {
    await db
      .insert(foodFact)
      .values([...facts].map(([key, f]) => ({ householdId, foodKey: key, ...f, model })))
      .onConflictDoUpdate({
        target: [foodFact.householdId, foodFact.foodKey],
        set: { pieces: sql`excluded.pieces`, packG: sql`excluded.pack_g`, kcalPer100: sql`excluded.kcal_per_100`, shelfStable: sql`excluded.shelf_stable`, model: sql`excluded.model`, updatedAt: new Date() },
      });
  }
  // Hiç yanıt gelmediyse aynı ürünler sonsuza dek sorulmasın
  return { added: facts.size, remaining: facts.size ? missing.length - facts.size : 0 };
}
