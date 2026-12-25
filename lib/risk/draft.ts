/**
 * Plan formunun taslağı: plan + hanenin yeri + çıkış çantası. Risk ya da yer değişince süre, kesintiler ve çanta öneriyi
 * izler; hane bunlardan birini kendisi değiştirdiyse o değer korunur (SPEC §5.23).
 */
import type { HouseholdInput } from "@/lib/engine/types";
import type { PlanForm } from "@/lib/schemas";
import { type Place, planSuggestion, type PlanSuggestion, suggestedRisks } from "./plan";
import { type PlanRisks, RISK_KEYS } from "./risks";

export interface PlaceValue {
  country: string;
  city: string;
  district: string;
}

export interface PlanDraft {
  plan: PlanForm;
  place: PlaceValue;
  /** Çıkış çantası planı açık mı */
  bag: boolean;
}

type Home = Pick<HouseholdInput, "floor">;

export const toPlace = (p: PlaceValue): Place => ({ country: p.country, city: p.city || null, district: p.district || null });

export const suggestionOf = (d: PlanDraft, home: Home): PlanSuggestion => planSuggestion(d.plan.risks ?? {}, toPlace(d.place), home);

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

function follow(before: PlanDraft, next: PlanDraft, home: Home): PlanDraft {
  // Risk ilk kez seçiliyorsa öneri olduğu gibi gelir
  const old = before.plan.risks ? suggestionOf(before, home) : null;
  const now = suggestionOf(next, home);
  return {
    ...next,
    plan: {
      ...next.plan,
      days: !old || next.plan.days === old.days ? now.days : next.plan.days,
      outages: !old || sameSet(next.plan.outages ?? [], old.outages) ? now.outages : next.plan.outages,
    },
    bag: !old || next.bag === old.bag ? now.bag : next.bag,
  };
}

export function chooseRisks(draft: PlanDraft, risks: PlanRisks, home: Home): PlanDraft {
  return follow(draft, { ...draft, plan: { ...draft.plan, risks } }, home);
}

/** Yer değişince eski yerin kendiliğinden seçtikleri çıkar, yeninin önerdikleri girer; hanenin kendi seçtikleri kalır. */
export function changePlace(draft: PlanDraft, place: PlaceValue, home: Home): PlanDraft {
  if (!draft.plan.risks) return { ...draft, place };
  const old = suggestedRisks(toPlace(draft.place));
  const risks: PlanRisks = suggestedRisks(toPlace(place));
  for (const key of RISK_KEYS) {
    const choice = draft.plan.risks[key];
    if (choice && !(old[key] && choice === "auto")) risks[key] = choice;
  }
  return follow(draft, { ...draft, place, plan: { ...draft.plan, risks } }, home);
}

/** Formun başlangıcı: önerilen riskler seçili */
export function suggestRisks(draft: PlanDraft, home: Home): PlanDraft {
  return chooseRisks({ ...draft, plan: { ...draft.plan, risks: null } }, suggestedRisks(toPlace(draft.place)), home);
}
