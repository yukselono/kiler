"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { evaluateHousehold } from "@/lib/services/alerts";
import { PrefError } from "@/lib/services/catalog-prefs";
import { type FillInput, fillLots, type FillResult, type FillUndo, undoFill } from "@/lib/services/fill";
import { createProduct, itemForLink, type LinkItemInput, type ProductCreateInput, type ProductUpdateInput, setLotUnitSize, type UnitSizeInput, unitSizeSchema, updateProduct } from "@/lib/services/products";
import { recomputeTargets } from "@/lib/services/targets";

async function userErrors<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof PrefError) throw new UserError(e.message);
    throw e;
  }
}

/** Paket değişince hedef yuvarlaması da değişir; hesaplanamazsa kayıt yine geçerlidir. */
async function targetsAfterProduct(householdId: string, today: string): Promise<{ warning?: string }> {
  let warning: string | undefined;
  try {
    await recomputeTargets(db, householdId, { today });
  } catch (err) {
    console.error("[envanter] ürün sonrası hedefler yeniden hesaplanamadı", err);
    warning = "Ürün kaydedildi, ancak öneriler yeniden hesaplanamadı.";
  }
  refresh();
  return { warning };
}

/** Eksik kayıtları internette bulunan ürünle tamamlar (düzenleyici); önceki hal "Geri al" için döner. */
export async function fillProductsAction(input: FillInput): Promise<ActionResult<FillResult>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const result = await userErrors(fillLots(db, ctx.householdId, ctx.user.id, input));
    refresh();
    return result;
  });
}

export async function undoFillAction(prev: FillUndo): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await undoFill(db, ctx.householdId, ctx.user.id, prev);
    refresh();
    return undefined;
  });
}

/** Yeni ürün (düzenleyici): marka, paket, paket kalorisi, valf tipi. Kimliği döner. */
export async function createProductAction(input: ProductCreateInput): Promise<ActionResult<string>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const row = await userErrors(createProduct(db, ctx.householdId, input));
    return row.id;
  });
}

/** Bağlantıdan okunan ürüne uyan kalem yoksa: aç ya da düzenlenen kaydın kendi kalemini düzelt (düzenleyici). */
export async function itemForLinkAction(input: LinkItemInput): Promise<ActionResult<string>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    return itemForLink(db, ctx.householdId, input);
  });
}

/**
 * Hanenin ürününü günceller (düzenleyici). Paket ve kalori, tercih edilen üründe hedef yuvarlamasını değiştirdiği
 * için hedefler yeniden hesaplanır.
 */
export async function updateProductAction(productId: string, patch: ProductUpdateInput): Promise<ActionResult<{ warning?: string }>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    if (typeof productId !== "string") throw new UserError("Ürün bulunamadı.");
    await userErrors(updateProduct(db, ctx.householdId, productId, patch));
    return targetsAfterProduct(ctx.householdId, todayInTz(ctx.household.timezone));
  });
}

/** "Bir adet kaç litre?" (düzenleyici): boyu ürüne yazar; plan ve toplamlar yeni boyla hesaplanır. */
export async function setUnitSizeAction(lotId: string, input: UnitSizeInput): Promise<ActionResult<{ warning?: string }>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const id = z.uuid("Kayıt bulunamadı.").parse(lotId);
    const form = unitSizeSchema.safeParse(input);
    if (!form.success) throw new UserError(form.error.issues[0].message);
    await userErrors(setLotUnitSize(db, ctx.householdId, ctx.user.id, id, form.data));
    const result = await targetsAfterProduct(ctx.householdId, todayInTz(ctx.household.timezone));
    // Boy değişince eksikler de değişir; lot aynı kaldığı için uyarılar kendiliğinden yenilenmez
    await evaluateHousehold(db, ctx.householdId, { today: todayInTz(ctx.household.timezone) }).catch((err) => console.error("[envanter] uyarılar yenilenemedi", err));
    return result;
  });
}
