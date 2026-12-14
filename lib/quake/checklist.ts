/**
 * Deprem sonrası kontrol listesi (SPEC §5.18): adımlar hanenin aile kartından (vanalar, sigorta, toplanma alanı,
 * buluşma noktası, bölge dışındaki kişi) ve acil çantanın konumundan doldurulur. Saf: sayfa ve testler kullanır.
 */
import type { FamilyCardData } from "@/lib/family-card/types";

export interface QuakeFact {
  label: string;
  /** Karttaki bilgi; yoksa null */
  value: string | null;
  /** Bilgi yoksa gösterilecek metin */
  missing: string;
  /** Telefon numarası (tel: / sms: bağlantıları için) */
  phone?: string | null;
}

export interface QuakeStep {
  id: "yaralanma" | "gaz" | "su-elektrik" | "bina" | "haber" | "artci" | "kesinti" | "duyuru";
  title: string;
  text: string;
  facts: QuakeFact[];
  link?: { href: string; label: string };
}

export type QuakeCard = Pick<
  FamilyCardData,
  "assemblyArea" | "meetingPoint" | "gasValve" | "waterValve" | "fuseBox" | "outOfAreaName" | "outOfAreaPhone"
>;

const v = (s: string | null | undefined) => s?.trim() || null;

export function quakeSteps(card: QuakeCard, bagLocations: readonly string[]): QuakeStep[] {
  const outName = v(card.outOfAreaName);
  const outPhone = v(card.outOfAreaPhone);
  return [
    {
      id: "yaralanma",
      title: "Kendinizi ve yanınızdakileri kontrol edin",
      text: "Yaralı varsa 112'yi arayın. Sarsıntı yeniden başlarsa çök-kapan-tutun; camlardan ve devrilebilecek eşyalardan uzak durun.",
      facts: [],
    },
    {
      id: "gaz",
      title: "Gaz kokusu var mı?",
      text: "Koku varsa vanayı kapatın; elektrik düğmelerine ve prizlere dokunmayın, ateş yakmayın. Kapı ve pencereleri açıp binadan çıkın, 187'yi dışarıdan arayın.",
      facts: [{ label: "Doğalgaz vanası", value: v(card.gasValve), missing: "Aile kartına yazılmamış" }],
    },
    {
      id: "su-elektrik",
      title: "Su ve elektrik",
      text: "Su kaçağı, kıvılcım ya da yanık kokusu varsa ana su vanasını ve sigortaları kapatın. Hasar giderilmeden yeniden açmayın.",
      facts: [
        { label: "Su vanası", value: v(card.waterValve), missing: "Aile kartına yazılmamış" },
        { label: "Sigorta kutusu", value: v(card.fuseBox), missing: "Aile kartına yazılmamış" },
      ],
    },
    {
      id: "bina",
      title: "Binada hasar var mı?",
      text: "Kolon ya da taşıyıcı duvarda belirgin çatlak, eğilme, sıkışan kapı varsa acil çantayı alıp binadan çıkın. Asansör kullanmayın; hasarlı binaya geri girmeyin.",
      facts: [
        { label: "Acil çanta", value: bagLocations.length ? bagLocations.join(", ") : null, missing: "Çantada ürün yok" },
        { label: "Toplanma alanı", value: v(card.assemblyArea), missing: "Aile kartına yazılmamış" },
      ],
    },
    {
      id: "haber",
      title: "Aileye haber verin",
      text: "Hatlar yoğun olur: arama yerine kısa mesaj gönderin ya da yukarıdan durumunuzu bildirin. Birbirinize ulaşamazsanız buluşma noktasına gidin, bölge dışındaki kişiye haber bırakın.",
      facts: [
        { label: "Buluşma noktası", value: v(card.meetingPoint), missing: "Aile kartına yazılmamış" },
        {
          label: "Bölge dışındaki kişi",
          value: outName || outPhone ? [outName, outPhone].filter(Boolean).join(" · ") : null,
          missing: "Aile kartına yazılmamış",
          phone: outPhone,
        },
      ],
    },
    {
      id: "artci",
      title: "Artçılara hazırlıklı olun",
      text: "Artçılar günlerce sürebilir. Ağır eşyalardan ve camlardan uzak bir yerde kalın; ayakkabı, fener ve telefon yanınızda olsun, telefonu ve powerbank'i şarjda tutun.",
      facts: [],
    },
    {
      id: "kesinti",
      title: "Elektrik ya da su kesildiyse",
      text: "Kesinti modu, önce tüketilecekleri ve stoğun kaç gün yeteceğini gösterir.",
      facts: [],
      link: { href: "/kesinti", label: "Kesinti modunu aç" },
    },
    {
      id: "duyuru",
      title: "Resmî duyuruları izleyin",
      text: "AFAD, valilik ve belediye duyurularını izleyin; doğrulanmamış haberleri paylaşmayın. Elektrik yokken pilli radyo işe yarar.",
      facts: [],
    },
  ];
}

/** Karttaki eksik bilgiler (kontrol listesinin altında "Aile kartını tamamlayın" için). */
export function missingQuakeFacts(steps: readonly QuakeStep[]): string[] {
  return [...new Set(steps.flatMap((s) => s.facts.filter((f) => !f.value && f.missing === "Aile kartına yazılmamış").map((f) => f.label)))];
}
