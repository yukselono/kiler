/**
 * Bir hedef kalemi satın alınarak mı karşılanır? Satın alınmayanlar alışveriş listesine ve bütçe planına girmez
 * (SPEC §5.6): yapılacak işler, hekime danışılacak kalemler ve evde hazırlanan kalemler (nakit, belge kopyası, kâğıt
 * telefon listesi). Bunlar planda ve panoda eksik olarak görünmeye devam eder.
 */
import type { Priority } from "@/lib/engine/types";

export const TASK_CATEGORY = "Yapılacak";
/** Yapılacak işlerin birimi: "0 / 1 görev" yerine "Yapılacak" yazılır */
export const TASK_UNIT = "görev";

/** Genel katalogda mağazadan alınmayan, hazırlanan kalemler. */
const PREPARED_SLUGS: ReadonlySet<string> = new Set(["nakit-para", "belge-kopyalari", "telefon-listesi"]);

export function isBuyable(item: { slug: string; category: string; householdId?: string | null }, priority: Priority): boolean {
  if (item.category === TASK_CATEGORY || priority === "doktora") return false;
  return !(item.householdId == null && PREPARED_SLUGS.has(item.slug));
}
