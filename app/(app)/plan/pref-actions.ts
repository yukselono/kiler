"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { type CatalogPrefInput, catalogPrefSchema, PrefError, saveCatalogPref, setTaskDone } from "@/lib/services/catalog-prefs";
import { evaluateHousehold } from "@/lib/services/alerts";
import { recomputeTargets } from "@/lib/services/targets";

/**
 * Kalem tercihleri (tercih edilen ürün, mağaza, öncelik, kontrol sıklığı; düzenleyici).
 * Ürün paket yuvarlamasını ve etiket kalorisini, öncelik hedefleri etkilediği için hedefler yeniden hesaplanır.
 */
export async function saveCatalogPrefAction(input: CatalogPrefInput): Promise<ActionResult<{ checksUpdated: number; warning?: string }>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const parsed = catalogPrefSchema.safeParse(input);
    if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Girilen bilgiler geçersiz.");
    let saved: Awaited<ReturnType<typeof saveCatalogPref>>;
    try {
      saved = await saveCatalogPref(db, ctx.householdId, parsed.data);
    } catch (e) {
      if (e instanceof PrefError) throw new UserError(e.message);
      throw e;
    }
    let warning: string | undefined;
    try {
      await recomputeTargets(db, ctx.householdId, { today: todayInTz(ctx.household.timezone) });
    } catch (err) {
      console.error("[plan] tercih sonrası hedefler yeniden hesaplanamadı", err);
      warning = "Tercihler kaydedildi, ancak öneriler yeniden hesaplanamadı. Sayfayı yenileyin.";
    }
    refresh();
    return { checksUpdated: saved.checksUpdated, warning };
  });
}

/** Plandaki görevi yapıldı işaretler ya da işareti kaldırır (düzenleyici). Görevin eksik uyarısı da hemen kapanır ya da döner. */
export async function setTaskDoneAction(catalogItemId: string, done: boolean): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const parsed = z.object({ id: z.uuid("Kalem bulunamadı."), done: z.boolean() }).safeParse({ id: catalogItemId, done });
    if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Girilen bilgiler geçersiz.");
    const today = todayInTz(ctx.household.timezone);
    try {
      await setTaskDone(db, ctx.householdId, parsed.data.id, parsed.data.done ? today : null);
    } catch (e) {
      if (e instanceof PrefError) throw new UserError(e.message);
      throw e;
    }
    // Uyarılar yenilenemezse günlük iş yeniler; işaret yine kaydedilmiştir
    await evaluateHousehold(db, ctx.householdId, { today }).catch((err) => console.error("[plan] görev sonrası uyarılar yenilenemedi", err instanceof Error ? err.name : "hata"));
    refresh();
    return undefined;
  });
}
