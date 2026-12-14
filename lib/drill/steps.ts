/**
 * Aile deprem tatbikatı (SPEC §5.14): adım adım, süre tutan bir prova. Adımlar hanenin aile kartından (buluşma
 * noktası, toplanma alanı, vana ve sigorta yerleri, bölge dışındaki kişi) ve acil çantanın konumundan doldurulur;
 * kartta eksik olan bilgi adımda "eksik" olarak görünür ve tatbikat sonunda listelenir.
 *
 * Saf: istemci ve sunucu ortak kullanır (veritabanına bağlı değil).
 */
import type { FamilyCardData, QuakeContext } from "@/lib/family-card/types";

/** Tatbikat yılda iki kez hatırlatılır. */
export const DRILL_INTERVAL_DAYS = 182;
/** Yeni hanede ilk hatırlatma: kuruluştan bir ay sonra. */
export const DRILL_FIRST_REMINDER_DAYS = 30;
/** Tatbikatta sarsıntının süresi (çök-kapan-tutun adımındaki geri sayım). */
export const DRILL_SHAKE_SEC = 30;

export const DRILL_STEP_IDS = ["cok-kapan-tutun", "yoklama", "vanalar", "canta", "cikis", "bulusma", "haber"] as const;
export type DrillStepId = (typeof DRILL_STEP_IDS)[number];

export interface DrillFact {
  label: string;
  /** Karttaki bilgi; yoksa null ve `missing` gösterilir */
  value: string | null;
  missing: string;
}

export interface DrillStep {
  id: DrillStepId;
  title: string;
  text: string;
  facts: DrillFact[];
  /** Adımın geri sayımı (saniye) */
  countdownSec?: number;
}

export type DrillCard = Pick<
  FamilyCardData,
  "meetingPoint" | "assemblyArea" | "gasValve" | "waterValve" | "fuseBox" | "outOfAreaName" | "outOfAreaPhone"
>;

const value = (s: string | null | undefined) => s?.trim() || null;

const FILL_CARD = "Aile kartına yazın.";

export function drillSteps(card: DrillCard, quake: Pick<QuakeContext, "bagLocations" | "hasBag">): DrillStep[] {
  const contact = [value(card.outOfAreaName), value(card.outOfAreaPhone)].filter(Boolean).join(" · ") || null;
  return [
    {
      id: "cok-kapan-tutun",
      title: "Çök, kapan, tutun",
      text:
        "Sarsıntı başladı. Olduğunuz yerde çökün, sağlam bir masanın altına kapanın ya da başınızı ve ensenizi kollarınızla koruyun; " +
        "masanın ayağını tutun. Pencereden ve devrilebilecek dolaplardan uzak durun. Sarsıntı bitene kadar yerinizden kalkmayın.",
      facts: [],
      countdownSec: DRILL_SHAKE_SEC,
    },
    {
      id: "yoklama",
      title: "Herkes iyi mi?",
      text: "Birbirinize seslenin ve herkesi sayın. Yaralı varsa ilk yardım çantasını alın. Evcil hayvanları da unutmayın.",
      facts: [],
    },
    {
      id: "vanalar",
      title: "Gaz, su, elektrik",
      text:
        "Gaz kokusu, yangın ya da hasar varsa doğalgaz vanasını kapatın; su sızıntısı varsa su vanasını; hasarlı kablo ya da kıvılcım varsa " +
        "sigortaları indirin. Tatbikatta vananın yanına gidip elinizi koymanız yeter.",
      facts: [
        { label: "Doğalgaz vanası", value: value(card.gasValve), missing: FILL_CARD },
        { label: "Su vanası", value: value(card.waterValve), missing: FILL_CARD },
        { label: "Sigorta kutusu", value: value(card.fuseBox), missing: FILL_CARD },
      ],
    },
    {
      id: "canta",
      title: "Acil çantayı alın",
      text: "Ayakkabınızı giyin; kimlik, telefon, gözlük ve düzenli kullanılan ilaçlarla birlikte acil çantayı alın.",
      facts: [
        {
          label: "Çanta",
          value: quake.bagLocations.length ? quake.bagLocations.join(", ") : null,
          missing: quake.hasBag ? "Çantadaki ürünlerin konumu girilmemiş." : "Henüz çantada ürün yok: Plan → Acil çanta.",
        },
      ],
    },
    {
      id: "cikis",
      title: "Binadan çıkın",
      text: "Asansörü kullanmayın, merdivenden inin. Kapıyı arkanızdan kapatın. Merdivende ve bina girişinde düşebilecek cam ve sıvaya dikkat edin.",
      facts: [],
    },
    {
      id: "bulusma",
      title: "Buluşma noktasına gidin",
      text:
        "Önce buluşma noktasında toplanın; bölge boşaltılıyorsa toplanma alanına geçin. Tatbikatta kapının önüne kadar yürüyüp " +
        "yolu birlikte konuşmanız da yeter.",
      facts: [
        { label: "Buluşma noktası", value: value(card.meetingPoint), missing: FILL_CARD },
        {
          label: "Toplanma alanı",
          value: value(card.assemblyArea),
          missing: "e-Devlet'te “Acil Toplanma Alanı Sorgulama” ile bulup aile kartına yazın.",
        },
      ],
    },
    {
      id: "haber",
      title: "Haber verin",
      text:
        "Bölge dışındaki kişiye kısa bir mesajla haber verin: “Hepimiz iyiyiz, buluşma noktasındayız.” Hatlar yoğunken kısa mesaj, " +
        "aramadan daha kolay gider.",
      facts: [{ label: "Bölge dışındaki kişi", value: contact, missing: FILL_CARD }],
    },
  ];
}

/** Kartta eksik olan bilgiler (tatbikat sonunda gösterilir). */
export function missingFacts(steps: readonly DrillStep[]): DrillFact[] {
  return steps.flatMap((s) => s.facts.filter((f) => !f.value));
}

/** 75 → "1 dk 15 sn", 40 → "40 sn", 3600 → "60 dk". */
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r} sn`;
  return r ? `${m} dk ${r} sn` : `${m} dk`;
}

/** Saat göstergesi: 75 → "01:15". */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
