/**
 * Saklama riskleri (SPEC §8.2): bir ürünün hassasiyetleri + konumun iklim profili + risk mevsimi → riskler.
 * Saf fonksiyonlar; uyarı kuralları (LOCATION_RISK, SEASON_WINTER / SEASON_SUMMER) bunları kullanır.
 *
 * Mevsimsel riskler (donma, soğuk, sıcak) yalnızca verilen mevsimde üretilir; diğerleri her mevsim geçerlidir.
 * `season` olarak genellikle `riskSeasonAt(today)` verilir (geçiş dönemlerinde null → mevsimsel risk yok).
 */
import type { Season } from "@/lib/engine/types";
import { formatNumber } from "@/lib/i18n/tr";

export type StorageRiskKind =
  /** Konum kışın 0 °C'nin altına iniyor (ölçülmüş) */
  | "freeze_damage"
  /** Isıtılmayan konumun kış sıcaklığı bilinmiyor → donma testi */
  | "freeze_unknown"
  /** Soğukta performansı düşen ürün (gaz kartuşu, çakmak, powerbank) ısıtılmayan konumda */
  | "cold_performance"
  /** Konumun yaz en yüksek sıcaklığı ürünün saklama sınırını aşıyor */
  | "heat_sensitive"
  | "sunlight_sensitive"
  | "odor_absorbing"
  | "humidity_sensitive"
  | "heavy";

export type StorageRiskSeverity = "high" | "medium" | "low";

export interface StorageRisk {
  kind: StorageRiskKind;
  severity: StorageRiskSeverity;
  /** true: yalnızca risk mevsiminde geçerli (donma / soğuk / sıcak) */
  seasonal: boolean;
  /** Mevsimsel riskin mevsimi; mevsimsel değilse null */
  season: Season | null;
  /** Kısa Türkçe açıklama + öneri */
  message: string;
}

export interface StorageItem {
  /** Katalog hassasiyetleri (SPEC §8.2), ör. ["freeze_damage", "heavy"] */
  sensitivities: readonly string[];
  /** heat_sensitive için saklama sınırı (°C) */
  maxStorageC?: number | null;
}

export interface StorageLocation {
  heated: boolean;
  winterMinC: number | null;
  summerMaxC: number | null;
  sunlight: boolean;
  humidity: "normal" | "humid";
  /** Üst dolap / yüksek raf */
  isHigh: boolean;
}

export interface StorageContext {
  /** Aynı konumdaki koku/kimyasal kaynağı (`odor_source`) ürünlerin adları (ürünün kendisi hariç) */
  odorSources?: readonly string[];
}

/** Bu derecenin altında donma riski var sayılır. */
export const FREEZE_BELOW_C = 0;

/** Ölçülmüş kış en düşük sıcaklığı 0 °C'nin altında. */
export function isFreezingLocation(loc: Pick<StorageLocation, "winterMinC">): boolean {
  return loc.winterMinC != null && loc.winterMinC < FREEZE_BELOW_C;
}

/** Isıtılmıyor ve kış sıcaklığı bilinmiyor: donma testi gerekir (SPEC §8.1). */
export function isUnknownColdLocation(loc: Pick<StorageLocation, "winterMinC" | "heated">): boolean {
  return loc.winterMinC == null && !loc.heated;
}

/** Kışın soğuk sayılan konum: ısıtılmıyor ya da ölçülmüş sıcaklık donma altında. */
export function isColdLocation(loc: Pick<StorageLocation, "winterMinC" | "heated">): boolean {
  return !loc.heated || isFreezingLocation(loc);
}

const has = (item: StorageItem, s: string) => item.sensitivities.includes(s);
const deg = (c: number) => `${formatNumber(c)} °C`;

/**
 * Ürün + konum + risk mevsimi → riskler (sabit sırada).
 *
 * - freeze_damage / glass_crack, kış: `winterMinC < 0` → yüksek; sıcaklık bilinmiyor ve ısıtılmıyor →
 *   orta, "donma testi yapın" (`freeze_unknown`). Cam kavanozda "kavanoz çatlayabilir" eklenir.
 * - cold_performance, kış, soğuk konum → orta: "kullanmadan önce içeri alın".
 * - heat_sensitive, yaz, `summerMaxC > maxStorageC` → yüksek.
 * - sunlight_sensitive, güneş alan konum → orta (her mevsim).
 * - odor_absorbing, aynı konumda `odor_source` → orta.
 * - humidity_sensitive, nemli konum → düşük: "hava almayan kap".
 * - heavy, üst dolap → düşük: "depremde düşebilir".
 */
export function storageRisks(
  item: StorageItem,
  location: StorageLocation,
  season: Season | null,
  ctx: StorageContext = {},
): StorageRisk[] {
  const risks: StorageRisk[] = [];
  const glass = has(item, "glass_crack");

  if (season === "winter") {
    if (has(item, "freeze_damage") || glass) {
      if (isFreezingLocation(location)) {
        risks.push({
          kind: "freeze_damage",
          severity: "high",
          seasonal: true,
          season: "winter",
          message:
            `Konumun kış en düşük sıcaklığı ${deg(location.winterMinC as number)}; ürün donabilir.` +
            (glass ? " Kavanoz çatlayabilir." : "") +
            " Isıtılan bir yere taşıyın.",
        });
      } else if (isUnknownColdLocation(location)) {
        risks.push({
          kind: "freeze_unknown",
          severity: "medium",
          seasonal: true,
          season: "winter",
          message:
            "Isıtılmayan konumun kış sıcaklığı bilinmiyor; donma testi yapın." +
            (glass ? " Donarsa kavanoz çatlayabilir." : ""),
        });
      }
    }
    if (has(item, "cold_performance") && isColdLocation(location)) {
      risks.push({
        kind: "cold_performance",
        severity: "medium",
        seasonal: true,
        season: "winter",
        message: "Soğukta performansı düşer; kullanmadan önce içeri alın.",
      });
    }
  }

  if (season === "summer" && has(item, "heat_sensitive")) {
    const max = item.maxStorageC;
    const hot = location.summerMaxC;
    if (max != null && hot != null && hot > max) {
      risks.push({
        kind: "heat_sensitive",
        severity: "high",
        seasonal: true,
        season: "summer",
        message: `Konumun yaz en yüksek sıcaklığı ${deg(hot)}, ürünün saklama sınırı ${deg(max)}. Serin bir yere taşıyın.`,
      });
    }
  }

  if (has(item, "sunlight_sensitive") && location.sunlight) {
    risks.push({
      kind: "sunlight_sensitive",
      severity: "medium",
      seasonal: false,
      season: null,
      message: "Güneş alan konumda; güneş görmeyen bir yere taşıyın.",
    });
  }

  const odorSources = ctx.odorSources ?? [];
  if (has(item, "odor_absorbing") && odorSources.length > 0) {
    risks.push({
      kind: "odor_absorbing",
      severity: "medium",
      seasonal: false,
      season: null,
      message: `Aynı konumda koku yayan ürün var (${odorSources.join(", ")}); koku çekebilir. Ayrı bir yere taşıyın.`,
    });
  }

  if (has(item, "humidity_sensitive") && location.humidity === "humid") {
    risks.push({
      kind: "humidity_sensitive",
      severity: "low",
      seasonal: false,
      season: null,
      message: "Nemli konumda; hava almayan kapta saklayın.",
    });
  }

  if (has(item, "heavy") && location.isHigh) {
    risks.push({
      kind: "heavy",
      severity: "low",
      seasonal: false,
      season: null,
      message: "Üst dolapta; depremde düşebilir. Alt rafa taşıyın.",
    });
  }

  return risks;
}
