/**
 * Kural kaydı: katalogdaki `rule_key` → kural. Yeni kalem için kural dosyası + katalog satırı yeterli (SPEC §10.4).
 */
import * as baby from "./baby";
import * as cooking from "./cooking";
import * as energy from "./energy";
import * as fixed from "./fixed";
import { foodShareRule, salt } from "./food";
import * as health from "./health";
import * as heating from "./heating";
import type { Rule } from "./helpers";
import * as hygiene from "./hygiene";
import { petFoodRule } from "./pets";
import * as safety from "./safety";
import * as water from "./water";

export type { Rule, TargetDraft } from "./helpers";

export const RULES: Readonly<Record<string, Rule>> = {
  // Su
  "water.drinking": water.drinkingWater,
  "water.hygiene": water.hygieneWater,
  "water.purification_tablets": water.purificationTablets,
  "water.filter": water.waterFilter,
  "water.bleach": water.bleach,
  "water.boil_gas": water.boilGas,
  // Gıda
  "food.ready": foodShareRule("ready"),
  "food.protein": foodShareRule("protein"),
  "food.canned_legumes": foodShareRule("cannedLegumes"),
  "food.dry": foodShareRule("dry"),
  "food.legumes": foodShareRule("legumes"),
  "food.nocook_carbs": foodShareRule("nocookCarbs"),
  "food.dense": foodShareRule("dense"),
  "food.breakfast": foodShareRule("breakfast"),
  "food.dried_fruit": foodShareRule("driedFruit"),
  "food.oil": foodShareRule("oil"),
  "food.sugar": foodShareRule("sugar"),
  "food.salt": salt,
  // Evcil hayvan
  "pets.food_cat": petFoodRule("cat"),
  "pets.food_dog": petFoodRule("dog"),
  "pets.food_other": petFoodRule("other"),
  // Bebek
  "baby.formula": baby.formula,
  "baby.complementary": baby.complementary,
  "baby.diapers": baby.diapers,
  "baby.wipes": baby.babyWipes,
  "baby.sleepsack_25": baby.sleepsack25,
  "baby.sleepsack_35": baby.sleepsack35,
  "baby.thermometer": baby.roomThermometer,
  "baby.fixed": baby.babyFixed,
  // Hijyen
  "hygiene.toilet_paper": hygiene.toiletPaper,
  "hygiene.wet_wipes": hygiene.wetWipes,
  "hygiene.cat_litter": hygiene.catLitter,
  "hygiene.garbage_bags": hygiene.garbageBags,
  "hygiene.sanitizer": hygiene.sanitizer,
  "hygiene.pads": hygiene.pads,
  // Sağlık
  "health.masks": health.masks,
  "health.regular_meds": health.regularMeds,
  // Pişirme
  "cooking.stove": cooking.campStove,
  "cooking.gas": cooking.cookingGas,
  "cooking.lighters": cooking.lighters,
  "cooking.matches": cooking.matches,
  "cooking.can_opener": cooking.canOpener,
  // Güvenlik
  "safety.co": safety.coDetector,
  "safety.extinguisher": safety.extinguisher,
  "safety.fire_blanket": safety.fireBlanket,
  // Isınma ve evden çıkış
  "heating.blankets": heating.blankets,
  "heating.thermal": heating.thermal,
  "heating.wool": heating.wool,
  "evac.thermal_blanket": heating.evacThermalBlanket,
  "evac.bag": heating.evacBag,
  // Enerji ve iletişim
  "energy.powerbank": energy.powerbank,
  "energy.car_charger": energy.carCharger,
  "energy.solar": energy.solarPanel,
  "energy.power_station": energy.powerStation,
  "energy.headlamp": energy.headlamp,
  "energy.area_lamp": energy.areaLamp,
  "energy.battery_aa": energy.batteryAA,
  "energy.battery_aaa": energy.batteryAAA,
  "comms.radio": energy.radio,
  // Sabit ve görevler
  fixed: fixed.fixed,
  // Yalnızca seçilen riskle önerilen kalemler: miktarı ../risk-items.ts verir
  risk: () => null,
  "fixed.per_person": fixed.fixedPerPerson,
  "fixed.per_adult": fixed.fixedPerAdult,
  "fixed.water_outage": fixed.fixedWaterOutage,
  "fixed.power_outage": fixed.fixedPowerOutage,
  "fixed.winter": fixed.fixedWinter,
  todo: fixed.todo,
  "todo.regular_meds": health.todoRegularMeds,
};

/** Görev kuralları: sıfır miktarda da düşürülmez */
export function isTodoRule(ruleKey: string | null | undefined): boolean {
  return ruleKey === "todo" || !!ruleKey?.startsWith("todo.");
}
