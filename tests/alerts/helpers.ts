/** Uyarı testleri için fikstürler ve bellek içi uyarı deposu (DB yerine). */
import { reconcile, type ExistingAlert, type ReconcileResult } from "@/lib/alerts/dedupe";
import { evaluate } from "@/lib/alerts/evaluate";
import type {
  AlertCandidate,
  AlertLocation,
  AlertLot,
  AlertPerson,
  AlertState,
} from "@/lib/alerts/types";
import { mergeParams } from "@/lib/engine/params";

export const TZ = "Europe/Istanbul";

export function makeState(over: Partial<AlertState> = {}): AlertState {
  return {
    household: { seasonWinterStart: "10-15", seasonSummerStart: "05-15", timezone: TZ },
    people: [],
    locations: Object.values(LOC),
    lots: [],
    stockLines: [],
    checks: [],
    orderLines: [],
    params: mergeParams(),
    ...over,
  };
}

export function makeLot(id: string, over: Partial<AlertLot> = {}): AlertLot {
  return {
    id,
    slug: "protein-konservesi",
    name: "Ton balığı",
    category: "Gıda",
    quantity: 4,
    unit: "adet",
    status: "active",
    dateType: "TETT",
    expiresOn: null,
    datePrecision: "day",
    openedOn: null,
    useWithinDaysAfterOpen: null,
    createdOn: "2026-01-01",
    locationId: null,
    locationName: null,
    sensitivities: [],
    maxStorageC: null,
    needsDate: true,
    ...over,
  };
}

const baseLoc: Omit<AlertLocation, "id" | "name"> = {
  heated: true,
  winterMinC: 16,
  summerMaxC: 28,
  sunlight: false,
  humidity: "normal",
  floorLevelOpen: false,
  childLock: false,
  isHigh: false,
};

/** Konum şablonları (data/seed/locations.tr.yaml'a benzer) */
export const LOC = {
  kitchen: { ...baseLoc, id: "loc-kitchen", name: "Mutfak dolabı" },
  kitchenHigh: { ...baseLoc, id: "loc-kitchen-high", name: "Mutfak üst dolap", summerMaxC: 30, isHigh: true },
  stairs: { ...baseLoc, id: "loc-stairs", name: "Merdiven altı", winterMinC: 14, summerMaxC: 26, floorLevelOpen: true },
  study: { ...baseLoc, id: "loc-study", name: "Çalışma odası", winterMinC: null, summerMaxC: 29 },
  balcony: {
    ...baseLoc,
    id: "loc-balcony",
    name: "Kapalı balkon dolabı",
    heated: false,
    winterMinC: -4,
    summerMaxC: 40,
    sunlight: true,
  },
  terrace: {
    ...baseLoc,
    id: "loc-terrace",
    name: "Açık balkon",
    heated: false,
    winterMinC: null,
    summerMaxC: 38,
    sunlight: true,
  },
  cellar: { ...baseLoc, id: "loc-cellar", name: "Kiler", humidity: "humid" as const, winterMinC: 8, summerMaxC: 22 },
} satisfies Record<string, AlertLocation>;

export function makePerson(id: string, birthDate: string, over: Partial<AlertPerson> = {}): AlertPerson {
  return { id, nickname: id === "baby" ? "Bebek" : id, birthDate, usesDiapers: false, infantFeeding: null, ...over };
}

export function only<R extends AlertCandidate["rule"]>(cs: AlertCandidate[], rule: R) {
  return cs.filter((c): c is Extract<AlertCandidate, { rule: R }> => c.rule === rule);
}

/* ------------------------------------------------------------------ */
/* Bellek içi uyarı deposu: reconcile sonuçlarını DB çalıştırıcısı gibi uygular */
/* ------------------------------------------------------------------ */

export interface StoredAlert extends ExistingAlert {
  candidate: AlertCandidate;
  /** Kaç kez gönderildi (anlık ya da özet farketmez; dispatch sayar) */
  sends: number;
}

export class AlertStore {
  alerts: StoredAlert[] = [];
  private seq = 0;

  apply(result: ReconcileResult<StoredAlert>): void {
    for (const c of result.create) {
      this.alerts.push({
        id: `a${++this.seq}`,
        rule: c.rule,
        subjectType: c.subjectType,
        subjectId: c.subjectId,
        threshold: c.threshold,
        state: "open",
        snoozeUntil: null,
        candidate: c,
        sends: 0,
      });
    }
    for (const { alert, candidate } of result.reopen) Object.assign(alert, { state: "open", candidate });
    for (const { alert, candidate } of result.unsnooze) Object.assign(alert, { state: "open", snoozeUntil: null, candidate });
    for (const { alert, candidate } of result.touch) alert.candidate = candidate;
    for (const alert of result.resolve) alert.state = "resolved";
  }

  /** evaluate + reconcile + apply; sonucu döner. */
  run(state: AlertState, today: string, now: Date): ReconcileResult<StoredAlert> {
    const result = reconcile(this.alerts, evaluate(state, today), now);
    this.apply(result);
    return result;
  }

  /** Açık kayıtları "gönderir" (durum → notified) ve gönderilenleri döner. */
  dispatch(): StoredAlert[] {
    const sent = this.alerts.filter((a) => a.state === "open");
    for (const a of sent) {
      a.state = "notified";
      a.sends += 1;
    }
    return sent;
  }

  find(rule: string, subjectId: string, threshold: string): StoredAlert | undefined {
    return this.alerts.find((a) => a.rule === rule && a.subjectId === subjectId && a.threshold === threshold);
  }
}

/** Basit deterministik karıştırma (Fisher–Yates, sabit tohum). */
export function shuffled<T>(items: readonly T[], seed = 7): T[] {
  const out = [...items];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
