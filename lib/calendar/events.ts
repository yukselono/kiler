/**
 * Takvim beslemesinin etkinlikleri (saf): lot son tarihleri (+14 gün önce hatırlatma), kontroller, mevsim
 * geçişleri (SPEC §8.3), sipariş teslim tarihleri, bebek/çocuk yaş dönümleri. Veriyi çağıran yükler.
 */
import { MONTH_MILESTONES, SIZE_CHECK_MONTHS } from "@/lib/alerts/rules/milestones";
import { MILESTONE_TEXT, milestoneTitle, SEASON_TITLE, summerChecklist, winterChecklist } from "@/lib/alerts/messages";
import { addDays, addMonths, annualDate, ageInMonths, formatLotDate, parseIso } from "@/lib/dates";
import type { DatePrecision, DateType, LotStatus } from "@/lib/engine/types";
import { checkKindLabel, formatNumber } from "@/lib/i18n/tr";
import { effectiveExpiry } from "@/lib/inventory/status";
import type { IcsEvent } from "./ics";

export const REMINDER_DAYS = 14;
/** Geçmişe dönük ne kadar etkinlik gösterilir (gün) */
export const PAST_WINDOW_DAYS = 30;
/** Yaş dönümleri: ileriye kaç ay */
const MILESTONE_AHEAD_MONTHS = 24;
/** Çocuk sayılan üst yaş (yıl dönümleri bu yaşa kadar) */
const CHILD_YEAR_MILESTONES = [4, 9, 14, 19] as const;
const SIZE_CHECK_MAX_MONTHS = 36;

export interface FeedHousehold {
  id: string;
  name: string;
  seasonWinterStart: string;
  seasonSummerStart: string;
  /** 0–3 yaş çocuk var mı (kış listesindeki uyku tulumu maddesi) */
  hasSmallChild: boolean;
  /** Yaz listesindeki sıcak hava çarpanı metni (ör. "1,5") */
  heatMultiplierText: string;
}

export interface FeedLot {
  id: string;
  householdId: string;
  title: string;
  quantity: number;
  unit: string;
  status: LotStatus;
  dateType: DateType;
  expiresOn: string | null;
  datePrecision: DatePrecision | null;
  openedOn: string | null;
  useWithinDaysAfterOpen: number | null;
  locationName: string | null;
}

export interface FeedCheck {
  id: string;
  householdId: string;
  kind: keyof typeof checkKindLabel;
  nextDueOn: string;
  subject: string | null;
}

export interface FeedOrderLine {
  id: string;
  householdId: string;
  title: string;
  eta: string;
  site: string;
  orderNo: string | null;
}

export interface FeedPerson {
  id: string;
  householdId: string;
  nickname: string;
  birthDate: string;
  usesDiapers: boolean;
}

export interface FeedInput {
  households: FeedHousehold[];
  lots: FeedLot[];
  checks: FeedCheck[];
  orderLines: FeedOrderLine[];
  people: FeedPerson[];
  today: string;
  /** Uygulama adresi (https://…); bağlantılar ve UID alanı bundan */
  appUrl: string;
}

const DATE_WORD: Record<DateType, string> = { STT: "Son tüketim", TETT: "Tavsiye edilen tüketim", SKT: "Son kullanma", check: "Kontrol", none: "Tarih" };

export function buildFeedEvents(input: FeedInput): IcsEvent[] {
  const { today, appUrl } = input;
  const host = (() => {
    try {
      return new URL(appUrl).host || "kiler";
    } catch {
      return "kiler";
    }
  })();
  const base = appUrl.replace(/\/$/, "");
  const multi = input.households.length > 1;
  const hhName = new Map(input.households.map((h) => [h.id, h.name]));
  const prefix = (householdId: string) => (multi ? `[${hhName.get(householdId) ?? "Hane"}] ` : "");
  const from = addDays(today, -PAST_WINDOW_DAYS);
  const uid = (key: string) => `${key}@${host}`;
  const events: IcsEvent[] = [];

  // Lotlar: son tarih ve 14 gün önce hatırlatma
  for (const l of input.lots) {
    if (l.status !== "active" && l.status !== "opened" && l.status !== "in_bag") continue;
    const exp = effectiveExpiry(l);
    if (!exp || exp < from) continue;
    const fromOpening = l.status === "opened" && l.openedOn != null && l.useWithinDaysAfterOpen != null && exp !== l.expiresOn;
    const qty = `${formatNumber(l.quantity, 2)} ${l.unit}`;
    const where = l.locationName ? ` · ${l.locationName}` : l.status === "in_bag" ? " · acil çanta" : "";
    const what = fromOpening ? "Açıldıktan sonraki süre doluyor" : `${DATE_WORD[l.dateType]} tarihi`;
    const description = [
      `${l.title}: ${qty}${where}.`,
      `${what}: ${fromOpening ? formatLotDate(exp) : formatLotDate(exp, l.datePrecision)}.`,
      l.dateType === "TETT" && !fromOpening ? "TETT geçince kalite düşer; çoğu zaman güvenle tüketilebilir." : null,
      `${base}/envanter/${l.id}`,
    ]
      .filter(Boolean)
      .join("\n");
    events.push({
      uid: uid(`lot-expiry-${l.id}`),
      date: exp,
      summary: `${prefix(l.householdId)}Tarihi doluyor: ${l.title}`,
      description,
      url: `${base}/envanter/${l.id}`,
      categories: ["Kiler", "Son tarih"],
    });
    const remind = addDays(exp, -REMINDER_DAYS);
    if (remind >= from) {
      events.push({
        uid: uid(`lot-reminder14-${l.id}`),
        date: remind,
        summary: `${prefix(l.householdId)}${REMINDER_DAYS} gün kaldı: ${l.title}`,
        description: `${description}\nGündelik yemeklerde kullanıp yerine yenisini alın (döner kiler).`,
        url: `${base}/envanter/${l.id}`,
        categories: ["Kiler", "Hatırlatma"],
      });
    }
  }

  // Kontroller (şarj, pil testi, basınç, sensör, çanta gözden geçirme, donma testi)
  for (const c of input.checks) {
    if (c.nextDueOn < from) continue;
    const label = checkKindLabel[c.kind] ?? "Kontrol";
    events.push({
      uid: uid(`check-${c.id}`),
      date: c.nextDueOn,
      summary: `${prefix(c.householdId)}${label}${c.subject ? `: ${c.subject}` : ""}`,
      description: `Bakım kontrolü zamanı. Yaptıktan sonra uygulamada "Yapıldı" olarak işaretleyin; bir sonraki tarih kendiliğinden ayarlanır.\n${base}/pano#kontroller`,
      url: `${base}/pano#kontroller`,
      categories: ["Kiler", "Kontrol"],
    });
  }

  // Mevsim geçişleri (her yıl tekrarlanır)
  const { y } = parseIso(today);
  for (const h of input.households) {
    for (const season of ["winter", "summer"] as const) {
      const mmdd = season === "winter" ? h.seasonWinterStart || "10-15" : h.seasonSummerStart || "05-15";
      let date: string;
      try {
        date = annualDate(mmdd, y);
      } catch {
        continue;
      }
      // İlk tekrar geçen yıla düşerse yine de yıllık kural geleceği kapsar
      if (date < from) date = annualDate(mmdd, y + 1);
      const list = season === "winter" ? winterChecklist(h.hasSmallChild) : summerChecklist(h.heatMultiplierText);
      events.push({
        uid: uid(`season-${season}-${h.id}`),
        date,
        rrule: "FREQ=YEARLY",
        summary: `${prefix(h.id)}${SEASON_TITLE[season]}`,
        description: `${list.map((i) => `• ${i.text}`).join("\n")}\n${base}/pano`,
        url: `${base}/pano`,
        categories: ["Kiler", "Mevsim"],
      });
    }
  }

  // Sipariş teslim tarihleri
  for (const o of input.orderLines) {
    if (o.eta < from) continue;
    const order = [o.site, o.orderNo ? `#${o.orderNo}` : null].filter(Boolean).join(" ");
    events.push({
      uid: uid(`order-line-${o.id}`),
      date: o.eta,
      summary: `${prefix(o.householdId)}Sipariş gelecek: ${o.title}`,
      description: `${order ? `${order}. ` : ""}Teslim alınca uygulamada "Teslim alındı" ile stoğa ekleyin.\n${base}/siparisler`,
      url: `${base}/siparisler`,
      categories: ["Kiler", "Sipariş"],
    });
  }

  // Bebek / çocuk yaş dönümleri
  const until = addMonths(today, MILESTONE_AHEAD_MONTHS);
  for (const p of input.people) {
    if (!p.birthDate || ageInMonths(p.birthDate, today) >= 19 * 12) continue;
    const months = [...new Set<number>([...MONTH_MILESTONES, ...SIZE_CHECK_MONTHS])].filter((n) => n <= SIZE_CHECK_MAX_MONTHS).sort((a, b) => a - b);
    for (const n of months) {
      const date = addMonths(p.birthDate, n);
      if (date < from || date > until) continue;
      const lines: string[] = [];
      if (n === 4) lines.push(MILESTONE_TEXT.complementary_food);
      if (n === 6) lines.push(MILESTONE_TEXT.water_start);
      if (n === 12) lines.push(MILESTONE_TEXT.formula_stage, MILESTONE_TEXT.uht_milk);
      if (n === 24) lines.push(MILESTONE_TEXT.leave_baby_module);
      if ((SIZE_CHECK_MONTHS as readonly number[]).includes(n)) {
        lines.push(p.usesDiapers ? MILESTONE_TEXT.size_check_diapers : MILESTONE_TEXT.size_check_sleepsack);
      }
      events.push({
        uid: uid(`milestone-${p.id}-m${n}`),
        date,
        summary: `${prefix(p.householdId)}${milestoneTitle(p.nickname, "month", n)}`,
        description: `${lines.join("\n")}\n${base}/plan`,
        url: `${base}/plan`,
        categories: ["Kiler", "Yaş dönümü"],
      });
    }
    for (const n of CHILD_YEAR_MILESTONES) {
      const date = addMonths(p.birthDate, n * 12);
      if (date < from || date > until) continue;
      events.push({
        uid: uid(`milestone-${p.id}-y${n}`),
        date,
        summary: `${prefix(p.householdId)}${milestoneTitle(p.nickname, "year", n)}`,
        description: `${MILESTONE_TEXT.kcal_band}\n${base}/plan`,
        url: `${base}/plan`,
        categories: ["Kiler", "Yaş dönümü"],
      });
    }
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.uid.localeCompare(b.uid));
}
