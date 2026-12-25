/**
 * Plan riskleri: ad, süre, etkilenen hizmetler, kal/çık kararı ve gereksiz ürünler (SPEC §5.23). Yalnızca veri; hesap lib/risk/plan.ts.
 * Günler ve kararlar varsayımdır; taban 3 gün AB'nin 72 saat kılavuzundandır.
 */
import type { Outage } from "@/lib/engine/types";

export const RISK_KEYS = [
  "deprem",
  "sel",
  "heyelan",
  "cig",
  "orman_yangini",
  "soguk",
  "sicak",
  "tsunami",
  "nukleer_kimyasal",
  "siber",
  "salgin",
  "kesinti",
  "su_kesintisi",
  "tedarik",
  "ev_yangini",
  "savas",
] as const;
export type RiskKey = (typeof RISK_KEYS)[number];

export type RiskLevel = "low" | "mid" | "high";
/** Seçilen riskler: "auto" düzeyi konumdan gelir, diğerlerini hane kendisi seçmiştir. */
export type RiskChoice = "auto" | RiskLevel;
export type PlanRisks = Partial<Record<RiskKey, RiskChoice>>;

export const riskLevelLabel: Record<RiskLevel, string> = { low: "düşük", mid: "orta", high: "yüksek" };

export interface RiskMeta {
  label: string;
  /** Cümle içindeki kısa ad */
  short: string;
  /** Düşük, orta, yüksek düzeyde evde kalma süresi (gün) */
  days: readonly [number, number, number];
  /** Orta ve yüksek düzeyde yaygın kesilen hizmetler */
  outages: readonly Outage[];
  /** Düzeyi konuma göre değişmez (Türkiye genelinde aynı sayılır) */
  national?: true;
  /** Evden çıkış bu düzeyden başlayarak beklenir (yoksa evde kalınır) */
  exitFrom?: RiskLevel;
  /** Kal ya da çık kararı, tek cümle */
  action: string;
  warning: string;
  /** Bu risk için almaya değmeyenler */
  skip: string;
}

const ALL: readonly Outage[] = ["power", "water", "gas", "comms"];

export const RISKS: Readonly<Record<RiskKey, RiskMeta>> = {
  deprem: {
    label: "Deprem",
    short: "deprem",
    days: [3, 7, 14],
    outages: ALL,
    exitFrom: "high",
    action: "Bina hasarlıysa ya da durumu bilinmiyorsa çıkın; hasarsızsa kalın.",
    warning: "Yok ya da saniyeler",
    skip: "Asma rafta cam kavanoz, dairede jeneratör",
  },
  sel: {
    label: "Sel ve taşkın",
    short: "sel",
    days: [3, 5, 7],
    outages: ["power", "water", "comms"],
    exitFrom: "mid",
    action: "Zemin ve bodrumdan yukarı çıkın; talimat gelirse evden ayrılın.",
    warning: "Nehir taşkınında saatler ya da günler, ani selde dakikalar",
    skip: "Bodrumda stok, üst katta kum torbası",
  },
  heyelan: {
    label: "Heyelan, kaya düşmesi",
    short: "heyelan",
    days: [3, 3, 5],
    outages: ["power", "water", "comms"],
    exitFrom: "high",
    action: "Çatlak, eğilme ya da gürültü varsa hemen çıkın.",
    warning: "Çoğu kez yok; yağışta saatler",
    skip: "Ev yamaçtaysa uzun süreli ev stoğu",
  },
  cig: {
    label: "Çığ, yol kapanması",
    short: "çığ",
    days: [3, 7, 10],
    outages: ["power", "comms"],
    action: "Kalın; ev çığ yolundaysa çıkın.",
    warning: "Saatler ya da günler",
    skip: "Yerleşimde oturan için çığ alıcı-vericisi",
  },
  orman_yangini: {
    label: "Orman yangını",
    short: "orman yangını",
    days: [3, 3, 3],
    outages: ["power", "comms"],
    exitFrom: "high",
    action: "Talimatı beklemeden erken çıkın.",
    warning: "Dakikalar ya da saatler",
    skip: "14 günlük ev stoğu, evi hortumla savunma ekipmanı",
  },
  soguk: {
    label: "Aşırı soğuk, kar, fırtına",
    short: "aşırı soğuk",
    days: [3, 5, 10],
    outages: ["power", "water", "gas"],
    action: "Kalın, tek odada toplanın.",
    warning: "1–5 gün",
    skip: "Evde mangal ya da jeneratör, güç istasyonuyla ısıtıcı",
  },
  sicak: {
    label: "Aşırı sıcak",
    short: "aşırı sıcak",
    days: [3, 3, 5],
    outages: ["power", "water"],
    action: "Kalın; ev çok ısınırsa serin bir yere gidin.",
    warning: "1–5 gün",
    skip: "Tuz tableti, buzdolabını dolduran bozulabilir gıda",
  },
  tsunami: {
    label: "Tsunami",
    short: "tsunami",
    days: [3, 3, 3],
    outages: ALL,
    exitFrom: "mid",
    action: "Kıyıdan uzaklaşın, yürüyerek yükseğe çıkın.",
    warning: "Dakikalar",
    skip: "Kıyı katında stok, can yeleği",
  },
  nukleer_kimyasal: {
    label: "Nükleer / kimyasal kaza",
    short: "nükleer / kimyasal kaza",
    days: [2, 3, 7],
    outages: ["water"],
    action: "İçeri girin, kapıyı pencereyi kapatın, resmî duyuruyu bekleyin.",
    warning: "Dakikalar ya da saatler",
    skip: "Resmî talimat olmadan iyot, Geiger sayacı",
  },
  siber: {
    label: "Siber saldırı",
    short: "siber saldırı",
    days: [3, 5, 10],
    outages: ["power", "gas", "comms"],
    national: true,
    action: "Evde kalın.",
    warning: "Yok",
    skip: "Faraday çantası, uydu telefonu, fazladan bilgisayar",
  },
  salgin: {
    label: "Salgın",
    short: "salgın",
    days: [7, 14, 28],
    outages: [],
    national: true,
    action: "Evde kalın, teması azaltın.",
    warning: "Haftalar",
    skip: "Yığınla tuvalet kâğıdı, fazladan damacana, reçetesiz antibiyotik",
  },
  kesinti: {
    label: "Uzun elektrik / internet kesintisi",
    short: "uzun elektrik kesintisi",
    days: [3, 7, 14],
    outages: ALL,
    national: true,
    action: "Kalın; su 4 günün altına inerse ya da ev ısıtılamazsa gidin.",
    warning: "Yok; planlıysa günler",
    skip: "Dairede benzinli jeneratör, elektrikli ocak, mum",
  },
  su_kesintisi: {
    label: "Uzun su kesintisi",
    short: "uzun su kesintisi",
    days: [3, 5, 7],
    outages: ["water"],
    national: true,
    action: "Evde kalın.",
    warning: "Planlıysa günler",
    skip: "Kimyasal tuvalet, zemini hesaplanmamış büyük depo",
  },
  tedarik: {
    label: "Boş raflar, tedarik kesintisi",
    short: "tedarik kesintisi",
    days: [7, 10, 14],
    outages: [],
    national: true,
    action: "Evde kalın.",
    warning: "Günler ya da haftalar",
    skip: "Dondurulmuş yemek paketi, panik alımı, alışık olmadığınız gıda",
  },
  ev_yangini: {
    label: "Ev yangını",
    short: "ev yangını",
    days: [3, 3, 3],
    outages: [],
    national: true,
    action: "Hemen çıkın, eşya almayın.",
    warning: "Dedektörle dakikalar",
    skip: "Ek gıda ve su, tek kullanımlık duman maskesi",
  },
  savas: {
    label: "Savaş, silahlı çatışma",
    short: "savaş",
    days: [7, 10, 14],
    outages: ALL,
    exitFrom: "mid",
    action: "Resmî talimata uyun; talimat yoksa sağlam bir iç mekânda kalın.",
    warning: "Dakikalar ile haftalar arası",
    skip: "Silah, gaz maskesi, resmî yönlendirme olmadan iyot",
  },
};
