/**
 * Katsayı düzenleyicisinin alan tanımları (SPEC §6, §7.1, §18): Türkçe etiketler, birimler, sınırlar.
 * Hem istemci düzenleyicisi hem sunucu işlemi (doğrulama) kullanır; sunucuya özgü bağımlılığı yoktur.
 *
 * Saklama: değerler `Params` birimindedir (oranlar 0–1). Yüzde alanları arayüzde ×100 gösterilir.
 */
import { z } from "zod";
import { DEFAULT_PARAMS, getParam, mergeParams, type Params, type ParamsOverride } from "@/lib/engine/params";

export type ParamKind = "number" | "integer" | "percent" | "enum" | "numberList";

export interface ParamOption {
  value: string;
  label: string;
  description?: string;
}

export interface ParamField {
  path: string;
  label: string;
  /** Birim (yüzde alanlarında gösterilmez, "%" kullanılır) */
  unit?: string;
  hint?: string;
  kind: ParamKind;
  /** Saklanan birimde alt/üst sınır (yüzde: 0–1; liste: her eleman) */
  min?: number;
  max?: number;
  options?: ParamOption[];
}

export interface ParamGroup {
  id: string;
  title?: string;
  description?: string;
  /** Gruptaki yüzdelerin toplamı %100 olmalı (gıda dağılımı) */
  sumTo100?: boolean;
  fields: ParamField[];
}

export interface ComplexParam {
  path: "food.kcalTable" | "hygiene.diaperBands" | "energy.defaultDevices";
  title: string;
  description: string;
}

export interface ParamSection {
  id: string;
  title: string;
  description: string;
  groups: ParamGroup[];
  /** Salt okunur tablolar (elle değiştirilmişse varsayılana döndürülebilir) */
  complex?: ComplexParam[];
}

const n = (path: string, label: string, unit: string, min: number, max: number, hint?: string): ParamField => ({
  path,
  label,
  unit,
  kind: "number",
  min,
  max,
  hint,
});
const int = (path: string, label: string, unit: string, min: number, max: number, hint?: string): ParamField => ({
  path,
  label,
  unit,
  kind: "integer",
  min,
  max,
  hint,
});
const pct = (path: string, label: string, min = 0, max = 1, hint?: string): ParamField => ({
  path,
  label,
  kind: "percent",
  min,
  max,
  hint,
});

const FOOD_SHARE_LABELS: [key: string, label: string][] = [
  ["ready", "Hazır yemek konservesi"],
  ["protein", "Protein konservesi"],
  ["dry", "Pişirme gerektiren kuru gıda"],
  ["legumes", "Kuru baklagil"],
  ["nocookCarbs", "Pişirmesiz karbonhidrat"],
  ["dense", "Enerjisi yoğun"],
  ["breakfast", "Kahvaltılık ve süt"],
  ["driedFruit", "Kuru meyve"],
  ["oil", "Sıvı yağ"],
  ["sugar", "Şeker / bal"],
];

const shareGroup = (key: "shares" | "sharesLong" | "sharesVeryLong", title: string, description: string): ParamGroup => ({
  id: `food.${key}`,
  title,
  description,
  sumTo100: true,
  fields: FOOD_SHARE_LABELS.map(([k, label]) => pct(`food.${key}.${k}`, label)),
});

const SHELF_LIFE_LABELS: [key: string, label: string][] = [
  ["ready", "Hazır yemek konservesi"],
  ["protein", "Protein konservesi"],
  ["cannedLegumes", "Baklagil konservesi"],
  ["dry", "Kuru gıda (tahıl)"],
  ["legumes", "Kuru baklagil"],
  ["nocookCarbs", "Pişirmesiz karbonhidrat"],
  ["dense", "Enerjisi yoğun"],
  ["breakfast", "Kahvaltılık ve süt"],
  ["driedFruit", "Kuru meyve"],
  ["oil", "Sıvı yağ"],
  ["sugar", "Şeker / bal"],
];

export const PARAM_SECTIONS: ParamSection[] = [
  {
    id: "water",
    title: "Su",
    description: "İçme ve hijyen suyu, depolama tavanı ve arıtma.",
    groups: [
      {
        id: "water.drink",
        title: "İçme ve yemek suyu",
        fields: [
          n("water.adultLPerDay", "Yetişkin (13+ yaş)", "L/gün", 0, 20),
          n("water.childLPerDay", "Çocuk (2–12 yaş)", "L/gün", 0, 20),
          n("water.infantLPerDay", "Bebek (6–24 ay)", "L/gün", 0, 5),
          n("water.breastfeedingExtraLPerDay", "Emziren kişi için ek", "L/gün", 0, 5),
          n("water.formulaRinseMultiplier", "Mama suyu çarpanı", "×", 1, 3, "Biberon durulama payı."),
          n("water.heatMultiplier", "Sıcak hava çarpanı", "×", 1, 3, "Yaz döneminde içme suyuna uygulanır."),
        ],
      },
      {
        id: "water.hygiene",
        title: "Hijyen ve depolama",
        fields: [
          n("water.hygieneLPerPersonDay", "Hijyen suyu", "L/kişi/gün", 0, 30),
          pct(
            "water.hygieneStoredRatio",
            "Hijyen suyunun depolanan oranı",
            0,
            1,
            "Kalanı kesinti başında küvet ve kovaları doldurarak karşılanır.",
          ),
          int(
            "water.storedDaysCap",
            "Depolanan su tavanı",
            "gün",
            1,
            365,
            "Daha uzun planlarda kalan günler için arıtma kalemleri önerilir.",
          ),
        ],
      },
      {
        id: "water.purify",
        title: "Arıtma",
        fields: [
          n("water.boilGasGPerL", "Kaynatma için gaz", "g/L", 0, 100),
          n("water.purificationTabletsPerL", "Arıtma tableti", "adet/L", 0, 10),
          n("water.bleachMlPerL", "Kokusuz çamaşır suyu", "ml/L", 0, 5),
          int("water.bagPurificationTablets", "Acil çantada arıtma tableti", "adet", 0, 200),
        ],
      },
    ],
  },
  {
    id: "food",
    title: "Gıda ve kalori",
    description: "Kalori ekleri, döner kiler, bebek beslenmesi ve gıda dağılımı.",
    groups: [
      {
        id: "food.kcal",
        title: "Kalori",
        fields: [
          n("food.stressMultiplier", "Stres / soğuk payı", "×", 1, 2),
          int("food.breastfeeding0to6Kcal", "Emzirme ek kalori (bebek 0–6 ay)", "kcal/gün", 0, 1500),
          int("food.breastfeeding6to12Kcal", "Emzirme ek kalori (bebek 6–12 ay)", "kcal/gün", 0, 1500),
          int("food.pregnancyT2Kcal", "Hamilelik 2. trimester ek kalori", "kcal/gün", 0, 1500),
          int("food.pregnancyT3Kcal", "Hamilelik 3. trimester ek kalori", "kcal/gün", 0, 1500),
        ],
      },
      {
        id: "food.pantry",
        title: "Döner kiler ve uzun planlar",
        fields: [
          int(
            "food.rotatingPantryMinDays",
            "Döner kiler eşiği",
            "gün",
            7,
            365,
            "Bu süre ve üstündeki planlarda gıda ilk giren ilk çıkar mantığıyla tüketilip yenilenir.",
          ),
          int(
            "food.veryLongMinDays",
            "Temel gıdaya ağırlık eşiği",
            "gün",
            14,
            730,
            "Bu süre ve üstünde dağılım pirinç, bulgur, baklagil, yağ gibi temel gıdalara kayar.",
          ),
          n("food.saltGPerPersonDay", "Tuz (döner kilerde)", "g/kişi/gün", 0, 30),
          int("food.kcalPerStorageLitre", "Depolama hacmi tahmini", "kcal/L", 100, 10000, "1 litre raf hacmine düşen kalori."),
        ],
      },
      {
        id: "food.baby",
        title: "Bebek beslenmesi",
        description: "Yalnızca stok miktarı içindir; beslenme kararı ebeveyn ve doktorundur.",
        fields: [
          int("food.formulaDefaultMlPerDay", "Varsayılan günlük mama", "ml/gün", 0, 3000, "Kişide günlük mama girilmediyse."),
          n("food.formulaPowderGPerMl", "Mama tozu", "g/ml", 0.01, 1, "Hazır mamanın mililitresi başına toz."),
          int("food.formulaBoxG", "Varsayılan mama kutusu", "g", 50, 5000),
          int("food.formulaBackupDays", "Anne sütüyle beslenen bebek için yedek mama", "gün", 0, 60),
          int("food.complementaryMealsPerDay", "Ek gıda öğünü (6+ ay, doktor onaylı)", "öğün/gün", 0, 6),
        ],
      },
      shareGroup("shares", "Gıda dağılımı: kısa plan", "Döner kiler eşiğinin altındaki planlar. Toplam %100 olmalı."),
      shareGroup("sharesLong", "Gıda dağılımı: döner kiler", "Döner kiler eşiğinden çok uzun plan eşiğine kadar. Toplam %100 olmalı."),
      shareGroup("sharesVeryLong", "Gıda dağılımı: çok uzun plan", "Temel gıdaya ağırlık eşiği ve üstü. Toplam %100 olmalı."),
      {
        id: "food.shelfLife",
        title: "Döner kiler: raf ömrü",
        description: "Aylık tüket-yenile miktarı = hedef ÷ raf ömrü. 0: döngüye girmez.",
        fields: SHELF_LIFE_LABELS.map(([k, label]) => int(`food.shelfLifeMonths.${k}`, label, "ay", 0, 120)),
      },
    ],
    complex: [
      {
        path: "food.kcalTable",
        title: "Günlük kalori tablosu (hareketsiz)",
        description: "Yaşa ve cinsiyete göre; belirtilmezse iki değerin ortalaması alınır.",
      },
    ],
  },
  {
    id: "hygiene",
    title: "Hijyen ve bebek bakımı",
    description: "Mendil, tuvalet kâğıdı, acil tuvalet ve ped.",
    groups: [
      {
        id: "hygiene.main",
        fields: [
          n("hygiene.babyWipesPerDay", "Bebek ıslak mendili", "adet/gün", 0, 100, "Bez kullanan çocuk başına."),
          n("hygiene.wetWipesPerPersonDay", "Islak mendil", "adet/kişi/gün", 0, 50, "Su kesintisinde."),
          n("hygiene.toiletPaperRollsPerPersonDay", "Tuvalet kâğıdı", "rulo/kişi/gün", 0, 5),
          n("hygiene.catLitterKgPerPersonDay", "Acil tuvalet: topaklaşan kedi kumu", "kg/kişi/gün", 0, 5, "Yalnızca su kesintisinde."),
          n("hygiene.garbageBagsPerPersonDay", "Acil tuvalet: kalın çöp poşeti", "adet/kişi/gün", 0, 10, "Yalnızca su kesintisinde."),
          n("hygiene.sanitizerMlPerPersonPer14Days", "El dezenfektanı / kolonya", "ml/kişi/14 gün", 0, 2000),
          n("hygiene.masksPerPersonDay", "FFP2 maske", "adet/kişi/gün", 0, 10),
        ],
      },
      {
        id: "hygiene.period",
        title: "Hijyenik ped",
        fields: [
          int("hygiene.padsPerCycle", "Ped", "adet/dönem", 0, 100),
          int("hygiene.cycleDays", "Adet döngüsü", "gün", 14, 60),
          int("hygiene.menstruationMinAge", "Yaş aralığı: alt sınır", "yaş", 8, 20),
          int("hygiene.menstruationMaxAge", "Yaş aralığı: üst sınır", "yaş", 30, 70),
        ],
      },
    ],
    complex: [
      {
        path: "hygiene.diaperBands",
        title: "Bebek bezi (günlük)",
        description: "Bez kullanan çocuğun yaşına göre günlük bez sayısı.",
      },
    ],
  },
  {
    id: "cooking",
    title: "Pişirme",
    description: "Kamp ocağı gazı ve yardımcı malzemeler.",
    groups: [
      {
        id: "cooking.gas",
        title: "Gaz",
        description: "Günlük gaz = sabit + kişi başı × kişi sayısı (yaklaşık 1 saat ocak/gün).",
        fields: [
          n("cooking.gasBaseGPerDay", "Günlük gaz: sabit", "g/gün", 0, 2000),
          n("cooking.gasPerPersonGPerDay", "Günlük gaz: kişi başı", "g/kişi/gün", 0, 500),
          int("cooking.defaultCartridgeG", "Varsayılan kartuş", "g", 50, 2000, "Tercih edilen ürün seçilmemişse."),
        ],
      },
      {
        id: "cooking.items",
        title: "Malzemeler",
        fields: [
          int("cooking.stoves", "Kamp ocağı", "adet", 0, 20),
          int("cooking.lighters", "Çakmak", "adet", 0, 20),
          int("cooking.matchBoxes", "Kibrit", "kutu", 0, 20),
          int("cooking.canOpeners", "Manuel konserve açacağı", "adet", 0, 20),
          int("cooking.bagLighters", "Acil çantada çakmak", "adet", 0, 20),
          int("cooking.bagCanOpeners", "Acil çantada konserve açacağı", "adet", 0, 20),
        ],
      },
    ],
  },
  {
    id: "energy",
    title: "Enerji, aydınlatma, iletişim",
    description: "Telefon şarjı, powerbank, lambalar ve radyo.",
    groups: [
      {
        id: "energy.power",
        title: "Şarj ve powerbank",
        fields: [
          n("energy.phoneWhPerDay", "Telefon şarjı", "Wh/telefon/gün", 0, 200, "Telefon sayısı = yetişkin sayısı."),
          pct("energy.powerbankEfficiency", "Powerbank verimi", 0.1, 1, "Etiket kapasitesinin kullanılabilen oranı."),
          int("energy.powerbankDaysCap", "Powerbank hedefinde en fazla", "gün", 1, 60),
          n("energy.nominalVoltage", "Powerbank nominal gerilimi", "V", 1, 24, "mAh → Wh dönüşümü için."),
          int(
            "energy.rechargeSourceMinDays",
            "Yeniden şarj kaynağı önerisi",
            "gün ve üstü",
            1,
            365,
            "Araç şarj cihazı, güneş paneli ya da güç istasyonu önerilir.",
          ),
        ],
      },
      {
        id: "energy.light",
        title: "Aydınlatma ve iletişim",
        fields: [
          int("energy.headlampsPerAdult", "Kafa lambası", "adet/yetişkin", 0, 5),
          int("energy.areaLamps", "Alan lambası", "adet", 0, 20),
          int("energy.radios", "Pilli / dinamolu radyo", "adet", 0, 5),
        ],
      },
    ],
    complex: [
      {
        path: "energy.defaultDevices",
        title: "Varsayılan pilli cihazlar",
        description: "Hanede cihaz tanımlı değilse pil hedefi bu cihazlarla hesaplanır (Ayarlar → Pilli cihazlar).",
      },
    ],
  },
  {
    id: "safety",
    title: "Güvenlik ve ısınma",
    description: "CO dedektörü, yangın güvenliği ve battaniye.",
    groups: [
      {
        id: "safety.main",
        fields: [
          int(
            "safety.coSleepingZones",
            "CO dedektörü: yatak bölgesi sayısı",
            "bölge",
            0,
            10,
            "Pişirme alanı için ayrıca bir dedektör eklenir.",
          ),
          int("safety.fireExtinguishers", "2 kg ABC yangın söndürücü", "adet", 0, 10),
          int("safety.fireBlankets", "Yangın battaniyesi", "adet", 0, 10),
          int("heating.blanketsPerPerson", "Kalın battaniye / uyku tulumu", "adet/kişi", 0, 5, "Isınma elektriğe bağlıysa ve kışsa."),
        ],
      },
    ],
  },
  {
    id: "stock",
    title: "Stok sayımı",
    description: "Hedefle karşılaştırırken hangi lotların sayılacağı.",
    groups: [
      {
        id: "stock.main",
        fields: [
          {
            path: "stock.expiringBeforePlanEnd",
            label: "Plan bitmeden tarihi dolacak lotlar",
            kind: "enum",
            options: [
              { value: "none", label: "Sayılmaz", description: "“Yakında dolacak” diye ayrı gösterilir." },
              { value: "partial", label: "Kısmen sayılır", description: "Tarihine kalan gün oranında." },
              { value: "full", label: "Tam sayılır" },
            ],
          },
          {
            path: "stock.expiredTett",
            label: "TETT'i geçmiş gıda",
            kind: "enum",
            options: [
              { value: "missing", label: "Eksik sayılır", description: "“Kontrol edip tüket” uyarısıyla." },
              { value: "count", label: "Stokta sayılır", description: "Uyarı yine gösterilir." },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "score",
    title: "Hazırlık skoru",
    description: "Skor = Σ(ağırlık × karşılanma) ÷ Σ ağırlık.",
    groups: [
      {
        id: "score.weights",
        fields: [
          n("score.weights.kritik", "Ağırlık: Kritik", "×", 0, 10),
          n("score.weights.onemli", "Ağırlık: Önemli", "×", 0, 10),
          n("score.weights.iyi", "Ağırlık: İyi olur", "×", 0, 10),
          n("score.weights.doktora", "Ağırlık: Doktora sor", "×", 0, 10),
        ],
      },
    ],
  },
  {
    id: "alerts",
    title: "Uyarı eşikleri",
    description: "Tarih, eksik, bakım ve çocuk güvenliği uyarıları.",
    groups: [
      {
        id: "alerts.expiry",
        title: "Tarih ve eksik",
        fields: [
          {
            path: "alerts.expiryThresholds",
            label: "Tarihi yaklaşıyor eşikleri",
            unit: "gün",
            kind: "numberList",
            min: 1,
            max: 730,
            hint: "Virgülle ayırın. Her eşikte bir kez uyarılır.",
          },
          {
            path: "alerts.instantExpiryThresholds",
            label: "Anlık e-posta eşikleri",
            unit: "gün",
            kind: "numberList",
            min: 1,
            max: 730,
            hint: "Yukarıdaki eşiklerden hangilerinde anlık e-posta gider. Boş: yalnızca haftalık özet.",
          },
          n("alerts.usePacksPerMonth", "Tüketim hızı (orta hızdaki üründen ayda)", "paket", 0.5, 60, "İki yetişkinlik evde, nohut gibi bir ürün için. Diğer ürünler ve evinizdeki kişiler (yaşlarına göre) buna oranlanır. “Başlayın” uyarıları genel olarak erken geliyorsa artırın. Tek bir ürünün hızını o ürünün sayfasından değiştirebilirsiniz."),
          int("alerts.useMarginDays", "Tarihten önce bitirme payı", "gün", 0, 365, "Ürün, son tarihinden bu kadar gün önce bitecek şekilde planlanır."),
          pct("alerts.belowTargetRatio", "Hedefin altında uyarısı", 0, 1, "Kritik olmayan kalemler bu oranın altına inince özete eklenir."),
          int("alerts.noDateGraceDays", "Tarih girilmemiş lot için bekleme", "gün", 0, 365),
        ],
      },
      {
        id: "alerts.checks",
        title: "Bakım aralıkları",
        fields: [
          int("alerts.checkIntervals.recharge", "Powerbank şarjı", "gün", 1, 3650),
          int("alerts.checkIntervals.battery_test", "Pil testi", "gün", 1, 3650),
          int("alerts.checkIntervals.pressure", "Yangın tüpü basıncı", "gün", 1, 3650),
          int("alerts.checkIntervals.sensor_test", "CO dedektörü testi", "gün", 1, 3650),
          int("alerts.checkIntervals.sensor_battery", "CO dedektörü pili", "gün", 1, 3650),
          int("alerts.checkIntervals.kit_review", "Gözden geçirme (ilk yardım çantası vb.)", "gün", 1, 3650),
          int("alerts.checkIntervals.freeze_test", "Donma testi", "gün", 1, 3650),
        ],
      },
      {
        id: "alerts.other",
        title: "Diğer",
        fields: [
          int("alerts.childReachMinMonths", "Çocuk erişimi uyarısı: en küçük yaş", "ay", 0, 240),
          int("alerts.childReachMaxMonths", "Çocuk erişimi uyarısı: en büyük yaş", "ay", 0, 240),
          int("alerts.milestoneWindowDays", "Yaş eşiği uyarı penceresi", "gün", 1, 365),
          int("alerts.seasonWindowDays", "Mevsim hazırlığı uyarısının açık kaldığı süre", "gün", 1, 180),
          int("alerts.orderDueHour", "Sipariş teslim günü hatırlatma saati", "saat", 0, 23),
        ],
      },
    ],
  },
];

export const PARAM_FIELDS: ParamField[] = PARAM_SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.fields));
export const PARAM_FIELD_BY_PATH: ReadonlyMap<string, ParamField> = new Map(PARAM_FIELDS.map((f) => [f.path, f]));
export const COMPLEX_PARAM_PATHS = PARAM_SECTIONS.flatMap((s) => (s.complex ?? []).map((c) => c.path));
export const SHARE_GROUPS = PARAM_SECTIONS.flatMap((s) => s.groups.filter((g) => g.sumTo100));

/* ------------------------------------------------------------------ */
/* Biçimlendirme (Türkçe ondalık virgül)                               */
/* ------------------------------------------------------------------ */

/** Kayan nokta artıklarını temizler: 0.07 × 100 = 7.000000000000001 → 7 */
export function cleanFloat(v: number): number {
  return Number.parseFloat(v.toFixed(6));
}

function trNumber(v: number): string {
  return String(cleanFloat(v)).replace(".", ",");
}

/** Saklanan değer → giriş kutusundaki metin. */
export function formatParamInput(field: ParamField, value: unknown): string {
  switch (field.kind) {
    case "enum":
      return String(value ?? "");
    case "numberList":
      return Array.isArray(value) ? value.join(", ") : "";
    case "percent":
      return typeof value === "number" ? trNumber(value * 100) : "";
    default:
      return typeof value === "number" ? trNumber(value) : "";
  }
}

/** Değeri birimiyle gösterir: "3 L/gün", "%50", "60, 30, 14, 7 gün". */
export function formatParamValue(field: ParamField, value: unknown): string {
  switch (field.kind) {
    case "enum":
      return field.options?.find((o) => o.value === value)?.label ?? String(value);
    case "numberList":
      return Array.isArray(value) && value.length ? `${value.join(", ")} ${field.unit ?? ""}`.trim() : "yok";
    case "percent":
      return typeof value === "number" ? `%${trNumber(value * 100)}` : "—";
    default:
      return typeof value === "number" ? `${trNumber(value)}${field.unit ? ` ${field.unit}` : ""}` : "—";
  }
}

function parseNumber(raw: string): number | null {
  const t = raw.replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t) && !/^-?\.\d+$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

function rangeText(field: ParamField): string {
  const fmt = (v: number) => (field.kind === "percent" ? `%${trNumber(v * 100)}` : trNumber(v));
  return `${fmt(field.min ?? 0)} ile ${fmt(field.max ?? Number.MAX_SAFE_INTEGER)} arasında olmalı`;
}

export type ParseResult = { ok: true; value: number | string | number[] } | { ok: false; error: string };

/** Giriş kutusu metni → saklanacak değer (doğrulamayla). */
export function parseParamInput(field: ParamField, raw: string): ParseResult {
  const min = field.min ?? Number.NEGATIVE_INFINITY;
  const max = field.max ?? Number.POSITIVE_INFINITY;
  switch (field.kind) {
    case "enum": {
      const ok = field.options?.some((o) => o.value === raw);
      return ok ? { ok: true, value: raw } : { ok: false, error: "Bir seçenek seçin." };
    }
    case "numberList": {
      const parts = raw
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const values: number[] = [];
      for (const p of parts) {
        const v = parseNumber(p);
        if (v === null || !Number.isInteger(v)) return { ok: false, error: "Yalnızca tam sayılar girin (ör. 60, 30, 14, 7)." };
        if (v < min || v > max) return { ok: false, error: `Her değer ${rangeText(field)}.` };
        values.push(v);
      }
      return { ok: true, value: normalizeNumberList(values) };
    }
    default: {
      const v = parseNumber(raw);
      if (v === null) return { ok: false, error: "Bir sayı girin." };
      const stored = field.kind === "percent" ? cleanFloat(v / 100) : v;
      if (field.kind === "integer" && !Number.isInteger(stored)) return { ok: false, error: "Tam sayı girin." };
      if (stored < min || stored > max) return { ok: false, error: `Değer ${rangeText(field)}.` };
      return { ok: true, value: stored };
    }
  }
}

/** Eşik listeleri büyükten küçüğe, tekrarsız saklanır (varsayılanla aynı düzen). */
export function normalizeNumberList(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => b - a);
}

/* ------------------------------------------------------------------ */
/* Sunucu doğrulaması                                                  */
/* ------------------------------------------------------------------ */

function valueSchemaFor(field: ParamField): z.ZodType<number | string | number[]> {
  const min = field.min ?? Number.NEGATIVE_INFINITY;
  const max = field.max ?? Number.POSITIVE_INFINITY;
  const msg = `${field.label}: ${rangeText(field)}.`;
  switch (field.kind) {
    case "enum":
      return z.enum((field.options ?? []).map((o) => o.value) as [string, ...string[]], {
        error: `${field.label}: geçersiz seçenek.`,
      });
    case "numberList":
      return z
        .array(z.number().int(`${field.label}: tam sayı olmalı.`).min(min, msg).max(max, msg))
        .max(12, `${field.label}: en fazla 12 eşik.`)
        .transform(normalizeNumberList);
    case "integer":
      return z.number({ error: `${field.label}: sayı girin.` }).int(`${field.label}: tam sayı olmalı.`).min(min, msg).max(max, msg);
    default:
      return z.number({ error: `${field.label}: sayı girin.` }).finite().min(min, msg).max(max, msg);
  }
}

const editableValueSchema = z.record(z.string(), z.unknown()).superRefine((values, ctx) => {
  for (const [path, value] of Object.entries(values)) {
    const field = PARAM_FIELD_BY_PATH.get(path);
    if (!field) {
      ctx.addIssue({ code: "custom", message: `Bilinmeyen katsayı: ${path}` });
      continue;
    }
    const r = valueSchemaFor(field).safeParse(value);
    if (!r.success) ctx.addIssue({ code: "custom", message: r.error.issues[0]?.message ?? `${field.label}: geçersiz değer.` });
  }
});

export const paramEditsSchema = z
  .object({
    values: editableValueSchema,
    reset: z
      .array(z.string())
      .max(PARAM_FIELDS.length + COMPLEX_PARAM_PATHS.length)
      .refine(
        (paths) => paths.every((p) => PARAM_FIELD_BY_PATH.has(p) || (COMPLEX_PARAM_PATHS as string[]).includes(p)),
        "Bilinmeyen katsayı.",
      ),
  })
  .transform(({ values, reset }) => ({
    // superRefine doğruladı; dönüşümleri (liste sıralama) uygula
    values: Object.fromEntries(
      Object.entries(values).map(([path, value]) => [path, valueSchemaFor(PARAM_FIELD_BY_PATH.get(path)!).parse(value)]),
    ) as Record<string, number | string | number[]>,
    reset,
  }));

/** Alanlar arası tutarlılık (birleştirilmiş katsayılar üzerinde). Hata yoksa null. */
export function validateParamsConsistency(p: Params): string | null {
  for (const group of SHARE_GROUPS) {
    const sum = group.fields.reduce((s, f) => s + Number(getParam(p, f.path) ?? 0), 0);
    if (Math.abs(sum - 1) > 0.001) {
      return `${group.title}: payların toplamı %100 olmalı (şu an %${trNumber(sum * 100)}).`;
    }
  }
  if (p.food.rotatingPantryMinDays >= p.food.veryLongMinDays) {
    return "Döner kiler eşiği, temel gıdaya ağırlık eşiğinden küçük olmalı.";
  }
  if (p.hygiene.menstruationMinAge > p.hygiene.menstruationMaxAge) {
    return "Hijyenik ped yaş aralığında alt sınır üst sınırdan büyük olamaz.";
  }
  if (p.alerts.childReachMinMonths > p.alerts.childReachMaxMonths) {
    return "Çocuk erişimi uyarısında en küçük yaş en büyük yaştan büyük olamaz.";
  }
  if (p.alerts.expiryThresholds.length === 0) {
    return "En az bir “tarihi yaklaşıyor” eşiği girin.";
  }
  const missing = p.alerts.instantExpiryThresholds.filter((t) => !p.alerts.expiryThresholds.includes(t));
  if (missing.length > 0) {
    return `Anlık e-posta eşikleri (${missing.join(", ")}) “tarihi yaklaşıyor” eşiklerinin içinde olmalı.`;
  }
  return null;
}

/** Varsayılan değer (gösterim için). */
export function defaultParamValue(path: string): unknown {
  return getParam(DEFAULT_PARAMS, path);
}

/* ------------------------------------------------------------------ */
/* Üstüne yazım farkı (saf; hem istemci önizlemesi hem sunucu kaydı)   */
/* ------------------------------------------------------------------ */

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Etkin katsayıların varsayılandan farkı: yalnızca değişen yapraklar (diziler bütün olarak karşılaştırılır).
 * `household.params` buna eşitlenir; varsayılana dönen değer kayıttan düşer.
 */
export function diffParams(value: Params, base: Params = DEFAULT_PARAMS): ParamsOverride {
  const walk = (a: unknown, b: unknown): unknown => {
    if (isPlainObject(a) && isPlainObject(b)) {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(b)) {
        if (!Object.hasOwn(a, key)) continue;
        const d = walk(a[key], b[key]);
        if (d !== undefined) out[key] = d;
      }
      return Object.keys(out).length > 0 ? out : undefined;
    }
    return JSON.stringify(a) === JSON.stringify(b) ? undefined : structuredClone(a);
  };
  return (walk(value, base) as ParamsOverride | undefined) ?? {};
}

export type ParamValue = number | string | number[];

/** "water.adultLPerDay" yolundaki yaprağı değiştirir. Yalnızca var olan yapraklar ve aynı türde değer kabul edilir. */
export function setParamAtPath(params: Params, path: string, value: unknown): void {
  const keys = path.split(".");
  let node: unknown = params;
  for (const key of keys.slice(0, -1)) {
    if (!isPlainObject(node) || !Object.hasOwn(node, key)) throw new Error(`Bilinmeyen katsayı: ${path}`);
    node = node[key];
  }
  const last = keys[keys.length - 1];
  if (!isPlainObject(node) || !Object.hasOwn(node, last)) throw new Error(`Bilinmeyen katsayı: ${path}`);
  const current = node[last];
  const sameType =
    (typeof current === "number" && typeof value === "number" && Number.isFinite(value)) ||
    (typeof current === "string" && typeof value === "string") ||
    (Array.isArray(current) && Array.isArray(value));
  if (!sameType || isPlainObject(current)) throw new Error(`Geçersiz katsayı değeri: ${path}`);
  node[last] = structuredClone(value);
}

export interface ParamEdits {
  /** Yeni değerler (yol → değer) */
  values: Record<string, ParamValue>;
  /** Varsayılana dönecek yollar */
  reset: string[];
}

/**
 * Mevcut üstüne yazımlara düzenlemeleri uygular ve saklanacak yeni farkı döndürür.
 * Düzenlenmeyen yollar olduğu gibi kalır; varsayılana eşit olan değerler farktan düşer.
 */
export function buildParamsOverride(
  current: ParamsOverride | null | undefined,
  edits: ParamEdits,
  base: Params = DEFAULT_PARAMS,
): ParamsOverride {
  const next = mergeParams(current, base);
  for (const [path, value] of Object.entries(edits.values)) setParamAtPath(next, path, value);
  for (const path of edits.reset) setParamAtPath(next, path, getParam(base, path));
  return diffParams(next, base);
}
