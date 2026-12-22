/**
 * Kesinti türüne göre yapılacaklar listesi (saf). Maddeler hanenin özelliklerine göre seçilir (ocak türü,
 * ısıtma, hidrofor) ve aile acil durum kartındaki yerler (vana, sigorta, toplanma alanı) metne eklenir.
 * Madde kimlikleri sabittir: işaretler cihazda (IndexedDB) bu kimliklerle saklanır.
 */
import type { HouseholdInput } from "@/lib/engine/types";
import { OUTAGE_TYPE_LABEL, OUTAGE_TYPES, type OutageType } from "./types";

export interface ChecklistItem {
  id: string;
  /** Kısa başlık: panik anında bir bakışta okunur */
  text: string;
  /** Gerekçe, yer, ayrıntı */
  detail?: string;
  /** Hayati: "Hemen yapın" kartında durur */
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

/** Aile kartındaki yer, ayrıntı cümlesi olarak: "Mutfak, ocağın arkası." (yazılmamışsa boş) */
const where = (s: string | null | undefined) => {
  const t = s?.trim();
  return t ? (/[.!?]$/.test(t) ? t : `${t}.`) : "";
};
const join = (...parts: string[]) => parts.filter(Boolean).join(" ") || undefined;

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
      text: "Buzdolabını ve dondurucuyu açmayın",
      detail: "Kapalı buzdolabı yaklaşık 4 saat, dolu dondurucu 1–2 gün soğuk tutar.",
      urgent: true,
    },
    { id: "elektrik-fis", text: "Hassas cihazların fişini çekin", detail: "Elektrik geldiğinde ani yükten korunurlar." },
    { id: "elektrik-isik", text: "Mum yerine fener ya da kafa lambası kullanın", detail: "Mum yangın çıkarabilir." },
    { id: "elektrik-telefon", text: "Telefonları güç tasarrufuna alın", detail: "Powerbankı önce telefonlar için kullanın." },
    { id: "elektrik-radyo", text: "Resmi duyuruları pilli radyodan izleyin" },
    { id: "elektrik-asansor", text: "Asansör kullanmayın" },
  ];
  if (h.hasBoosterPump) {
    items.unshift({
      id: "elektrik-hidrofor",
      text: "Küveti, kovaları ve bidonları doldurun",
      detail: "Hidrofor çalışmaz, su da kesilecek.",
      urgent: true,
    });
  }
  if (h.heating === "combi" || h.heating === "electric" || h.heating === "central") {
    items.push({
      id: "elektrik-isinma",
      text: "Kat kat giyinin, ailece tek odada toplanın",
      detail: h.heating === "central" ? "Merkezi sistemin pompası durabilir." : "Isıtma elektriksiz çalışmaz.",
    });
  }
  if (h.cooking !== "gas") {
    items.push({
      id: "elektrik-ocak",
      text: "Kamp ocağını yalnızca iyi havalanan yerde kullanın",
      detail: "Evin ocağı çalışmaz. Kamp ocağının başından ayrılmayın.",
    });
  }
  if (card.fuseBox?.trim()) {
    items.push({ id: "elektrik-sigorta", text: "Sigorta kutusunu kontrol edin", detail: join(where(card.fuseBox), "Yalnızca evinizde mi kesik?") });
  }
  items.push({ id: "elektrik-ariza", text: "Yalnızca sizin binanız kesikse 186’yı arayın", detail: "Elektrik arıza hattı." });
  return items;
}

function water(card: ChecklistCard): ChecklistItem[] {
  return [
    {
      id: "su-doldur",
      text: "Su hâlâ akıyorsa küveti doldurun",
      detail: "Kovaları ve bidonları da: temizlik ve sifon için.",
      urgent: true,
    },
    { id: "su-icme", text: "İçmek ve yemek için depodaki suyu kullanın", detail: "Kişi başı günlük pay “Su, yemek” bölümünde." },
    { id: "su-hijyen", text: "Elleri az suyla ya da ıslak mendille temizleyin", detail: "Sifon için kullanılmış suyu dökün." },
    {
      id: "su-musluk",
      text: "Muslukları kapalı tutun",
      detail: card.waterValve?.trim() ? `Gerekirse ana vanayı kapatın: ${where(card.waterValve)}` : undefined,
    },
    { id: "su-gelince", text: "Su gelince ilk suyu bir süre akıtın", detail: "Bulanıksa içmeden önce kaynatın ya da arıtın." },
  ];
}

function gas(h: ChecklistHousehold, card: ChecklistCard): ChecklistItem[] {
  const items: ChecklistItem[] = [
    {
      id: "gaz-koku",
      text: "Gaz kokusu varsa binadan çıkın, 187’yi arayın",
      detail: "Elektrik düğmelerine dokunmayın; çıkarken pencereleri açın.",
      urgent: true,
    },
    { id: "gaz-vana", text: "Ocak ve kombi vanalarını kapalı tutun", detail: join(where(card.gasValve), "Gaz gelince kombiyi yeniden başlatın.") },
    {
      id: "gaz-karbonmonoksit",
      text: "Kapalı alanda mangal, kömür ya da tüplü ısıtıcı yakmayın",
      detail: "Karbonmonoksit zehirler.",
      urgent: true,
    },
  ];
  if (h.cooking === "gas") {
    items.push({
      id: "gaz-ocak",
      text: "Kamp ocağını yalnızca iyi havalanan yerde kullanın",
      detail: "Evin ocağı çalışmaz. Kamp ocağının başından ayrılmayın.",
    });
  }
  if (h.heating === "combi" || h.heating === "central") {
    items.push({ id: "gaz-isinma", text: "Kat kat giyinin, ailece tek odada toplanın", detail: "Isıtma yok. Sıcak içecek hazırlayın." });
  }
  return items;
}

function comms(card: ChecklistCard): ChecklistItem[] {
  const meet = card.meetingPoint?.trim() || card.assemblyArea?.trim();
  return [
    meet
      ? { id: "iletisim-bulusma", text: "Aile buluşma noktası", detail: where(meet) }
      : { id: "iletisim-bulusma", text: "Aile buluşma noktasını hatırlayın", detail: "Aile kartına yazın." },
    outside("iletisim-disari", card),
    { id: "iletisim-sms", text: "Arama yerine kısa mesaj kullanın", detail: "Hatlar acil çağrılara açık kalsın." },
    { id: "iletisim-radyo", text: "Resmi duyuruları pilli radyodan izleyin" },
    { id: "iletisim-112", text: "112’yi yalnızca acil durumda arayın", detail: "Diğer hatlar çökse de çoğu zaman çalışır." },
  ];
}

function outside(id: string, card: ChecklistCard): ChecklistItem {
  const name = card.outOfAreaName?.trim();
  return { id, text: "Bölge dışındaki yakınınıza kısa mesajla durumunuzu bildirin", detail: name ? where(name) : undefined };
}

function quake(card: ChecklistCard): ChecklistItem[] {
  return [
    {
      id: "deprem-kontrol",
      text: "Önce kendinizi ve ailenizi kontrol edin",
      detail: "Yaralı varsa ilk yardım yapın, gerekirse 112’yi arayın.",
      urgent: true,
    },
    { id: "deprem-gaz", text: "Doğalgaz vanasını kapatın", detail: join(where(card.gasValve)), urgent: true },
    { id: "deprem-sigorta", text: "Hasar varsa elektriği sigortadan kesin", detail: join(where(card.fuseBox)) },
    { id: "deprem-su", text: "Boru hasarı varsa su vanasını kapatın", detail: join(where(card.waterValve)) },
    { id: "deprem-canta", text: "Acil çantayı, ilaçları ve kimlikleri alın" },
    { id: "deprem-cikis", text: "Hasar varsa binadan merdivenle çıkın", detail: "Asansör kullanmayın." },
    {
      id: "deprem-toplanma",
      text: "Toplanma alanına gidin",
      detail: where(card.assemblyArea) || "Yerini e-Devlet / AFAD’dan öğrenip aile kartına yazın.",
    },
    outside("deprem-haber", card),
    { id: "deprem-artci", text: "Hasarlı binaya geri girmeyin", detail: "Artçı sarsıntılar sürebilir." },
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

/**
 * Birden çok kesinti türünde aynı işi söyleyen maddeler: ekranda tek adım olur. Soldaki kazanır (metni gösterilir).
 */
const SAME_JOB: readonly (readonly string[])[] = [
  ["su-doldur", "elektrik-hidrofor"],
  ["elektrik-radyo", "iletisim-radyo"],
  ["elektrik-ocak", "gaz-ocak"],
  ["gaz-isinma", "elektrik-isinma"],
  ["deprem-haber", "iletisim-disari"],
  ["deprem-gaz", "gaz-vana"],
];

export interface OutageStep extends ChecklistItem {
  /** Bu adımın kapsadığı bütün madde kimlikleri; işaret hepsine yazılır */
  ids: string[];
  done: boolean;
}

/** Bölümleri iki listeye çevirir: hemen yapılacaklar ve sonrakiler. Tekrar eden maddeler birleşir. */
export function outageSteps(sections: readonly ChecklistSection[], done: readonly string[]): { now: OutageStep[]; later: OutageStep[] } {
  const items = sections.flatMap((s) => s.items);
  const byId = new Map(items.map((i) => [i.id, i]));
  const marked = new Set(done);
  const seen = new Set<string>();
  const steps: OutageStep[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    const ids = (SAME_JOB.find((g) => g.includes(item.id)) ?? [item.id]).filter((id) => byId.has(id));
    for (const id of ids) seen.add(id);
    const lead = byId.get(ids[0]) ?? item;
    steps.push({ ...lead, urgent: ids.some((id) => byId.get(id)?.urgent), ids, done: ids.some((id) => marked.has(id)) });
  }
  return { now: steps.filter((s) => s.urgent), later: steps.filter((s) => !s.urgent) };
}

/** "Elektrik ve su kesik", "Deprem / tahliye", "Deprem / tahliye, su kesik" */
export function outageTitle(types: readonly OutageType[]): string {
  const cut = OUTAGE_TYPES.filter((t) => t !== "deprem" && types.includes(t)).map((t) => OUTAGE_TYPE_LABEL[t]);
  const quakeOn = types.includes("deprem");
  if (cut.length === 0) return OUTAGE_TYPE_LABEL.deprem;
  const names = cut.map((c, i) => (i || quakeOn ? c.toLocaleLowerCase("tr-TR") : c));
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} ve ${names.at(-1)}` : names[0];
  return `${quakeOn ? `${OUTAGE_TYPE_LABEL.deprem}, ` : ""}${list} kesik`;
}
