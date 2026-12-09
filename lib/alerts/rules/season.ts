/**
 * SEASON_WINTER ve SEASON_SUMMER (SPEC §7.1, §8.3): hazırlık günü (varsayılan 15 Ekim / 15 Mayıs) ile
 * `seasonWindowDays` gün sonrası arasında (yarı açık aralık) hane için tek aday; eşik = hazırlık yılı ("2026").
 * Yüksek önem, anlık (açık kaldığı sürece özette de görünür). Pencere bitince aday düşer → `reconcile` çözer.
 *
 * Yük:
 * - Kış: winterMinC < 0 konumdaki donmaya hassas lotlar (AC-ALR-02), cam kavanoz uyarısı, soğuk konumdaki
 *   cold_performance lotları, sıcaklığı bilinmeyen ısıtılmayan konumlardaki donmaya hassas lotlar
 *   + bu konumların listesi (donma testi) + kontrol listesi.
 * - Yaz: summerMaxC > maxStorageC olan konumdaki ısıya hassas lotlar, güneş alan konumdaki güneşe hassas lotlar
 *   + kontrol listesi.
 */
import { addDays, ageInMonths, annualDate, formatDateTr, parseIso } from "@/lib/dates";
import { DEFAULT_PARAMS } from "@/lib/engine/params";
import type { Season } from "@/lib/engine/types";
import { formatNumber } from "@/lib/i18n/tr";
import { isUnknownColdLocation, type StorageRiskKind } from "@/lib/season/sensitivities";
import {
  FREEZE_TEST_TEXT,
  SEASON_TITLE,
  summerChecklist,
  winterChecklist,
} from "@/lib/alerts/messages";
import { SEVERITY_RANK, type AlertCandidate, type SeasonPayload, type SeasonRiskItem } from "@/lib/alerts/types";
import { cmp, cmpName, hasSensitivity, lotRef, validDate, type RuleContext } from "./common";
import { lotRisks, toRiskRef } from "./storage";

const SEASON_KINDS: Record<Season, ReadonlySet<StorageRiskKind>> = {
  winter: new Set<StorageRiskKind>(["freeze_damage", "freeze_unknown", "cold_performance"]),
  summer: new Set<StorageRiskKind>(["heat_sensitive", "sunlight_sensitive"]),
};

/** 0–3 yaş çocuk var mı (bebek TOG tulumu maddesi için). */
function hasSmallChild(ctx: RuleContext): boolean {
  return (ctx.state.people ?? []).some((p) => {
    const birth = validDate(p.birthDate);
    return birth != null && birth <= ctx.today && ageInMonths(birth, ctx.today) < 36;
  });
}

function seasonItems(season: Season, ctx: RuleContext): SeasonRiskItem[] {
  const kinds = SEASON_KINDS[season];
  const items: { item: SeasonRiskItem; worst: number }[] = [];
  for (const lot of ctx.activeLots) {
    const found = lotRisks(lot, season, ctx);
    if (!found) continue;
    const risks = found.risks.filter((r) => kinds.has(r.kind));
    if (risks.length === 0) continue;
    items.push({
      item: { lot: lotRef(lot, ctx), risks: risks.map(toRiskRef) },
      worst: Math.min(...risks.map((r) => SEVERITY_RANK[r.severity])),
    });
  }
  items.sort(
    (a, b) =>
      a.worst - b.worst ||
      (a.item.lot.locationName ?? "").localeCompare(b.item.lot.locationName ?? "", "tr") ||
      a.item.lot.name.localeCompare(b.item.lot.name, "tr") ||
      cmp(a.item.lot.lotId, b.item.lot.lotId),
  );
  return items.map((x) => x.item);
}

function seasonCandidate(season: Season, year: number, start: string, windowEnd: string, ctx: RuleContext): AlertCandidate {
  const items = seasonItems(season, ctx);
  const unknownLocations =
    season === "winter"
      ? [...ctx.locationById.values()]
          .filter(isUnknownColdLocation)
          .sort(cmpName)
          .map((loc) => ({
            locationId: loc.id,
            locationName: loc.name,
            sensitiveLotCount: ctx.activeLots.filter(
              (l) =>
                l.locationId === loc.id && (hasSensitivity(l, "freeze_damage") || hasSensitivity(l, "glass_crack")),
            ).length,
            message: FREEZE_TEST_TEXT,
          }))
      : [];
  const heatMultiplier = ctx.state.params?.water?.heatMultiplier ?? DEFAULT_PARAMS.water.heatMultiplier;
  const checklist = season === "winter" ? winterChecklist(hasSmallChild(ctx)) : summerChecklist(formatNumber(heatMultiplier, 2));

  const parts: string[] = [];
  if (items.length > 0) {
    parts.push(
      season === "winter"
        ? `Donmaya ya da soğuğa hassas ${items.length} ürün riskli konumda.`
        : `Isıya ya da güneşe hassas ${items.length} ürün riskli konumda.`,
    );
  }
  if (unknownLocations.length > 0) parts.push(`${unknownLocations.length} konumda donma testi gerekli.`);
  if (parts.length === 0) parts.push("Riskli konumda ürün görünmüyor.");
  parts.push("Kontrol listesini gözden geçirin.");

  const payload: SeasonPayload = {
    season,
    year,
    startDate: start,
    startDateText: formatDateTr(start),
    windowEnd,
    items,
    unknownLocations,
    checklist,
  };
  const common = {
    subjectType: "household" as const,
    subjectId: "household",
    threshold: String(year),
    severity: "high" as const,
    channel: "instant" as const,
    title: SEASON_TITLE[season],
    message: parts.join(" "),
    payload,
  };
  return season === "winter" ? { rule: "SEASON_WINTER", ...common } : { rule: "SEASON_SUMMER", ...common };
}

export function seasonRules(ctx: RuleContext): AlertCandidate[] {
  const { y } = parseIso(ctx.today);
  const windowDays = Math.max(1, Math.floor(ctx.alerts.seasonWindowDays));
  const out: AlertCandidate[] = [];
  for (const season of ["winter", "summer"] as const) {
    const mmdd = season === "winter" ? ctx.season.seasonWinterStart : ctx.season.seasonSummerStart;
    // Geçen yılın penceresi de denenir (ör. hazırlık 20 Aralık ise pencere Ocak'a taşar).
    for (const year of [y - 1, y]) {
      const start = annualDate(mmdd, year);
      const windowEnd = addDays(start, windowDays);
      if (ctx.today >= start && ctx.today < windowEnd) out.push(seasonCandidate(season, year, start, windowEnd, ctx));
    }
  }
  return out;
}
