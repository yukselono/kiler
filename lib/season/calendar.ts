/**
 * Mevsim takvimi (SPEC §8.3). Varsayılan: kış hazırlığı 15 Ekim, yaz hazırlığı 15 Mayıs (hane ayarından değişir).
 *
 * - Motor mevsimi (`seasonAt`): kış = [kış başlangıcı, yaz başlangıcı), yaz = [yaz başlangıcı, kış başlangıcı).
 * - Risk penceresi (`riskSeasonAt`): LOCATION_RISK kuralları kışın [kış başlangıcı … 31 Mart],
 *   yazın [yaz başlangıcı … 30 Eylül] arasında çalışır (SPEC: Kasım–Mart kış, Haziran–Eylül yaz profili,
 *   hazırlık tarihleriyle birlikte başlar).
 */
import { addDays, annualDate, parseIso } from "@/lib/dates";
import type { Season } from "@/lib/engine/types";

export interface SeasonSettings {
  /** 'MM-DD' */
  seasonWinterStart: string;
  /** 'MM-DD' */
  seasonSummerStart: string;
}

export const DEFAULT_SEASON: SeasonSettings = { seasonWinterStart: "10-15", seasonSummerStart: "05-15" };

/** Verilen yıl için kış ve yaz hazırlık tarihleri. */
export function seasonStartDates(year: number, s: SeasonSettings = DEFAULT_SEASON) {
  return { winter: annualDate(s.seasonWinterStart, year), summer: annualDate(s.seasonSummerStart, year) };
}

/** O günün mevsimi. */
export function seasonAt(today: string, s: SeasonSettings = DEFAULT_SEASON): Season {
  const { y } = parseIso(today);
  const { winter, summer } = seasonStartDates(y, s);
  // summer < winter aynı yıl içinde: [summer, winter) yaz, gerisi kış
  return today >= summer && today < winter ? "summer" : "winter";
}

/**
 * Planın kapsadığı mevsimler. `both` → iki mevsim. `auto` → bugünden plan sonuna kadar
 * (ayda bir örnekleyerek) rastlanan mevsimler.
 */
export function seasonsForPlan(
  today: string,
  days: number,
  seasonMode: "auto" | "both",
  s: SeasonSettings = DEFAULT_SEASON,
): Season[] {
  if (seasonMode === "both") return ["winter", "summer"];
  const found = new Set<Season>([seasonAt(today, s)]);
  for (let offset = 15; offset < days; offset += 15) found.add(seasonAt(addDays(today, offset), s));
  if (days > 0) found.add(seasonAt(addDays(today, Math.max(0, days - 1)), s));
  return (["winter", "summer"] as Season[]).filter((x) => found.has(x));
}

/** LOCATION_RISK için etkin mevsim penceresi; geçiş dönemlerinde null. */
export function riskSeasonAt(today: string, s: SeasonSettings = DEFAULT_SEASON): Season | null {
  const { y, m } = parseIso(today);
  const { winter, summer } = seasonStartDates(y, s);
  if (today >= winter || m <= 3) return "winter";
  if (today >= summer && m <= 9) return "summer";
  return null;
}
