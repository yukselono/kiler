/**
 * `evaluate(state, today) → AlertCandidate[]` (SPEC §10.4): tüm kuralları değerlendirir. Saf ve deterministik:
 * saat okunmaz, `today` dışarıdan gelir; girdi dizilerinin sırası sonucu değiştirmez.
 *
 * Sıra: önem (kritik → düşük), SPEC §7.1 kural sırası, nesne türü, nesne kimliği, eşik.
 * Aynı anahtar (kural|nesne türü|nesne|eşik) birden çok kez üretilirse ilki kalır.
 */
import { isValidIso } from "@/lib/dates";
import { alertKey } from "./dedupe";
import { ALERT_RULES, SEVERITY_RANK, type AlertCandidate, type AlertRule, type AlertState } from "./types";
import { buildRuleContext, cmp, type RuleContext } from "./rules/common";
import { checkDueRule } from "./rules/checks";
import { childReachRule } from "./rules/childReach";
import { expiryRules } from "./rules/expiry";
import { locationRiskRule } from "./rules/locationRisk";
import { ageMilestoneRule } from "./rules/milestones";
import { noDateRule } from "./rules/noDate";
import { orderDueRule } from "./rules/orders";
import { quakeRule } from "./rules/quake";
import { seasonRules } from "./rules/season";
import { stockRules } from "./rules/stock";
import { useSoonRule } from "./rules/useSoon";
import { weatherRules } from "./rules/weather";

export type RuleFn = (ctx: RuleContext) => AlertCandidate[];

export const RULE_FUNCTIONS: readonly RuleFn[] = [
  expiryRules, // EXPIRY_SOON, EXPIRED_STT, EXPIRED_TETT, EXPIRED_SKT
  useSoonRule, // USE_SOON
  stockRules, // MISSING_CRITICAL, BELOW_TARGET
  noDateRule, // NO_DATE
  checkDueRule, // CHECK_DUE
  seasonRules, // SEASON_WINTER, SEASON_SUMMER
  locationRiskRule, // LOCATION_RISK
  weatherRules, // FROST_FORECAST, HEAT_FORECAST, STORM_FORECAST
  childReachRule, // CHILD_REACH
  ageMilestoneRule, // AGE_MILESTONE
  orderDueRule, // ORDER_DUE
  quakeRule, // QUAKE_NEARBY
];

const RULE_INDEX = Object.fromEntries(ALERT_RULES.map((r, i) => [r, i])) as Record<AlertRule, number>;

export function compareCandidates(a: AlertCandidate, b: AlertCandidate): number {
  return (
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    RULE_INDEX[a.rule] - RULE_INDEX[b.rule] ||
    cmp(a.subjectType, b.subjectType) ||
    cmp(a.subjectId, b.subjectId) ||
    cmp(a.threshold, b.threshold)
  );
}

/**
 * @param state hane verisi (bkz. AlertState)
 * @param today hane saat dilimindeki bugün, 'YYYY-MM-DD' (ör. `todayInTz(household.timezone, now)`)
 */
export function evaluate(state: AlertState, today: string): AlertCandidate[] {
  if (!isValidIso(today)) throw new Error(`evaluate: geçersiz gün "${today}" (YYYY-MM-DD bekleniyor)`);
  const ctx = buildRuleContext(state, today);
  const all = RULE_FUNCTIONS.flatMap((fn) => fn(ctx)).sort(compareCandidates);
  const seen = new Set<string>();
  return all.filter((c) => {
    const key = alertKey(c);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
