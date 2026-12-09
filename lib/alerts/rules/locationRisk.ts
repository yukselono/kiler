/**
 * LOCATION_RISK (SPEC §7.1, §8.2): hassas ürün riskli konumda. Lot başına, risk başına bir aday.
 *
 * - Mevsimsel riskler (donma, soğuk, sıcak) yalnızca risk penceresinde (`riskSeasonAt`: kış = kış hazırlığı … 31 Mart,
 *   yaz = yaz hazırlığı … 30 Eylül) üretilir; eşik `${mevsim}-${pencereninBaşladığıYıl}:${tür}` → her mevsim yeniden.
 *   Kesin riskler (freeze_damage: winterMinC < 0, heat_sensitive: summerMaxC > maxStorageC) yüksek önem + anlık;
 *   belirsiz/tavsiye niteliğindekiler (freeze_unknown: donma testi, cold_performance) orta önem + özet.
 * - Mevsimsel olmayanlar (güneş, koku, nem, ağır) özet kanalında, önem `sensitivities.ts`'ten; eşik = tür.
 */
import { riskSeasonAt } from "@/lib/season/calendar";
import { RISK_TITLE } from "@/lib/alerts/messages";
import type { AlertCandidate } from "@/lib/alerts/types";
import { lotRef, type RuleContext } from "./common";
import { lotRisks, odorSourcesByLocation, riskSeasonYear, toRiskRef } from "./storage";

export function locationRiskRule(ctx: RuleContext): AlertCandidate[] {
  const season = riskSeasonAt(ctx.today, ctx.season);
  const seasonYear = season ? riskSeasonYear(ctx.today, season, ctx.season) : null;
  const odor = odorSourcesByLocation(ctx);
  const out: AlertCandidate[] = [];

  for (const lot of ctx.activeLots) {
    const found = lotRisks(lot, season, ctx, odor);
    if (!found) continue;
    const { location, risks } = found;
    for (const risk of risks) {
      const threshold = risk.seasonal ? `${risk.season}-${seasonYear}:${risk.kind}` : risk.kind;
      out.push({
        rule: "LOCATION_RISK",
        subjectType: "lot",
        subjectId: lot.id,
        threshold,
        severity: risk.severity,
        channel: risk.severity === "high" ? "instant" : "digest",
        title: `${lot.name}: ${RISK_TITLE[risk.kind]}`,
        message: `${location.name}: ${risk.message}`,
        payload: {
          lot: lotRef(lot, ctx),
          locationId: location.id,
          locationName: location.name,
          risk: toRiskRef(risk),
          season: risk.seasonal ? risk.season : null,
          seasonYear: risk.seasonal ? seasonYear : null,
        },
      });
    }
  }
  return out;
}
