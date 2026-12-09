"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { catalogItem, plan, target } from "@/lib/db/schema";
import { type PlanForm, planSchema } from "@/lib/schemas";
import { deletePlan, upsertPlan } from "@/lib/services/household";
import { addToList, type ListAddInput } from "@/lib/services/list";
import { recomputeTargets } from "@/lib/services/targets";

async function ownedPlan(householdId: string, planId: string) {
  const [p] = await db
    .select()
    .from(plan)
    .where(and(eq(plan.id, planId), eq(plan.householdId, householdId)));
  if (!p) throw new UserError("Plan bulunamadı.");
  return p;
}

export async function savePlanAction(form: PlanForm): Promise<ActionResult<string>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const data = planSchema.parse(form);
    if (data.id) await ownedPlan(ctx.householdId, data.id);
    const id = await upsertPlan(db, ctx.householdId, data);
    await recomputeTargets(db, ctx.householdId, { today: todayInTz(ctx.household.timezone), planIds: [id] });
    refresh();
    return id;
  });
}

export async function setPlanDaysAction(planId: string, days: number): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const p = await ownedPlan(ctx.householdId, planId);
    const d = z.number().int().min(1).max(730).parse(days);
    const autoName = p.name.startsWith("Ev — ") || p.name === `Ev — ${p.days} gün`;
    await upsertPlan(db, ctx.householdId, {
      id: p.id,
      name: autoName && !p.evacuation ? `Ev — ${d} gün` : p.name,
      days: d,
      outages: p.outages as PlanForm["outages"],
      evacuation: p.evacuation,
      seasonMode: p.seasonMode,
      campStove: p.campStove,
      active: p.active,
    });
    await recomputeTargets(db, ctx.householdId, { today: todayInTz(ctx.household.timezone), planIds: [p.id] });
    refresh();
    return undefined;
  });
}

export async function deletePlanAction(planId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    await ownedPlan(ctx.householdId, planId);
    const all = await db.select({ id: plan.id }).from(plan).where(eq(plan.householdId, ctx.householdId));
    if (all.length <= 1) throw new UserError("Son plan silinemez.");
    await deletePlan(db, ctx.householdId, planId);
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
    await ownedPlan(ctx.householdId, planId);
    const where = and(eq(target.planId, planId), eq(target.catalogItemId, catalogItemId));
    const [row] = await db.select().from(target).where(where);
    if (!row) throw new UserError("Hedef bulunamadı.");
    if (quantity === null) {
      if (row.quantity === 0 && row.reason === "Elle eklendi") {
        await db.delete(target).where(where);
      } else {
        await db.update(target).set({ isOverride: false, overrideQuantity: null, overrideNote: null }).where(where);
      }
    } else {
      const q = z.number().min(0).max(1_000_000).parse(quantity);
      await db
        .update(target)
        .set({ isOverride: true, overrideQuantity: q, overrideNote: note?.trim() || null })
        .where(where);
    }
    refresh();
    return undefined;
  });
}

export async function addToListAction(items: ListAddInput[]): Promise<ActionResult<{ added: number; updated: number }>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const res = await addToList(db, ctx.householdId, ctx.user.id, items);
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
    await ownedPlan(ctx.householdId, planId);
    const q = z.number().positive().max(1_000_000).parse(quantity);
    const [item] = await db.select().from(catalogItem).where(eq(catalogItem.id, catalogItemId));
    if (!item || (item.householdId && item.householdId !== ctx.householdId)) throw new UserError("Kalem bulunamadı.");
    await db
      .insert(target)
      .values({
        planId,
        catalogItemId,
        quantity: 0,
        unit: unit || item.unit,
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
