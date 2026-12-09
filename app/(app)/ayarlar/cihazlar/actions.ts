"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { ageInYears } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { mergeParams } from "@/lib/engine/params";
import { deleteDevice, upsertDevice } from "@/lib/services/household";
import {
  ADULT_MIN_YEARS,
  type DeviceInput,
  defaultDeviceRows,
  deviceSchema,
  insertDevices,
  listDevices,
  listPeople,
  ownsEntity,
} from "@/lib/services/settings";
import { assertHousehold, householdToday, parseInput, recomputeAfterSave, type SaveResult } from "../_lib/server";

const MAX_DEVICES = 50;
const NOT_FOUND = "Cihaz bulunamadı; başka bir üye silmiş olabilir. Sayfayı yenileyin.";

/** Pilli cihaz ekler ya da günceller (düzenleyici). Pil hedefleri yeniden hesaplanır. */
export async function saveDeviceAction(householdId: string, input: DeviceInput): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const data = parseInput(deviceSchema, input);
    if (data.id) {
      if (!(await ownsEntity(db, "device", ctx.householdId, data.id))) throw new UserError(NOT_FOUND);
    } else if ((await listDevices(db, ctx.householdId)).length >= MAX_DEVICES) {
      throw new UserError(`Bir hanede en fazla ${MAX_DEVICES} cihaz olabilir.`);
    }
    const id = await upsertDevice(db, ctx.householdId, data);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { id, warning };
  });
}

/** Cihazı siler (düzenleyici). Son cihaz silinince varsayılan cihazlar yeniden kullanılır. */
export async function removeDeviceAction(householdId: string, deviceId: string): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const id = parseInput(z.uuid("Cihaz bulunamadı."), deviceId);
    await deleteDevice(db, ctx.householdId, id);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning };
  });
}

/**
 * Varsayılan cihazları (katsayılardaki) gerçek cihaz olarak ekler (düzenleyici). Sayılar öneri motoruyla aynıdır;
 * pil hedefi değişmez, kullanıcı listeyi buradan düzenlemeye başlar.
 */
export async function addDefaultDevicesAction(householdId: string): Promise<ActionResult<SaveResult & { added: number }>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    if ((await listDevices(db, ctx.householdId)).length > 0) {
      throw new UserError("Listede zaten cihaz var. Varsayılanlar yalnızca liste boşken eklenebilir.");
    }
    const today = householdToday(ctx);
    const people = await listPeople(db, ctx.householdId);
    const adults = people.filter((p) => ageInYears(p.birthDate, today) >= ADULT_MIN_YEARS).length;
    const rows = defaultDeviceRows(mergeParams(ctx.household.params), adults);
    await insertDevices(db, ctx.householdId, rows);
    const warning = await recomputeAfterSave(ctx);
    refresh();
    return { warning, added: rows.length };
  });
}
