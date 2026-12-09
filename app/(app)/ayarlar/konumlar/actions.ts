"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { db } from "@/lib/db/client";
import { location } from "@/lib/db/schema";
import { formatNumber } from "@/lib/i18n/tr";
import { type LocationForm, locationSchema } from "@/lib/schemas";
import { deleteLocation, newQrToken, upsertLocation } from "@/lib/services/household";
import { getLocation, ownsEntity, rotateLocationQrToken, winterMinFromFreezeTest } from "@/lib/services/settings";
import { assertHousehold, householdToday, parseInput, type SaveResult } from "../_lib/server";

const idSchema = z.uuid("Konum bulunamadı.");
const NOT_FOUND = "Konum bulunamadı; başka bir üye silmiş olabilir. Sayfayı yenileyin.";
const MAX_LOCATIONS = 100;

/** Konum ekler ya da günceller (düzenleyici). Isıtılmayan ve donması bilinmeyen yeni konum için donma testi açılır. */
export async function saveLocationAction(householdId: string, form: LocationForm): Promise<ActionResult<SaveResult>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const data = parseInput(locationSchema, form);
    if (data.id) {
      if (!(await ownsEntity(db, "location", ctx.householdId, data.id))) throw new UserError(NOT_FOUND);
    } else if ((await db.$count(location, eq(location.householdId, ctx.householdId))) >= MAX_LOCATIONS) {
      throw new UserError(`Bir hanede en fazla ${MAX_LOCATIONS} konum olabilir.`);
    }
    const id = await upsertLocation(db, ctx.householdId, data, householdToday(ctx));
    refresh();
    return { id };
  });
}

/** Konumu siler (düzenleyici). İçindeki ürünler silinmez, konumsuz kalır. */
export async function removeLocationAction(householdId: string, locationId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const id = parseInput(idSchema, locationId);
    await deleteLocation(db, ctx.householdId, id);
    refresh();
    return undefined;
  });
}

/**
 * Donma testi sonucu (düzenleyici): dondu → kışın en düşük −1 °C, donmadı → +1 °C (daha kesin bir değer girilmişse
 * korunur). Bekleyen donma testi görevi kapanır.
 */
export async function recordFreezeTestAction(
  householdId: string,
  locationId: string,
  froze: boolean,
): Promise<ActionResult<{ winterMinC: number; message: string }>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const id = parseInput(idSchema, locationId);
    const loc = await getLocation(db, ctx.householdId, id);
    if (!loc) throw new UserError(NOT_FOUND);
    const winterMinC = winterMinFromFreezeTest(loc.winterMinC, froze === true);
    await upsertLocation(
      db,
      ctx.householdId,
      {
        id: loc.id,
        name: loc.name,
        heated: loc.heated,
        winterMinC,
        summerMaxC: loc.summerMaxC,
        sunlight: loc.sunlight,
        humidity: loc.humidity,
        floorLevelOpen: loc.floorLevelOpen,
        childLock: loc.childLock,
        isHigh: loc.isHigh,
      },
      householdToday(ctx),
    );
    refresh();
    const temp = `${formatNumber(winterMinC)} °C`;
    return {
      winterMinC,
      message: froze
        ? `${loc.name}: kışın donuyor (en düşük ${temp}). Suyu, konserveleri ve pilleri kışın içeride saklayın.`
        : `${loc.name}: donmadı (en düşük ${temp} olarak kaydedildi).`,
    };
  });
}

/** QR token'ını yeniler (düzenleyici): eski etiket artık hiçbir konumu açmaz. */
export async function rotateQrTokenAction(householdId: string, locationId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "editor");
    const id = parseInput(idSchema, locationId);
    if (!(await ownsEntity(db, "location", ctx.householdId, id))) throw new UserError(NOT_FOUND);
    await rotateLocationQrToken(db, ctx.householdId, id, newQrToken());
    refresh();
    return undefined;
  });
}
