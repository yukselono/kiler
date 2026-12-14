/**
 * Kişi alanlarının ortak sabitleri ve yardımcıları (istemci ve sunucu birlikte kullanır).
 *
 * Sağlık bilgisi sayılan alanlar (KVKK md. 6, özel nitelikli kişisel veri): hamilelik, emzirme, düzenli ilaç
 * ve alerji/beslenme notu. Bu alanlar hanenin açık rızası olmadan kaydedilmez (lib/services/consent.ts) ve
 * rıza yokken öneri motoruna boş gider (lib/services/model.ts). Alanlar boşken motor normal çalışır.
 */

/* ------------------------------------------------------------------ */
/* Bez bedeni (SPEC §5.1, §5.10: her 3 ayda bir beden kontrolü)        */
/* ------------------------------------------------------------------ */

export const DIAPER_SIZES = ["0", "1", "2", "3", "4", "4+", "5", "6", "7"] as const;
export type DiaperSize = (typeof DIAPER_SIZES)[number];

/** Türkiye'deki yaygın beden numaraları; kilo aralıkları markaya göre değiştiği için yazılmaz. */
export const diaperSizeLabel: Record<DiaperSize, string> = {
  "0": "0 · Prematüre",
  "1": "1 · Yenidoğan",
  "2": "2 · Mini",
  "3": "3 · Midi",
  "4": "4 · Maxi",
  "4+": "4+ · Maxi Plus",
  "5": "5 · Junior",
  "6": "6 · Extra Large",
  "7": "7 · XXL",
};

export function isDiaperSize(v: unknown): v is DiaperSize {
  return typeof v === "string" && (DIAPER_SIZES as readonly string[]).includes(v);
}

/** Kayıtlı bedenin okunur hâli (listede yoksa olduğu gibi). */
export function formatDiaperSize(size: string | null | undefined): string | null {
  if (!size) return null;
  return isDiaperSize(size) ? diaperSizeLabel[size] : size;
}

/* ------------------------------------------------------------------ */
/* Sağlık bilgileri ve açık rıza                                       */
/* ------------------------------------------------------------------ */

export const DIET_NOTE_MAX = 120;

/** Rıza metninde ve ekranda sayılan alanlar */
export const HEALTH_FIELD_NAMES = ["hamilelik", "emzirme", "düzenli ilaç kullanımı", "alerji / beslenme notu"] as const;

export const HEALTH_CONSENT_PURPOSE =
  "Bu bilgiler yalnızca stok önerisini hesaplamak için kullanılır (ör. hamilelik ve emzirmede ek kalori ve su, düzenli ilaçta yedek planı hatırlatması); yalnızca hanenizin üyeleri görür, kimseyle paylaşılmaz ve reklam ya da profil çıkarma için kullanılmaz.";

export const HEALTH_CONSENT_LABEL =
  "Hanedeki kişilerin hamilelik, emzirme, düzenli ilaç ve alerji/beslenme bilgilerinin bu amaçla işlenmesine açık rıza veriyorum.";

export const HEALTH_CONSENT_NOTE =
  "Başka bir yetişkinin bilgisini girecekseniz onun da onayını alın. Rızanızı istediğiniz zaman geri alabilirsiniz; geri alındığında bu alanlar hanedeki tüm kişilerden silinir.";

/** Formdaki (PersonForm) sağlık alanlarının boş hâli */
export const EMPTY_HEALTH_FORM = {
  pregnancyDue: null,
  breastfeedingForKey: null,
  hasRegularMeds: false,
  medsPlanDiscussed: false,
  dietNote: null,
} as const;

/** Veritabanı satırındaki (person) sağlık alanlarının boş hâli */
export const EMPTY_HEALTH_ROW = {
  pregnancyDue: null,
  breastfeedingForPersonId: null,
  hasRegularMeds: false,
  medsPlanDiscussed: false,
  dietNote: null,
} as const;

interface HealthFormLike {
  pregnancyDue?: string | null;
  breastfeedingForKey?: string | null;
  hasRegularMeds?: boolean;
  medsPlanDiscussed?: boolean;
  dietNote?: string | null;
}

interface HealthRowLike {
  pregnancyDue?: string | null;
  breastfeedingForPersonId?: string | null;
  hasRegularMeds?: boolean;
  medsPlanDiscussed?: boolean;
  dietNote?: string | null;
}

/** Karşılamada otomatik verilen takma ad: "Yetişkin B", "Çocuk C", "Bebek D". */
const AUTO_NICKNAME = /^(Yetişkin|Çocuk|Bebek) ([A-Z])$/;

/**
 * Otomatik takma ad yaşa uymuyorsa düzeltir (doğum yılı değişince "Yetişkin C" → "Çocuk C"). Kullanıcının yazdığı
 * ad ve yaşı bilinmeyen kişi olduğu gibi kalır. `months`: ay olarak yaş (bilinmiyorsa negatif).
 */
export function autoNickname(nickname: string, months: number): string {
  const m = AUTO_NICKNAME.exec(nickname);
  if (!m || months < 0) return nickname;
  const label = months < 36 ? "Bebek" : months < 18 * 12 ? "Çocuk" : "Yetişkin";
  return `${label} ${m[2]}`;
}

export function formHasHealthData(p: HealthFormLike): boolean {
  return !!(p.pregnancyDue || p.breastfeedingForKey || p.hasRegularMeds || p.medsPlanDiscussed || p.dietNote?.trim());
}

export function rowHasHealthData(p: HealthRowLike): boolean {
  return !!(p.pregnancyDue || p.breastfeedingForPersonId || p.hasRegularMeds || p.medsPlanDiscussed || p.dietNote?.trim());
}

/** Satırın sağlık alanları boşaltılmış kopyası (rıza yokken öneri motoruna ve kayda giden hâl). */
export function withoutHealthData<T extends HealthRowLike>(row: T): T {
  return { ...row, ...EMPTY_HEALTH_ROW };
}

/** Formun sağlık alanları boşaltılmış kopyası. */
export function withoutHealthForm<T extends HealthFormLike>(form: T): T {
  return { ...form, ...EMPTY_HEALTH_FORM };
}
