/**
 * CHILD_REACH (SPEC §7.1, §8.2): hanede `childReachMinMonths` (6) ay ile `childReachMaxMonths` (120 = 10 yaş)
 * arası çocuk varsa, `hazard_child` ürün yere yakın ve kilitsiz konumda (`floorLevelOpen && !childLock`)
 * → yüksek önem, bir kez anlık (eşik 'once').
 */
import { ageInMonths } from "@/lib/dates";
import { ADVICE } from "@/lib/alerts/messages";
import type { AlertCandidate } from "@/lib/alerts/types";
import { cmp, hasSensitivity, lotRef, validDate, type RuleContext } from "./common";

export function childReachRule(ctx: RuleContext): AlertCandidate[] {
  const min = ctx.alerts.childReachMinMonths;
  const max = ctx.alerts.childReachMaxMonths;
  const children = (ctx.state.people ?? [])
    .flatMap((p) => {
      const birth = validDate(p.birthDate);
      if (!birth || birth > ctx.today) return [];
      const ageMonths = ageInMonths(birth, ctx.today);
      return ageMonths >= min && ageMonths < max ? [{ personId: p.id, nickname: p.nickname, ageMonths }] : [];
    })
    .sort((a, b) => a.ageMonths - b.ageMonths || cmp(a.personId, b.personId));
  if (children.length === 0) return [];

  const out: AlertCandidate[] = [];
  for (const lot of ctx.activeLots) {
    if (!hasSensitivity(lot, "hazard_child") || !lot.locationId) continue;
    const location = ctx.locationById.get(lot.locationId);
    if (!location || !location.floorLevelOpen || location.childLock) continue;
    out.push({
      rule: "CHILD_REACH",
      subjectType: "lot",
      subjectId: lot.id,
      threshold: "once",
      severity: "high",
      channel: "instant",
      title: `${lot.name}: çocuğun erişebileceği yerde`,
      message: `${location.name} yere yakın ve kilitsiz. ${ADVICE.childReach}`,
      payload: {
        lot: lotRef(lot, ctx),
        locationId: location.id,
        locationName: location.name,
        children,
        advice: ADVICE.childReach,
      },
    });
  }
  return out;
}
