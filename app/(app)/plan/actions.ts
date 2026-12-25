"use server";

import { and, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { catalogItem, plan, target } from "@/lib/db/schema";
import { type PlaceForm, placeSchema, type PlanForm, planSchema } from "@/lib/schemas";
import { deletePlan, setBagPlan, setHouseholdPlace, upsertPlan } from "@/lib/services/household";
import { addToList, type ListAddInput, listAddItemsSchema } from "@/lib/services/list";
import { PickError, picksSchema, type PickUndo, pickUndoSchema, setPicks, undoPicks } from "@/lib/services/picks";
import { recomputeTargets } from "@/lib/services/targets";
import { countLotToward, CountTowardError, type CountTowardResult, setSuggestionHidden } from "@/lib/services/uncounted";

/* Girdi doğrulaması: geçersiz uuid veritabanına gitmesin (500 yerine anlaşılır hata), sayılar sonlu ve sınırlı. */
const planIdSchema = z.uuid("Plan bulunamadı.");
const itemIdSchema = z.uuid("Kalem bulunamadı.");
const quantitySchema = z.number("Miktar sayı olmalı.").min(0, "Miktar negatif olamaz.").max(1_000_000, "Miktar çok büyük.");
const noteSchema = z.string().trim().max(500, "Not en fazla 500 karakter olabilir.").nullish();
const unitSchema = z.string().trim().max(20, "Birim en fazla 20 karakter olabilir.");

/** Zod doğrulaması: ilk hatanın Türkçe mesajı (alan yolu olmadan). */
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError(r.error.issues[0]?.message ?? "Girilen bilgiler geçersiz.");
  return r.data;
}

async function ownedPlan(householdId: string, rawPlanId: unknown) {
  const planId = parse(planIdSchema, rawPlanId);
  const [p] = await db
    .select()
    .from(plan)
    .where(and(eq(plan.id, planId), eq(plan.householdId, householdId)));
  if (!p) throw new UserError("Plan bulunamadı.");
  return p;
}

/** `extra`: planla birlikte değişen hane bilgileri — yeri (risk düzeyleri buna göre) ve çıkış çantasının açık olup olmadığı. */
export async function savePlanAction(form: PlanForm, extra?: { place?: PlaceForm; bag?: boolean }): Promise<ActionResult<string>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const data = parse(planSchema, form);
    const place = extra?.place ? parse(placeSchema, extra.place) : undefined;
    const bag = parse(z.boolean().optional(), extra?.bag);
    if (data.id) await ownedPlan(ctx.householdId, data.id);
    const id = await db.transaction(async (tx) => {
      if (place) await setHouseholdPlace(tx, ctx.householdId, place);
      if (bag !== undefined) await setBagPlan(tx, ctx.householdId, bag, data.seasonMode);
      return upsertPlan(tx, ctx.householdId, data);
    });
    // Yer bütün planların risk düzeyini değiştirir; çanta planı yeni açılmış olabilir
    await recomputeTargets(db, ctx.householdId, { today: todayInTz(ctx.household.timezone), ...(place || bag !== undefined ? {} : { planIds: [id] }) });
    refresh();
    return id;
  });
}

export async function deletePlanAction(planId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const p = await ownedPlan(ctx.householdId, planId);
    const all = await db.select({ id: plan.id }).from(plan).where(eq(plan.householdId, ctx.householdId));
    if (all.length <= 1) throw new UserError("Son plan silinemez.");
    await deletePlan(db, ctx.householdId, p.id);
    refresh();
    return undefined;
  });
}

/** Hedefi elle değiştirir; `quantity: null` → "sıfırla" (hesaplanan değere dön). */
export async function setTargetOverrideAction(
  planId: string,
  catalogItemId: string,
  quantity: number | null,
  note?: string | null,
): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const p = await ownedPlan(ctx.householdId, planId);
    const itemId = parse(itemIdSchema, catalogItemId);
    const where = and(eq(target.planId, p.id), eq(target.catalogItemId, itemId));
    const [row] = await db.select().from(target).where(where);
    if (!row) throw new UserError("Hedef bulunamadı.");
    if (quantity === null) {
      if (row.quantity === 0 && row.reason === "Elle eklendi") {
        await db.delete(target).where(where);
      } else {
        await db.update(target).set({ isOverride: false, overrideQuantity: null, overrideNote: null }).where(where);
      }
    } else {
      const q = parse(quantitySchema, quantity);
      const n = parse(noteSchema, note);
      await db
        .update(target)
        .set({ isOverride: true, overrideQuantity: q, overrideNote: n || null })
        .where(where);
    }
    refresh();
    return undefined;
  });
}

export async function addToListAction(items: ListAddInput[]): Promise<ActionResult<{ added: number; updated: number }>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const data = parse(listAddItemsSchema, items);
    // Plan kimlikleri bu haneye ait olmalı.
    const planIds = [...new Set(data.map((i) => i.planId).filter((x): x is string => !!x))];
    if (planIds.length) {
      const owned = await db
        .select({ id: plan.id })
        .from(plan)
        .where(and(eq(plan.householdId, ctx.householdId), inArray(plan.id, planIds)));
      if (owned.length !== planIds.length) throw new UserError("Plan bulunamadı.");
    }
    const res = await addToList(db, ctx.householdId, ctx.user.id, data);
    refresh();
    return res;
  });
}

export async function recomputeAction(): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await recomputeTargets(db, ctx.householdId, { today: todayInTz(ctx.household.timezone) });
    refresh();
    return undefined;
  });
}

/** Motorun önermediği bir kalemi plana elle ekler ("elle" etiketiyle saklanır). */
export async function addTargetAction(planId: string, catalogItemId: string, quantity: number, unit: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const p = await ownedPlan(ctx.householdId, planId);
    const itemId = parse(itemIdSchema, catalogItemId);
    const q = parse(quantitySchema.positive("Miktar sıfırdan büyük olmalı."), quantity);
    const u = parse(unitSchema, unit ?? "");
    const [item] = await db.select().from(catalogItem).where(eq(catalogItem.id, itemId));
    if (!item || (item.householdId && item.householdId !== ctx.householdId)) throw new UserError("Kalem bulunamadı.");
    await db
      .insert(target)
      .values({
        planId: p.id,
        catalogItemId: itemId,
        quantity: 0,
        unit: u || item.unit,
        priority: item.defaultPriority,
        reason: "Elle eklendi",
        trace: [],
        isOverride: true,
        overrideQuantity: q,
        computedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [target.planId, target.catalogItemId],
        set: { isOverride: true, overrideQuantity: q },
      });
    refresh();
    return undefined;
  });
}

/** Envanterdeki kaydı plandaki eksik kaleme sayar (kaydın kalemi değişir). */
export async function countLotTowardAction(lotId: string, catalogItemId: string): Promise<ActionResult<CountTowardResult>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const id = parse(z.uuid("Kayıt bulunamadı."), lotId);
    const res = await countLotToward(db, ctx.householdId, ctx.user.id, id, parse(itemIdSchema, catalogItemId)).catch((e: unknown) => {
      throw e instanceof CountTowardError ? new UserError(e.message) : e;
    });
    refresh();
    return res;
  });
}

/** "Bu kaleme say" önerisini gizler (`hidden: false` → geri getirir). */
export async function hideSuggestionAction(lotId: string, catalogItemId: string, hidden = true): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const id = parse(z.uuid("Kayıt bulunamadı."), lotId);
    await setSuggestionHidden(db, ctx.householdId, id, parse(itemIdSchema, catalogItemId), hidden === true).catch((e: unknown) => {
      throw e instanceof CountTowardError ? new UserError(e.message) : e;
    });
    refresh();
    return undefined;
  });
}

/** Kalori eksiği için seçilen ürünleri listeye yazar; dönen önceki hal "Geri al" içindir. */
export async function setPicksAction(planId: string, catalogItemId: string, picks: { title: string; count: number }[]): Promise<ActionResult<PickUndo>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const [p, itemId, data] = [parse(planIdSchema, planId), parse(itemIdSchema, catalogItemId), parse(picksSchema, picks)];
    const undo = await setPicks(db, ctx.householdId, ctx.user.id, p, itemId, data).catch((e: unknown) => {
      throw e instanceof PickError ? new UserError(e.message) : e;
    });
    refresh();
    return undo;
  });
}

export async function undoPicksAction(planId: string, catalogItemId: string, before: PickUndo): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const [p, itemId, data] = [parse(planIdSchema, planId), parse(itemIdSchema, catalogItemId), parse(pickUndoSchema, before)];
    await undoPicks(db, ctx.householdId, ctx.user.id, p, itemId, data).catch((e: unknown) => {
      throw e instanceof PickError ? new UserError(e.message) : e;
    });
    refresh();
    return undefined;
  });
}
