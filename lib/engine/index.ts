/**
 * Öneri motoru — genel API. Saf fonksiyonlar; veritabanı, dosya sistemi ya da Next.js bağımlılığı yok.
 *
 *   const result = computeTargets(input);                       // hedefler, mevsimler, kesintiler, döner kiler, özet
 *   const effective = applyOverrides(result.targets, stored);   // elle düzeltmeler ("elle" etiketi, sıfırla)
 *   const lines = computeStock({ targets: effective, lots, today, days, evacuation, params, catalog });
 *   const { score, criticalScore } = computeScore(lines, params);
 */
export * from "./types";
export {
  DEFAULT_PARAMS,
  getParam,
  mergeParams,
  overriddenParamPaths,
  type DefaultDevice,
  type DiaperBand,
  type FoodShares,
  type FoodShelfLife,
  type KcalBand,
  type Params,
  type ParamsOverride,
} from "./params";
export { compareTargets, computeTargets, packReason } from "./compute";
export { buildContext, inPlanScope, type EngineContext, type PersonCtx } from "./context";
export {
  applyOverrides,
  clearOverride,
  isActiveOverride,
  resetOverride,
  type ApplyOverridesOptions,
  type EffectiveTarget,
  type StoredTargetOverride,
} from "./overrides";
export {
  computeStock,
  convertLotToTargetUnit,
  effectiveExpiry,
  evaluateLot,
  isEligibleLot,
  type ComputeStockInput,
} from "./gap";
export { computeScore } from "./score";
export { coverFoodGaps, type CoverFoodInput } from "./food-pool";
export { packFor, repack } from "./pack";
export { buildRotation, rotationMonthCount } from "./rotation";
export { isTodoRule, RULES, type Rule, type TargetDraft } from "./rules";
export { convertUnit, isCountUnit, normalizeUnit } from "./units";
export { ceilInt, fixFloat, roundKcal, roundUp } from "./round";
export * as needs from "./needs";
export {
  isValveConsumable,
  isValveType,
  lotValveType,
  resolveStoveValve,
  type StoveValve,
  VALVE_TYPES,
  type ValveType,
  valveLabel,
  valveMatches,
  valveTypeHelp,
  valveTypeLabel,
} from "./valve";
export { PET_FOOD_RULE_KEY, petFoodKind, type PetFoodKind } from "./rules/pets";
