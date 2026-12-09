"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { type PersonForm, type PetForm, personSchema, petSchema } from "@/lib/schemas";
import { grantHealthConsent, withdrawHealthConsent } from "@/lib/services/consent";
import { deletePerson, deletePet, upsertPerson, upsertPet } from "@/lib/services/household";
import { countPeople, ownsEntity } from "@/lib/services/settings";
import { assertHousehold, parseInput, recomputeAfterSave, type SaveResult } from "../_lib/server";

const idSchema = z.uuid("Kayıt bulunamadı.");
const NOT_FOUND = "Kayıt bulunamadı; başka bir üye silmiş olabilir. Sayfayı yenileyin.";

/** Kişi ekler ya da günceller (düzenleyici). Hedefler yeniden hesaplanır. */
export async function savePersonAction(householdId: string, form: PersonForm): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const data = parseInput(personSchema, form);
    if (data.id && !(await ownsEntity(db, "person", ctx.householdId, data.id))) throw new UserError(NOT_FOUND);
    if (!data.id && (await countPeople(db, ctx.householdId)) >= 20) throw new UserError("Bir hanede en fazla 20 kişi olabilir.");
    const id = await upsertPerson(db, ctx.householdId, data);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { id, warning };
  });
}

/** Kişiyi siler (düzenleyici). Son kişi silinemez. */
export async function removePersonAction(householdId: string, personId: string): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const id = parseInput(idSchema, personId);
    if ((await countPeople(db, ctx.householdId)) <= 1) throw new UserError("Hanede en az bir kişi olmalı.");
    await deletePerson(db, ctx.householdId, id);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning };
  });
}

/** Evcil hayvan ekler ya da günceller (düzenleyici). Hedefler yeniden hesaplanır. */
export async function savePetAction(householdId: string, form: PetForm): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const data = parseInput(petSchema, form);
    if (data.id && !(await ownsEntity(db, "pet", ctx.householdId, data.id))) throw new UserError(NOT_FOUND);
    const id = await upsertPet(db, ctx.householdId, data);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { id, warning };
  });
}

/** Evcil hayvanı siler (düzenleyici). */
export async function removePetAction(householdId: string, petId: string): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const id = parseInput(idSchema, petId);
    await deletePet(db, ctx.householdId, id);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning };
  });
}

/** Sağlık bilgileri için açık rıza verir (düzenleyici). Rızayı veren üye ve zaman hanede saklanır. */
export async function grantHealthConsentAction(householdId: string): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    await grantHealthConsent(db, ctx.householdId, ctx.user.id);
    refresh();
    return {};
  });
}

/**
 * Rızayı geri alır (düzenleyici): hanedeki tüm kişilerin sağlık alanları silinir ve hedefler yeniden hesaplanır.
 * Rıza hiç verilmemişse rıza öncesinden kalan sağlık alanlarını siler.
 */
export async function withdrawHealthConsentAction(householdId: string): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    await withdrawHealthConsent(db, ctx.householdId, ctx.user.id);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning };
  });
}
