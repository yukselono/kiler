/**
 * LOCATION_RISK ve SEASON_* kurallarının ortak yardımcıları: lot → konum → saklama riskleri.
 */
import { annualDate, parseIso } from "@/lib/dates";
import type { Season } from "@/lib/engine/types";
import type { SeasonSettings } from "@/lib/season/calendar";
import { storageRisks, type StorageRisk } from "@/lib/season/sensitivities";
import type { AlertLocation, AlertLot, StorageRiskRef } from "@/lib/alerts/types";
import { cmp, hasSensitivity, type RuleContext } from "./common";

/** Konum kimliği → o konumdaki koku/kimyasal kaynağı (`odor_source`) etkin lotlar. */
export function odorSourcesByLocation(ctx: RuleContext): Map<string, { id: string; name: string }[]> {
  const map = new Map<string, { id: string; name: string }[]>();
  for (const lot of ctx.activeLots) {
    if (!lot.locationId || !hasSensitivity(lot, "odor_source")) continue;
    const list = map.get(lot.locationId) ?? [];
    list.push({ id: lot.id, name: lot.name });
    map.set(lot.locationId, list);
  }
  return map;
}

/** Lotun konumu bulunursa konum ve riskleri; konumsuz lot için null. */
export function lotRisks(
  lot: AlertLot,
  season: Season | null,
  ctx: RuleContext,
  odor?: Map<string, { id: string; name: string }[]>,
): { location: AlertLocation; risks: StorageRisk[] } | null {
  if (!lot.locationId) return null;
  const location = ctx.locationById.get(lot.locationId);
  if (!location) return null;
  const odorSources = [
    ...new Set(
      (odor?.get(location.id) ?? [])
        .filter((s) => s.id !== lot.id)
        .map((s) => s.name),
    ),
  ].sort((a, b) => a.localeCompare(b, "tr") || cmp(a, b));
  const risks = storageRisks(
    { sensitivities: lot.sensitivities ?? [], maxStorageC: lot.maxStorageC },
    location,
    season,
    { odorSources },
  );
  return { location, risks };
}

export function toRiskRef(risk: StorageRisk): StorageRiskRef {
  return { kind: risk.kind, severity: risk.severity, seasonal: risk.seasonal, message: risk.message };
}

/** Risk penceresinin başladığı yıl: kış 2026 = Ekim 2026 – Mart 2027 (Ocak–Mart'ta bir önceki yıl). */
export function riskSeasonYear(today: string, season: Season, s: SeasonSettings): number {
  const { y } = parseIso(today);
  const start = annualDate(season === "winter" ? s.seasonWinterStart : s.seasonSummerStart, y);
  return today >= start ? y : y - 1;
}
