/**
 * Aile acil durum kartı: istemci ve sunucu ortak tipleri ve saf yardımcılar (veritabanına bağlı değil).
 */
import type { FamilyCardChecks, FamilyContact, ImportantNumber } from "@/lib/db/schema";

export type { FamilyCardChecks, FamilyContact, ImportantNumber };

export interface FamilyCardData {
  assemblyArea: string | null;
  meetingPoint: string | null;
  outOfAreaName: string | null;
  outOfAreaPhone: string | null;
  contacts: FamilyContact[];
  gasValve: string | null;
  waterValve: string | null;
  fuseBox: string | null;
  /** Boşsa varsayılan numaralar gösterilir (bkz. `displayNumbers`) */
  importantNumbers: ImportantNumber[];
  notes: string | null;
  checks: FamilyCardChecks;
  /** Son güncelleme (ISO); hiç kaydedilmediyse null */
  updatedAt: string | null;
}

/** Türkiye acil numaraları: 112 tüm acil durumlar (ambulans, itfaiye, polis, AFAD) için tek numaradır. */
export const DEFAULT_IMPORTANT_NUMBERS: readonly ImportantNumber[] = [
  { label: "Acil çağrı (ambulans, itfaiye, polis, jandarma, AFAD)", number: "112" },
  { label: "Doğalgaz acil", number: "187" },
  { label: "Elektrik arıza", number: "186" },
  { label: "Su arıza", number: "185" },
];

export const CONTACTS_MAX = 10;
export const NUMBERS_MAX = 12;

export function emptyFamilyCard(): FamilyCardData {
  return {
    assemblyArea: null,
    meetingPoint: null,
    outOfAreaName: null,
    outOfAreaPhone: null,
    contacts: [],
    gasValve: null,
    waterValve: null,
    fuseBox: null,
    importantNumbers: [],
    notes: null,
    checks: {},
    updatedAt: null,
  };
}

/** Gösterilecek numaralar: hane kendi listesini girmediyse varsayılanlar. */
export function displayNumbers(card: Pick<FamilyCardData, "importantNumbers">): readonly ImportantNumber[] {
  return card.importantNumbers.length ? card.importantNumbers : DEFAULT_IMPORTANT_NUMBERS;
}

/** Kartta hiç bilgi yok mu (ilk açılışta düzenleme çağrısı için). */
export function isFamilyCardEmpty(card: FamilyCardData): boolean {
  return (
    !card.assemblyArea &&
    !card.meetingPoint &&
    !card.outOfAreaName &&
    !card.outOfAreaPhone &&
    card.contacts.length === 0 &&
    !card.gasValve &&
    !card.waterValve &&
    !card.fuseBox &&
    card.importantNumbers.length === 0 &&
    !card.notes
  );
}

/** `tel:` bağlantısı için: rakam ve baştaki + dışındakiler atılır. */
export function telHref(phone: string): string | null {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return digits.replace(/\D/g, "").length >= 3 ? `tel:${digits}` : null;
}

/* ------------------------------------------------------------------ */
/* Deprem hazırlığı                                                    */
/* ------------------------------------------------------------------ */

export type QuakeCheckId = keyof Required<FamilyCardChecks>;

export interface QuakeHeavyItem {
  /** Lot başlığı (ürün ya da kalem adı) */
  title: string;
  location: string;
}

export interface QuakeContext {
  /** Üst dolap / yüksek raftaki ağır ürünler (`heavy` hassasiyeti + `isHigh` konum) */
  heavyHigh: QuakeHeavyItem[];
  /** "Yüksek" işaretli konum adları */
  highLocations: string[];
  /** Acil çantadaki (in_bag) lotların bulunduğu konumlar */
  bagLocations: string[];
  /** Çantada lot var mı */
  hasBag: boolean;
}

export interface QuakeCheck {
  id: QuakeCheckId;
  title: string;
  detail: string;
  done: boolean;
  /** Elle işaretlenen değil, veriden çıkarılan durum */
  auto: boolean;
  /** Yapılacak somut işler (ör. alt rafa taşınacak ürünler) */
  todo: string[];
}

/**
 * Deprem hazırlığı: uzun mobilyaları sabitleme (üst raftaki ağır ürünler dahil), gaz vanasının yerini bilme,
 * çantayı çıkışa yakın tutma. Elle işaretler `checks` alanındadır; gaz vanası karta yazılmışsa kendiliğinden tamam.
 */
export function quakeChecklist(card: Pick<FamilyCardData, "checks" | "gasValve">, ctx: QuakeContext): QuakeCheck[] {
  const heavyTodo = ctx.heavyHigh.slice(0, 8).map((h) => `${h.title} — ${h.location}: alt rafa taşıyın.`);
  if (ctx.heavyHigh.length > 8) heavyTodo.push(`ve ${ctx.heavyHigh.length - 8} ürün daha.`);
  const anchorManual = !!card.checks.anchorFurniture;
  const gasKnown = !!card.gasValve?.trim();
  const bagManual = !!card.checks.bagNearExit;
  return [
    {
      id: "anchorFurniture",
      title: "Uzun ve ağır mobilyaları duvara sabitleyin",
      detail:
        "Dolap, kitaplık ve buzdolabını L demir ya da kayışla duvara sabitleyin; ağır eşyaları alt raflara koyun." +
        (ctx.highLocations.length ? ` Üst raf olarak işaretli konumlar: ${ctx.highLocations.join(", ")}.` : ""),
      done: anchorManual && ctx.heavyHigh.length === 0,
      auto: false,
      todo: heavyTodo,
    },
    {
      id: "knowGasValve",
      title: "Doğalgaz vanasının yerini bilin",
      detail: gasKnown
        ? `Vana: ${card.gasValve!.trim()}. Ailedeki herkes yerini ve nasıl kapatılacağını bilsin.`
        : "Vananın yerini aile kartına yazın; ailedeki herkes yerini ve nasıl kapatılacağını bilsin.",
      done: gasKnown || !!card.checks.knowGasValve,
      auto: gasKnown,
      todo: [],
    },
    {
      id: "bagNearExit",
      title: "Acil çantayı çıkışa yakın tutun",
      detail: ctx.hasBag
        ? `Çantadaki ürünler şurada: ${ctx.bagLocations.length ? ctx.bagLocations.join(", ") : "konumu belirtilmemiş"}. Çanta kapıya yakın, kolay alınır yerde olsun.`
        : "Henüz çantada ürün yok. Acil çanta planını hazırlayıp çantayı kapıya yakın bir yere koyun.",
      done: bagManual,
      auto: false,
      todo: [],
    },
  ];
}
