/**
 * Döner kiler otomatik pilotu: hane ayarı açıksa, yeni bir ayda alışveriş listesi ya da pano ilk açıldığında
 * o ayın yenileme miktarları (plan sayfasındaki "Döner kiler takvimi") listeye eklenir.
 *
 * Aynı ay iki kez eklenmez: `household.rotation_applied_month` koşullu güncellemeyle (UPDATE … WHERE …
 * RETURNING) talep edilir; aynı anda açılan iki sekmeden yalnızca biri ekler. Zamanlanmış görev kullanılmaz.
 */
import { and, eq, isNull, lt, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { household } from "@/lib/db/schema";
import { computeTargets, packFor } from "@/lib/engine";
import type { RotationPlan } from "@/lib/engine/types";
import { monthKey } from "@/lib/dates";
import { gapToListInput } from "@/lib/list-input";
import { addToList, type ListAddInput } from "./list";
import { buildEngineInput, type HouseholdModel, loadHouseholdModel, primaryPlan, toCatalogItemInput } from "./model";

/** Döner kilerin eklediği satırın notu böyle başlar: eksik değil, yenileme */
export const ROTATION_NOTE = "Döner kiler ";

export interface AutopilotResult {
  month: string;
  /** Listeye eklenen / güncellenen satır sayısı */
  added: number;
  updated: number;
  /** Plan 30 günden kısaysa döner kiler takvimi yoktur */
  noRotation: boolean;
  planName: string | null;
}

/** Rotasyon ayının kalemlerini liste satırlarına çevirir (kalori → paket, ölçü → paket notu). Saf. */
export function rotationListItems(model: HouseholdModel, rotation: RotationPlan, month: string, planId: string, preferred: Record<string, { size: number; unit: string; name?: string }> = {}): ListAddInput[] {
  const entry = rotation.months.find((m) => m.month === month) ?? rotation.months[0];
  if (!entry) return [];
  const out: ListAddInput[] = [];
  for (const i of entry.items) {
    const c = model.bySlug.get(i.slug);
    if (!c || !(i.quantity > 0)) continue;
    const pack = packFor(i.quantity, i.unit, toCatalogItemInput(c), preferred[i.slug]);
    const row = gapToListInput({ catalogItemId: c.item.id, planId, gap: i.quantity, unit: i.unit, pack });
    out.push({ ...row, note: [`${ROTATION_NOTE}${month}`, row.note].filter(Boolean).join(" · ") });
  }
  return out;
}

/**
 * Ayı talep eder ve o ayın döner kiler miktarlarını listeye ekler. Otomatik pilot kapalıysa ya da bu ay zaten
 * uygulandıysa null döner (veritabanına yazmaz). Çağıran yazma yetkisini (düzenleyici) denetlemiş olmalıdır.
 */
export async function applyRotationAutopilot(db: Db, householdId: string, userId: string, today: string): Promise<AutopilotResult | null> {
  const month = monthKey(today);
  const claimed = await db
    .update(household)
    .set({ rotationAppliedMonth: month })
    .where(
      and(
        eq(household.id, householdId),
        eq(household.rotationAutopilot, true),
        or(isNull(household.rotationAppliedMonth), lt(household.rotationAppliedMonth, month)),
      ),
    )
    .returning({ id: household.id });
  if (claimed.length === 0) return null;

  try {
    const model = await loadHouseholdModel(db, householdId);
    const plan = primaryPlan(model);
    if (!plan) return { month, added: 0, updated: 0, noRotation: true, planName: null };
    const input = buildEngineInput(model, plan, today);
    const rotation = computeTargets(input).rotation;
    if (!rotation) return { month, added: 0, updated: 0, noRotation: true, planName: plan.name };
    const items = rotationListItems(model, rotation, month, plan.id, input.preferredPacks);
    const { added, updated } = await addToList(db, householdId, userId, items);
    return { month, added, updated, noRotation: false, planName: plan.name };
  } catch (err) {
    // Ekleme yapılamadıysa talep geri alınır; bir sonraki açılışta yeniden denenir.
    await db
      .update(household)
      .set({ rotationAppliedMonth: null })
      .where(and(eq(household.id, householdId), eq(household.rotationAppliedMonth, month)));
    throw err;
  }
}

/** Ayarı açar/kapatır. Açılırken bu ay henüz uygulanmamış sayılır (ilk açılışta eklenir). */
export async function setRotationAutopilot(db: Db, householdId: string, enabled: boolean): Promise<void> {
  await db.update(household).set({ rotationAutopilot: enabled }).where(eq(household.id, householdId));
}
