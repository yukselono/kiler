/**
 * AGE_MILESTONE (SPEC §5.10): kişinin yaşı bir eşiği geçti → "hedefleriniz değişti" bildirimi.
 *
 * Eşik günleri: doğum + N ay, N ∈ {4, 6, 12, 24} ∪ {3, 6, 9, …, 36} (beden kontrolleri);
 * doğum + N yıl, N ∈ {4, 9, 14, 19, 60} (kalori bandı). Aynı ay iki listede varsa (6, 12, 24) tek aday,
 * birleşik mesaj. Aday: eşikGünü ≤ bugün < eşikGünü + milestoneWindowDays; eşik `m${N}` / `y${N}`.
 * Orta önem, anlık. `payload.targetDiffs` boş bırakılır; DB çalıştırıcısı hedefleri yeniden hesaplayıp doldurur.
 */
import { addDays, addMonths, ageInMonths, formatDateTr } from "@/lib/dates";
import { DEFAULT_PARAMS, type DiaperBand } from "@/lib/engine/params";
import { MILESTONE_TEXT, diaperCountText, diaperSizeCheckText, milestoneTitle } from "@/lib/alerts/messages";
import { formatDiaperSize } from "@/lib/person-fields";
import type { AlertCandidate, AlertPerson, MilestoneItemKey, MilestonePayload } from "@/lib/alerts/types";
import { cmp, validDate, type RuleContext } from "./common";

/** SPEC §5.10 tablosundaki ay eşikleri */
export const MONTH_MILESTONES = [4, 6, 12, 24] as const;
/** Her 3 ayda bir beden kontrolü (0–3 yaş) */
export const SIZE_CHECK_MONTHS = [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36] as const;
/** Kalori bandının değiştiği yaşlar */
export const YEAR_MILESTONES = [4, 9, 14, 19, 60] as const;

/** Tam ay yaşa göre günlük bez varsayımı (bantların üst sınırı hariç). */
export function diapersPerDay(months: number, bands: readonly DiaperBand[]): number | null {
  const band = bands.find((b) => b.maxMonths == null || months < b.maxMonths);
  return band ? band.perDay : null;
}

type Item = { key: MilestoneItemKey; message: string };

function monthItems(n: number, person: AlertPerson, bands: readonly DiaperBand[]): Item[] {
  const items: Item[] = [];
  if (n === 4) items.push({ key: "complementary_food", message: MILESTONE_TEXT.complementary_food });
  if (n === 6) items.push({ key: "water_start", message: MILESTONE_TEXT.water_start });
  if (n === 12) {
    items.push({ key: "formula_stage", message: MILESTONE_TEXT.formula_stage });
    items.push({ key: "uht_milk", message: MILESTONE_TEXT.uht_milk });
  }
  if (n === 24) items.push({ key: "leave_baby_module", message: MILESTONE_TEXT.leave_baby_module });
  if (person.usesDiapers) {
    const before = diapersPerDay(n - 1, bands);
    const after = diapersPerDay(n, bands);
    if (before != null && after != null && before !== after) {
      items.push({ key: "diaper_count", message: diaperCountText(before, after) });
    }
  }
  if ((SIZE_CHECK_MONTHS as readonly number[]).includes(n)) {
    items.push({
      key: "size_check",
      message: person.usesDiapers
        ? diaperSizeCheckText(formatDiaperSize(person.diaperSize))
        : MILESTONE_TEXT.size_check_sleepsack,
    });
  }
  return items;
}

function candidate(
  person: AlertPerson,
  birth: string,
  unit: "month" | "year",
  value: number,
  date: string,
  items: Item[],
  ctx: RuleContext,
): AlertCandidate {
  const milestone = `${unit === "month" ? "m" : "y"}${value}`;
  const payload: MilestonePayload = {
    personId: person.id,
    nickname: person.nickname,
    birthDate: birth,
    milestone,
    unit,
    value,
    milestoneDate: date,
    milestoneDateText: formatDateTr(date),
    ageMonths: ageInMonths(birth, ctx.today),
    items,
    targetDiffs: [],
  };
  return {
    rule: "AGE_MILESTONE",
    subjectType: "person",
    subjectId: person.id,
    threshold: milestone,
    severity: "medium",
    channel: "instant",
    title: milestoneTitle(person.nickname, unit, value),
    message: items.map((i) => i.message).join(" "),
    payload,
  };
}

export function ageMilestoneRule(ctx: RuleContext): AlertCandidate[] {
  const window = Math.max(1, Math.floor(ctx.alerts.milestoneWindowDays));
  const bands = ctx.state.params?.hygiene?.diaperBands ?? DEFAULT_PARAMS.hygiene.diaperBands;
  const inWindow = (date: string) => date <= ctx.today && ctx.today < addDays(date, window);
  const months = [...new Set<number>([...MONTH_MILESTONES, ...SIZE_CHECK_MONTHS])].sort((a, b) => a - b);
  const people = [...(ctx.state.people ?? [])].sort((a, b) => cmp(a.id, b.id));
  const out: AlertCandidate[] = [];

  for (const person of people) {
    const birth = validDate(person.birthDate);
    if (!birth || birth > ctx.today) continue;
    for (const n of months) {
      const date = addMonths(birth, n);
      if (!inWindow(date)) continue;
      const items = monthItems(n, person, bands);
      if (items.length > 0) out.push(candidate(person, birth, "month", n, date, items, ctx));
    }
    for (const n of YEAR_MILESTONES) {
      const date = addMonths(birth, n * 12);
      if (!inWindow(date)) continue;
      out.push(candidate(person, birth, "year", n, date, [{ key: "kcal_band", message: MILESTONE_TEXT.kcal_band }], ctx));
    }
  }
  return out;
}
