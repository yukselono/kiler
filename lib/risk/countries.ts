/** Ülke seçimi: ulusal hazırlık süresi önerisi (gün). Türkiye dışında konuma göre risk verisi yok. */
export interface CountryInfo {
  code: string;
  name: string;
  /** Resmî öneri; aralık verilmişse üst sınır. Yoksa 72 saat (3 gün) tabanı. */
  days?: number;
}

/** AB'nin listede ayrıca olmayan ülkeleri ve diğerleri ISO kodu almaz. */
export const COUNTRIES: readonly CountryInfo[] = [
  { code: "TR", name: "Türkiye" },
  { code: "DE", name: "Almanya", days: 10 },
  { code: "AT", name: "Avusturya", days: 14 },
  { code: "DK", name: "Danimarka", days: 3 },
  { code: "FR", name: "Fransa", days: 3 },
  { code: "NL", name: "Hollanda", days: 3 },
  { code: "GB", name: "İngiltere", days: 3 },
  { code: "IE", name: "İrlanda", days: 3 },
  { code: "SE", name: "İsveç", days: 7 },
  { code: "JP", name: "Japonya", days: 7 },
  { code: "NO", name: "Norveç", days: 7 },
  { code: "TW", name: "Tayvan", days: 7 },
  { code: "EU", name: "Başka bir AB ülkesi", days: 3 },
  { code: "XX", name: "Diğer" },
];

export const COUNTRY_CODES = COUNTRIES.map((c) => c.code) as [string, ...string[]];

export function countryOf(code: string | null | undefined): CountryInfo {
  return COUNTRIES.find((c) => c.code === code) ?? COUNTRIES[0];
}
