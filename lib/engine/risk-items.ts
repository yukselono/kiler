/**
 * Riske özel ihtiyaçlar (SPEC §5.23). Kural tablosu temel hedefin üstüne uygulanır: aynı ürün birden çok riskte ya da
 * temel listede varsa miktarın ve önceliğin büyüğü alınır, toplanmaz. Düşük düzey yalnızca süreyi etkiler, ürün eklemez.
 */
import { atLeast } from "@/lib/risk/plan";
import { type RiskKey, type RiskLevel, riskLevelLabel, RISKS } from "@/lib/risk/risks";
import type { EngineContext } from "./context";
import { fmt } from "./format";
import { MASK_MIN_YEARS } from "./needs";
import { ceilInt, fixFloat } from "./round";
import { step, type TargetDraft } from "./rules/helpers";
import type { CatalogItemInput, Priority } from "./types";

interface Amount {
  quantity: number;
  /** "Kişi başı 5 × 2 kişi" */
  how: string;
}

interface RiskNeed {
  /** Bu düzeyden başlayarak (varsayılan: orta) */
  from?: RiskLevel;
  priority: Priority;
  /** Yüksek düzeyde öncelik (varsayılan: `priority`) */
  high?: Priority;
  why: string;
  /** Yoksa miktar eklenmez, yalnızca var olan hedefin önceliği yükselir */
  amount?: (ctx: EngineContext) => Amount;
  when?: (ctx: EngineContext) => boolean;
}

const one = (): Amount => ({ quantity: 1, how: "" });
const each = (per: number, count: number, who: string): Amount => ({ quantity: ceilInt(per * count), how: `Kişi başı ${fmt(per)} × ${count} ${who}` });
const perPerson = (per: number) => (ctx: EngineContext) => each(per, ctx.persons, "kişi");
/** Bebekte battaniye, maske ve ayakkabı önerilmez */
const perOver2 = (per: number) => (ctx: EngineContext) => each(per, ctx.personsOver2, "kişi (2 yaş ve üstü)");
const perAdult = (per: number) => (ctx: EngineContext) => each(per, ctx.adults, "yetişkin");
const masks = (per: number, daily?: boolean) => (ctx: EngineContext) => {
  const n = ctx.people.filter((p) => p.years >= MASK_MIN_YEARS).length;
  const a = each(daily ? per * ctx.days : per, n, "kişi (2 yaş ve üstü)");
  return daily ? { ...a, how: `Günde ${fmt(per)} × ${n} kişi (2 yaş ve üstü) × ${ctx.days} gün` } : a;
};
const purify = (ctx: EngineContext): Amount => {
  const litres = fixFloat(ctx.water.perDay * ctx.waterDays);
  return { quantity: ceilInt(litres * ctx.params.water.purificationTabletsPerL), how: `${fmt(litres)} L içme suyu` };
};
const hasCar = (ctx: EngineContext) => ctx.household.hasCar;

export const RISK_ITEMS: Readonly<Record<string, Partial<Record<RiskKey, RiskNeed>>>> = {
  // Deprem
  "gorev-esya-sabitleme": { deprem: { priority: "kritik", why: "yaralanmayı önler, stoktan önce gelir", amount: one } },
  duduk: { deprem: { priority: "kritik", why: "enkazda ses duyurmak az enerji harcar", amount: perOver2(1) } },
  "cadir-branda": { deprem: { from: "high", priority: "onemli", why: "barınma gecikebilir", amount: one } },
  "gorev-ev-disi-stok": { deprem: { from: "high", priority: "onemli", why: "binaya girilemezse evdeki stok işe yaramaz", amount: one } },
  "is-eldiveni": {
    deprem: { priority: "onemli", why: "cam ve moloz", amount: perAdult(1) },
    sel: { priority: "onemli", why: "sel sonrası temizlik", amount: perAdult(1) },
  },
  "saglam-ayakkabi": {
    deprem: { priority: "onemli", why: "cam ve moloz", amount: perOver2(1) },
    heyelan: { priority: "onemli", why: "bozuk zemin", amount: perOver2(1) },
    orman_yangini: { priority: "onemli", why: "sıcak zemin", amount: perOver2(1) },
  },
  "battaniye-uyku-tulumu": {
    deprem: { priority: "onemli", high: "kritik", why: "dışarıda gece", amount: perOver2(1) },
    soguk: { priority: "onemli", why: "ısınma kesilirse gece ısısı", amount: perOver2(1) },
  },
  "ffp2-maske": {
    salgin: { priority: "kritik", why: "solunumla bulaşmayı azaltır", amount: masks(1, true) },
    deprem: { priority: "onemli", why: "yıkıntı tozu", amount: masks(5) },
    orman_yangini: { priority: "onemli", high: "kritik", why: "duman", amount: masks(5) },
    nukleer_kimyasal: { priority: "onemli", why: "parçacığı süzer, gazı süzmez", amount: masks(5) },
  },
  "su-aritma-tableti": {
    deprem: { from: "high", priority: "onemli", why: "şebeke suyu uzun süre içilemeyebilir", amount: purify },
    sel: { priority: "onemli", why: "şebeke suyu kirlenebilir", amount: purify },
  },
  // Siber saldırı
  "nakit-para": { siber: { priority: "kritik", why: "kart ve ATM durabilir" } },
  "telefon-listesi": { siber: { priority: "kritik", why: "rehbere erişilemeyebilir" }, savas: { priority: "kritik", why: "telefon çalışmayabilir" } },
  "gorev-cevrimdisi-harita": { siber: { priority: "onemli", why: "internetsiz yön bulma", amount: one } },
  "dijital-yedek": { siber: { priority: "onemli", why: "bulut hesabına girilemeyebilir" } },
  // Salgın
  sabun: {
    salgin: { priority: "kritik", why: "temasla bulaşmayı azaltır", amount: perPerson(1) },
    tedarik: { priority: "onemli", why: "raflar boşalabilir", amount: perPerson(1) },
  },
  "el-dezenfektani": { salgin: { priority: "kritik", why: "temasla bulaşmayı azaltır", amount: perPerson(250) } },
  "ates-olcer": { salgin: { priority: "kritik", why: "hastayı evde izlemek için" } },
  "kagit-mendil": { salgin: { priority: "iyi", why: "hijyen", amount: perPerson(2) } },
  "tuvalet-kagidi": {
    tedarik: {
      priority: "onemli",
      why: "raflar boşalabilir",
      amount: (ctx) => {
        const rate = ctx.params.hygiene.toiletPaperRollsPerPersonDay;
        return { quantity: ceilInt(rate * ctx.persons * 30), how: `30 günlük: ${fmt(rate)} rulo × ${ctx.persons} kişi` };
      },
    },
  },
  // Sel
  "su-gecirmez-poset": { sel: { priority: "kritik", why: "belgeler ve stok ıslanır" } },
  "lastik-cizme": { sel: { priority: "onemli", why: "kirli su", amount: perOver2(1) } },
  "kokusuz-camasir-suyu": { sel: { priority: "onemli", why: "sel sonrası temizlik", amount: () => ({ quantity: 2000, how: "" }) } },
  // Ev yangını, orman yangını
  "duman-dedektoru": { ev_yangini: { priority: "kritik", why: "gece tek erken uyarı", amount: one } },
  "gorev-cikis-yolu": { ev_yangini: { priority: "kritik", why: "dumanda ve karanlıkta yön bulmak için", amount: one } },
  "kacis-merdiveni": { ev_yangini: { priority: "iyi", why: "tek çıkış kapanırsa", amount: one, when: (ctx) => ctx.household.floor === "mid" } },
  "yedek-kiyafet": {
    orman_yangini: { priority: "onemli", why: "sentetik kumaş ısıda erir", amount: perPerson(1) },
    nukleer_kimyasal: { priority: "onemli", why: "kirlenen giysiyi ayırmak için", amount: perPerson(1) },
  },
  "gorev-yarim-depo": {
    orman_yangini: { priority: "onemli", high: "kritik", why: "erken çıkışta yol uzayabilir", amount: one, when: hasCar },
    savas: { priority: "onemli", why: "akaryakıt kuyruğu", amount: one, when: hasCar },
  },
  // Savaş
  "gorev-siginak": { savas: { priority: "kritik", why: "telefon çalışmayabilir", amount: one } },
  "gorev-bulusma-plani": { savas: { priority: "kritik", why: "telefon çalışmayabilir" }, deprem: { priority: "kritik", why: "şebeke çökebilir" } },
  "turnike-bandaj": { savas: { priority: "onemli", why: "ilk yardım eğitimi varsa yararlı", amount: one } },
  "koli-bandi-naylon": {
    nukleer_kimyasal: { priority: "kritik", why: "bir odayı kısa süre kapatmak için", amount: one },
    savas: { priority: "iyi", why: "cam kırığını azaltır, durdurmaz", amount: one },
  },
  // Soğuk
  "termal-iclik": { soguk: { priority: "kritik", why: "ısıtmasız ev", amount: perOver2(1) } },
  "yun-corap-bere": { soguk: { priority: "kritik", why: "ısıtmasız ev", amount: perPerson(1) } },
  termofor: { soguk: { priority: "iyi", why: "elektriksiz ısı", amount: one } },
  "kapi-pencere-bandi": { soguk: { priority: "iyi", why: "ısı kaybını azaltır", amount: one } },
  "arac-kar-seti": { soguk: { priority: "onemli", why: "yolda kalma", amount: one, when: hasCar } },
  "kar-kuregi": { cig: { priority: "onemli", why: "kapı ve baca açma", amount: one } },
  // Sıcak
  "ors-tozu": { sicak: { priority: "onemli", why: "sıvı kaybı", amount: perPerson(2) } },
  "gunes-perdesi": { sicak: { priority: "onemli", why: "ev ısısını düşürür", amount: one } },
  "usb-vantilator": { sicak: { priority: "iyi", why: "elektrik kesilirse", amount: one } },
  // Kesintiler
  "pil-aa": { kesinti: { priority: "kritik", why: "fener ve radyo" } },
  "pil-aaa": { kesinti: { priority: "kritik", why: "fener ve radyo" } },
  "arac-sarj-cihazi": { kesinti: { priority: "onemli", why: "yedek enerji", amount: one, when: hasCar } },
  "guc-istasyonu": { kesinti: { priority: "iyi", why: "telefon, lamba ve modem; ısıtıcı çalıştırmaz", amount: one } },
  "hijyen-suyu": {
    su_kesintisi: {
      priority: "onemli",
      why: "temizlik ve tuvalet için ek su",
      amount: (ctx) => {
        const w = ctx.params.water;
        const per = fixFloat(w.hygieneLPerPersonDay * 2);
        return {
          quantity: ceilInt(per * ctx.persons * ctx.water.storedDays * w.hygieneStoredRatio),
          how: `Günde ${fmt(per)} L × ${ctx.persons} kişi × ${ctx.water.storedDays} gün × ${fmt(w.hygieneStoredRatio)} (depolanan pay)`,
        };
      },
    },
  },
  "damacana-pompasi": { su_kesintisi: { priority: "onemli", why: "elektriksiz kullanım", amount: one } },
  // Kaçış yolları
  "gorev-yamac-rotasi": { heyelan: { priority: "kritik", why: "doğru yön can kurtarır", amount: one } },
  "gorev-yuksege-rota": { tsunami: { priority: "kritik", why: "yürüyerek yükseğe çıkmak için dakikalar var", amount: one } },
};

/** Risk seçilmiş planda yalnızca ilgili risk varsa önerilir; genel (risksiz) planda eskisi gibi kalır. */
const ONLY_WITH_RISK: ReadonlySet<string> = new Set(["duduk", "is-eldiveni", "ffp2-maske"]);

const ORDER: readonly Priority[] = ["iyi", "onemli", "kritik"];
const higher = (a: Priority, b: Priority) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a);

export function withRisks(ctx: EngineContext, item: CatalogItemInput, base: TargetDraft | null): TargetDraft | null {
  if (!ctx.risks) return base;
  const draft = ONLY_WITH_RISK.has(item.slug) ? null : base;
  const needs = Object.entries(RISK_ITEMS[item.slug] ?? {}).flatMap(([k, need]) => {
    const key = k as RiskKey;
    const level = ctx.risks!.get(key);
    if (!level || !atLeast(level, need.from ?? "mid") || (need.when && !need.when(ctx))) return [];
    const amount = need.amount?.(ctx) ?? null;
    if (!draft && !(amount && amount.quantity > 0)) return [];
    return [{ key, level, amount, why: need.why, priority: level === "high" ? (need.high ?? need.priority) : need.priority }];
  });
  if (!needs.length) return draft;

  const unit = draft?.unit ?? item.unit;
  const most = needs.reduce<(typeof needs)[number] | null>((m, n) => ((n.amount?.quantity ?? 0) > (m?.amount?.quantity ?? 0) ? n : m), null);
  const wins = most?.amount && most.amount.quantity > (draft?.quantity ?? 0) ? most.amount : null;
  const quantity = wins ? wins.quantity : draft!.quantity;
  // Katalogdaki öncelik yalnızca temel hedefi olan kalemde geçerli; riske özel kalemin önceliği riskten gelir
  const start = draft ? (draft.priority ?? item.defaultPriority) : needs[0].priority;
  const priority = start === "doktora" ? start : needs.reduce<Priority>((p, n) => higher(p, n.priority), start);
  const why = needs.map((n) => `${RISKS[n.key].label} (${riskLevelLabel[n.level]}): ${n.why}.`).join(" ");
  const how = wins ? (wins.how ? `${wins.how} = ${fmt(quantity)} ${unit}.` : unit === "görev" ? "Bir kez yapılacak hazırlık görevi." : `${fmt(quantity)} ${unit}.`) : draft!.reason;
  return {
    ...draft,
    quantity,
    unit,
    priority,
    reason: `${how} ${why}`,
    trace: wins ? [step(ctx, `Risk: ${needs.map((n) => RISKS[n.key].label).join(", ")}`, quantity, unit)] : draft!.trace,
    // Temel kuralın paketi kendi miktarı içindir; miktar değişince yeniden yuvarlanır
    ...(wins ? { pack: undefined } : {}),
  };
}
