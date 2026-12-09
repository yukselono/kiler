/**
 * Kesinti türüne göre yapılacaklar listesi (saf). Maddeler hanenin özelliklerine göre seçilir (ocak türü,
 * ısıtma, hidrofor) ve aile acil durum kartındaki yerler (vana, sigorta, toplanma alanı) metne eklenir.
 * Madde kimlikleri sabittir: işaretler cihazda (IndexedDB) bu kimliklerle saklanır.
 */
import type { HouseholdInput } from "@/lib/engine/types";
import type { OutageType } from "./types";

export interface ChecklistItem {
  id: string;
  text: string;
  /** Hayati: listede vurgulanır */
  urgent?: boolean;
}

export interface ChecklistSection {
  type: OutageType;
  title: string;
  items: ChecklistItem[];
}

/** Aile kartından listede kullanılan alanlar (hepsi isteğe bağlı) */
export interface ChecklistCard {
  assemblyArea?: string | null;
  meetingPoint?: string | null;
  outOfAreaName?: string | null;
  gasValve?: string | null;
  waterValve?: string | null;
  fuseBox?: string | null;
}

export type ChecklistHousehold = Pick<HouseholdInput, "cooking" | "heating" | "hasBoosterPump">;

const where = (s: string | null | undefined) => (s?.trim() ? ` (${s.trim()})` : "");

const TITLE: Record<OutageType, string> = {
  elektrik: "Elektrik kesintisi",
  su: "Su kesintisi",
  dogalgaz: "Doğalgaz kesintisi",
  iletisim: "İletişim kesintisi",
  deprem: "Deprem / tahliye",
};

function electricity(h: ChecklistHousehold, card: ChecklistCard): ChecklistItem[] {
  const items: ChecklistItem[] = [
    {
      id: "elektrik-buzdolabi",
      text: "Buzdolabı ve dondurucunun kapağını açmayın: kapalı buzdolabı yaklaşık 4 saat, dolu dondurucu 1–2 gün soğuk tutar.",
    },
    { id: "elektrik-fis", text: "Hassas cihazların fişini çekin; elektrik geldiğinde ani yükten korunur." },
    { id: "elektrik-isik", text: "Mum yerine fener ya da kafa lambası kullanın (yangın riski)." },
    { id: "elektrik-telefon", text: "Telefonları güç tasarrufu moduna alın; powerbankı önce telefonlar için kullanın." },
    { id: "elektrik-radyo", text: "Resmi duyuruları pilli radyodan izleyin." },
    { id: "elektrik-asansor", text: "Asansör kullanmayın." },
  ];
  if (h.hasBoosterPump) {
    items.unshift({
      id: "elektrik-hidrofor",
      text: "Hidrofor çalışmaz, su da kesilecek: küveti, kovaları ve bidonları hemen doldurun.",
      urgent: true,
    });
  }
  if (h.heating === "combi" || h.heating === "electric" || h.heating === "central") {
    items.push({
      id: "elektrik-isinma",
      text:
        h.heating === "central"
          ? "Merkezi sistemin pompası durabilir: kat kat giyinin, ailece tek odada toplanın."
          : "Isıtma elektriksiz çalışmaz: kat kat giyinin, ailece tek odada toplanın.",
    });
  }
  if (h.cooking !== "gas") {
    items.push({
      id: "elektrik-ocak",
      text: "Ocak çalışmaz: kamp ocağını yalnızca iyi havalanan yerde, gözetim altında kullanın.",
    });
  }
  if (card.fuseBox?.trim()) {
    items.push({ id: "elektrik-sigorta", text: `Sigorta kutusunu kontrol edin${where(card.fuseBox)}; yalnızca evinizde mi kesik?` });
  }
  items.push({ id: "elektrik-ariza", text: "Kesinti yalnızca sizin binanızdaysa elektrik arıza hattını (186) arayın." });
  return items;
}

function water(card: ChecklistCard): ChecklistItem[] {
  return [
    {
      id: "su-doldur",
      text: "Su hâlâ akıyorsa küveti, kovaları ve bidonları doldurun (temizlik ve sifon için).",
      urgent: true,
    },
    { id: "su-icme", text: "İçmek ve yemek için depolanan suyu kullanın; kişi başı günlük pay aşağıda." },
    { id: "su-hijyen", text: "Elleri az suyla ya da ıslak mendille temizleyin; sifon için kullanılmış suyu kullanın." },
    { id: "su-musluk", text: `Muslukları kapalı tutun${card.waterValve?.trim() ? `; gerekirse ana vanayı kapatın${where(card.waterValve)}` : ""}.` },
    { id: "su-gelince", text: "Su gelince ilk suyu bir süre akıtın; bulanıksa içmeden önce kaynatın ya da arıtın." },
  ];
}

function gas(h: ChecklistHousehold, card: ChecklistCard): ChecklistItem[] {
  const items: ChecklistItem[] = [
    {
      id: "gaz-koku",
      text: "Gaz kokusu varsa: elektrik düğmelerine dokunmayın, pencereleri açın, binadan çıkın ve 187'yi arayın.",
      urgent: true,
    },
    { id: "gaz-vana", text: `Ocak ve kombi vanalarını kapalı tutun${where(card.gasValve)}; gaz gelince kombiyi yeniden başlatın.` },
    {
      id: "gaz-karbonmonoksit",
      text: "Kapalı alanda asla mangal, kömür ya da tüplü ısıtıcı yakmayın (karbonmonoksit zehirlenmesi).",
      urgent: true,
    },
  ];
  if (h.cooking === "gas") {
    items.push({ id: "gaz-ocak", text: "Ocak çalışmaz: kamp ocağını yalnızca iyi havalanan yerde, gözetim altında kullanın." });
  }
  if (h.heating === "combi" || h.heating === "central") {
    items.push({ id: "gaz-isinma", text: "Isıtma yok: kat kat giyinin, ailece tek odada toplanın, sıcak içecek hazırlayın." });
  }
  return items;
}

function comms(card: ChecklistCard): ChecklistItem[] {
  const meet = card.meetingPoint?.trim() || card.assemblyArea?.trim();
  return [
    {
      id: "iletisim-bulusma",
      text: meet ? `Aile buluşma noktası: ${meet}.` : "Aile buluşma noktasını hatırlayın (aile kartına yazın).",
    },
    {
      id: "iletisim-disari",
      text: card.outOfAreaName?.trim()
        ? `Bölge dışındaki kişiye (${card.outOfAreaName.trim()}) kısa mesajla haber verin.`
        : "Bölge dışındaki bir yakına kısa mesajla haber verin.",
    },
    { id: "iletisim-sms", text: "Arama yerine kısa mesaj kullanın; hatlar acil çağrılara açık kalsın." },
    { id: "iletisim-radyo", text: "Resmi duyuruları pilli radyodan izleyin." },
    { id: "iletisim-112", text: "112'yi yalnızca acil durumda arayın; diğer hatlar çökse de çoğu zaman çalışır." },
  ];
}

function quake(card: ChecklistCard): ChecklistItem[] {
  return [
    { id: "deprem-kontrol", text: "Önce kendinizi ve aileyi kontrol edin; yaralı varsa ilk yardım yapın, gerekirse 112'yi arayın.", urgent: true },
    { id: "deprem-gaz", text: `Doğalgaz vanasını kapatın${where(card.gasValve)}.`, urgent: true },
    { id: "deprem-sigorta", text: `Hasar varsa elektriği sigortadan kesin${where(card.fuseBox)}.` },
    { id: "deprem-su", text: `Boru hasarı varsa su vanasını kapatın${where(card.waterValve)}.` },
    { id: "deprem-canta", text: "Acil çantayı, ilaçları ve kimlikleri alın." },
    { id: "deprem-cikis", text: "Hasar varsa binayı merdivenle terk edin; asansör kullanmayın." },
    {
      id: "deprem-toplanma",
      text: card.assemblyArea?.trim()
        ? `Toplanma alanına gidin: ${card.assemblyArea.trim()}.`
        : "Toplanma alanına gidin (e-Devlet / AFAD'dan öğrenip aile kartına yazın).",
    },
    {
      id: "deprem-haber",
      text: card.outOfAreaName?.trim()
        ? `Bölge dışındaki kişiye (${card.outOfAreaName.trim()}) kısa mesajla durumunuzu bildirin.`
        : "Bölge dışındaki bir yakına kısa mesajla durumunuzu bildirin.",
    },
    { id: "deprem-artci", text: "Artçı sarsıntılara karşı hasarlı binaya geri girmeyin." },
  ];
}

/** Seçili kesinti türleri için bölümler (seçim sırasından bağımsız, sabit sırada). */
export function outageChecklist(types: readonly OutageType[], household: ChecklistHousehold, card: ChecklistCard = {}): ChecklistSection[] {
  const order: OutageType[] = ["deprem", "elektrik", "su", "dogalgaz", "iletisim"];
  return order
    .filter((t) => types.includes(t))
    .map((type) => {
      const items =
        type === "elektrik"
          ? electricity(household, card)
          : type === "su"
            ? water(card)
            : type === "dogalgaz"
              ? gas(household, card)
              : type === "iletisim"
                ? comms(card)
                : quake(card);
      return { type, title: TITLE[type], items };
    });
}

/** İşaretli / toplam (yalnızca görünen maddeler sayılır). */
export function checklistProgress(sections: readonly ChecklistSection[], done: readonly string[]): { done: number; total: number } {
  const ids = sections.flatMap((s) => s.items.map((i) => i.id));
  const set = new Set(done);
  return { done: ids.filter((id) => set.has(id)).length, total: ids.length };
}
