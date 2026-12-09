/**
 * "Bu hafta ne pişirsek?": kiler stoğuyla yapılabilen basit tarifler (statik). Malzemeler katalog kalemlerine
 * (data/seed/catalog.tr.yaml slug'ları) ve gerekirse ürün adındaki anahtar sözcüklere eşlenir; eşleştirme ve
 * sıralama lib/recipes/rank.ts'te.
 *
 * - `slugs`: malzemenin bulunabileceği katalog kalemleri. Katalog kalemleri kaba olduğu için (ör. "kuru-baklagil"
 *   = mercimek, nohut, fasulye) `keywords` verilirse ürün adı/notu bunlardan birini içermelidir; ürün adı
 *   girilmemiş (genel) lot yine eşleşir.
 * - `categories` + `keywords`: katalogda ayrı kalemi olmayan malzemeler (ör. domates konservesi) yalnızca ürün
 *   adından eşleşir.
 * - `optional`: eksikse tarif yine yapılır (eksik listesinde gösterilmez).
 * - `staple`: temel malzeme (yağ, tuz): eksikse sayılır ama tek başına tarif önermez.
 * - Anahtar sözcükler sadeleştirilmiş yazılır (küçük harf, Türkçe karaktersiz: "pirinc", "salca").
 * - `extras`: stokta tutulmayan taze malzeme ya da baharat (bilgi amaçlı, sıralamaya girmez).
 * - `cooking`: "none" pişirmesiz, "fuel" ocak / kamp ocağı gerekir. `water`: hazırlama suyu (içme suyundan).
 */
export type RecipeCooking = "none" | "fuel";
export type RecipeWater = "none" | "low" | "normal";

export interface RecipeIngredient {
  key: string;
  label: string;
  /** "1 su bardağı" */
  amount: string;
  slugs?: readonly string[];
  categories?: readonly string[];
  keywords?: readonly string[];
  optional?: boolean;
  staple?: boolean;
}

export interface Recipe {
  id: string;
  name: string;
  /** Kaç kişilik */
  servings: number;
  /** Yaklaşık hazırlık + pişirme (dk) */
  minutes: number;
  cooking: RecipeCooking;
  water: RecipeWater;
  ingredients: readonly RecipeIngredient[];
  extras: readonly string[];
  steps: readonly string[];
}

/* Sık kullanılan malzemeler */
const yag = (amount = "2 yemek kaşığı"): RecipeIngredient => ({ key: "yag", label: "Sıvı yağ", amount, slugs: ["sivi-yag"], staple: true });
const tuz = (): RecipeIngredient => ({ key: "tuz", label: "Tuz", amount: "1 çay kaşığı", slugs: ["tuz"], staple: true });
const salca = (): RecipeIngredient => ({
  key: "salca",
  label: "Salça",
  amount: "1 yemek kaşığı",
  categories: ["Gıda"],
  keywords: ["salca"],
  optional: true,
});
const galeta = (amount = "1 paket"): RecipeIngredient => ({
  key: "galeta",
  label: "Galeta / kraker",
  amount,
  slugs: ["pismesiz-karbonhidrat"],
});
const BAKLAGIL = ["baklagil-konservesi", "kuru-baklagil"] as const;

export const RECIPES: readonly Recipe[] = [
  {
    id: "mercimek-corbasi",
    name: "Mercimek çorbası",
    servings: 4,
    minutes: 35,
    cooking: "fuel",
    water: "normal",
    ingredients: [
      { key: "mercimek", label: "Kırmızı mercimek", amount: "1 su bardağı", slugs: ["kuru-baklagil"], keywords: ["mercimek"] },
      yag(),
      salca(),
      tuz(),
    ],
    extras: ["Soğan, havuç (varsa)", "Pul biber, kimyon"],
    steps: [
      "Mercimeği yıkayın; yağda (varsa soğanla) salçayı kavurun.",
      "Mercimeği ve 6 su bardağı suyu ekleyip mercimek dağılana kadar 25 dakika pişirin.",
      "Tuzlayın, ezin ya da çırpın; isterseniz pul biberli yağ gezdirin.",
    ],
  },
  {
    id: "ezogelin",
    name: "Ezogelin çorbası",
    servings: 4,
    minutes: 40,
    cooking: "fuel",
    water: "normal",
    ingredients: [
      { key: "mercimek", label: "Kırmızı mercimek", amount: "1 su bardağı", slugs: ["kuru-baklagil"], keywords: ["mercimek"] },
      { key: "bulgur", label: "Bulgur ya da pirinç", amount: "2 yemek kaşığı", slugs: ["kuru-gida"], keywords: ["bulgur", "pirinc"] },
      salca(),
      yag(),
      tuz(),
    ],
    extras: ["Kuru nane, pul biber"],
    steps: [
      "Salçayı yağda kavurun, yıkanmış mercimek ve bulguru ekleyin.",
      "6 su bardağı suyla 30 dakika pişirin.",
      "Tuz, nane ve pul biberle tatlandırın.",
    ],
  },
  {
    id: "tarhana-corbasi",
    name: "Tarhana çorbası",
    servings: 4,
    minutes: 20,
    cooking: "fuel",
    water: "normal",
    ingredients: [
      { key: "tarhana", label: "Tarhana", amount: "4 yemek kaşığı", slugs: ["kuru-gida"], keywords: ["tarhana"] },
      yag("1 yemek kaşığı"),
      salca(),
      tuz(),
    ],
    extras: ["Kuru nane"],
    steps: [
      "Tarhanayı 1 su bardağı soğuk suda ezerek açın.",
      "Salçayı yağda kavurun, 4 su bardağı su ve tarhanayı ekleyin.",
      "Karıştırarak 10 dakika kaynatın, tuzunu ayarlayın.",
    ],
  },
  {
    id: "bulgur-pilavi",
    name: "Bulgur pilavı",
    servings: 4,
    minutes: 25,
    cooking: "fuel",
    water: "low",
    ingredients: [
      { key: "bulgur", label: "Pilavlık bulgur", amount: "1 su bardağı", slugs: ["kuru-gida"], keywords: ["bulgur"] },
      yag(),
      salca(),
      tuz(),
    ],
    extras: ["Soğan, biber (varsa)"],
    steps: [
      "Salçayı yağda kavurun, bulguru ekleyip 1–2 dakika çevirin.",
      "2 su bardağı sıcak su ve tuzu ekleyin; kapağı kapalı, kısık ateşte suyunu çekene kadar pişirin.",
      "Ocaktan alıp 10 dakika demlendirin.",
    ],
  },
  {
    id: "pirinc-pilavi",
    name: "Pirinç pilavı",
    servings: 4,
    minutes: 30,
    cooking: "fuel",
    water: "low",
    ingredients: [
      { key: "pirinc", label: "Pirinç", amount: "1 su bardağı", slugs: ["kuru-gida"], keywords: ["pirinc"] },
      yag(),
      tuz(),
    ],
    extras: [],
    steps: [
      "Pirinci yıkayıp süzün; yağda şeffaflaşana kadar kavurun.",
      "1,5 su bardağı sıcak su ve tuzu ekleyin, kısık ateşte suyunu çekene kadar pişirin.",
      "Ocaktan alıp 10 dakika demlendirin.",
    ],
  },
  {
    id: "nohut-yemegi",
    name: "Nohut yemeği",
    servings: 4,
    minutes: 25,
    cooking: "fuel",
    water: "low",
    ingredients: [
      { key: "nohut", label: "Nohut (konserve ya da haşlanmış)", amount: "2 kutu", slugs: BAKLAGIL, keywords: ["nohut"] },
      salca(),
      yag(),
      tuz(),
    ],
    extras: ["Soğan (varsa)", "Pul biber"],
    steps: [
      "Salçayı yağda kavurun; süzülmüş nohudu ekleyin.",
      "1 su bardağı su ekleyip 15 dakika pişirin, tuzunu ayarlayın.",
      "Kuru nohut kullanacaksanız önceden ıslatıp haşlayın (daha çok su ve yakıt gerekir).",
    ],
  },
  {
    id: "nohutlu-pilav",
    name: "Nohutlu pilav",
    servings: 4,
    minutes: 30,
    cooking: "fuel",
    water: "low",
    ingredients: [
      { key: "pirinc", label: "Pirinç", amount: "1 su bardağı", slugs: ["kuru-gida"], keywords: ["pirinc"] },
      { key: "nohut", label: "Nohut konservesi", amount: "1 kutu", slugs: BAKLAGIL, keywords: ["nohut"] },
      yag(),
      tuz(),
    ],
    extras: [],
    steps: [
      "Pirinci yağda kavurun, süzülmüş nohudu ekleyin.",
      "1,5 su bardağı sıcak su ve tuzla suyunu çekene kadar pişirin, demlendirin.",
    ],
  },
  {
    id: "kuru-fasulye",
    name: "Kuru fasulye",
    servings: 4,
    minutes: 30,
    cooking: "fuel",
    water: "normal",
    ingredients: [
      { key: "fasulye", label: "Fasulye (konserve ya da haşlanmış)", amount: "2 kutu", slugs: BAKLAGIL, keywords: ["fasulye"] },
      salca(),
      yag(),
      tuz(),
    ],
    extras: ["Soğan (varsa)"],
    steps: [
      "Salçayı yağda kavurun, fasulyeyi ekleyin.",
      "Üzerini geçecek kadar su ekleyip 20 dakika pişirin.",
      "Kuru fasulye için bir gece ıslatıp önce haşlayın (çok su ve yakıt ister).",
    ],
  },
  {
    id: "mercimek-koftesi",
    name: "Mercimek köftesi",
    servings: 6,
    minutes: 45,
    cooking: "fuel",
    water: "normal",
    ingredients: [
      { key: "mercimek", label: "Kırmızı mercimek", amount: "1 su bardağı", slugs: ["kuru-baklagil"], keywords: ["mercimek"] },
      { key: "bulgur", label: "İnce bulgur", amount: "1 su bardağı", slugs: ["kuru-gida"], keywords: ["bulgur"] },
      salca(),
      yag("3 yemek kaşığı"),
      tuz(),
    ],
    extras: ["Soğan, maydanoz, yeşil soğan (varsa)", "Kimyon, pul biber"],
    steps: [
      "Mercimeği 2,5 su bardağı suda dağılana kadar haşlayın; ocağı kapatıp bulguru ekleyin, kapağı kapalı 15 dakika bekletin.",
      "Yağda kavrulmuş salça ve baharatla yoğurun.",
      "Elinizle şekil verip servis edin.",
    ],
  },
  {
    id: "ton-balikli-makarna",
    name: "Ton balıklı makarna",
    servings: 3,
    minutes: 20,
    cooking: "fuel",
    water: "normal",
    ingredients: [
      { key: "makarna", label: "Makarna", amount: "1 paket", slugs: ["kuru-gida"], keywords: ["makarna", "spagetti", "penne", "fiyonk"] },
      { key: "ton", label: "Ton balığı", amount: "2 kutu", slugs: ["protein-konservesi"], keywords: ["ton"] },
      { key: "domates", label: "Domates konservesi", amount: "1 kutu", categories: ["Gıda"], keywords: ["domates"], optional: true },
      tuz(),
    ],
    extras: ["Pul biber, kekik"],
    steps: [
      "Makarnayı tuzlu suda haşlayın (su azsa az suyla, kapağı kapalı pişirin).",
      "Ton balığını yağıyla (varsa domatesle) tavada ısıtın.",
      "Süzülmüş makarnayla karıştırın.",
    ],
  },
  {
    id: "sade-makarna",
    name: "Yağlı makarna / erişte",
    servings: 3,
    minutes: 15,
    cooking: "fuel",
    water: "normal",
    ingredients: [
      { key: "makarna", label: "Makarna ya da erişte", amount: "1 paket", slugs: ["kuru-gida"], keywords: ["makarna", "eriste", "spagetti", "penne", "fiyonk"] },
      yag(),
      tuz(),
    ],
    extras: ["Peynir, pul biber (varsa)"],
    steps: ["Makarnayı tuzlu suda haşlayıp süzün.", "Yağ ve isterseniz pul biberle karıştırın."],
  },
  {
    id: "kavurmali-pilav",
    name: "Kavurmalı pilav",
    servings: 4,
    minutes: 30,
    cooking: "fuel",
    water: "low",
    ingredients: [
      { key: "pirinc", label: "Pirinç ya da bulgur", amount: "1 su bardağı", slugs: ["kuru-gida"], keywords: ["pirinc", "bulgur"] },
      { key: "kavurma", label: "Kavurma konservesi", amount: "1 kutu", slugs: ["protein-konservesi"], keywords: ["kavurma"] },
      tuz(),
    ],
    extras: [],
    steps: [
      "Kavurmayı kendi yağında ısıtın, pirinci ekleyip kavurun.",
      "1,5 su bardağı sıcak su ve tuzla suyunu çekene kadar pişirin, demlendirin.",
    ],
  },
  {
    id: "sutlac",
    name: "Sütlaç",
    servings: 4,
    minutes: 40,
    cooking: "fuel",
    water: "low",
    ingredients: [
      { key: "pirinc", label: "Pirinç", amount: "½ su bardağı", slugs: ["kuru-gida"], keywords: ["pirinc"] },
      { key: "sut", label: "Uzun ömürlü (UHT) süt", amount: "1 litre", slugs: ["kahvaltilik-sut"], keywords: ["sut"] },
      { key: "seker", label: "Şeker", amount: "¾ su bardağı", slugs: ["seker-bal"] },
    ],
    extras: ["Tarçın"],
    steps: [
      "Pirinci 1 su bardağı suda yumuşayana kadar haşlayın.",
      "Sütü ekleyip karıştırarak 20 dakika pişirin, şekeri ekleyip 5 dakika daha kaynatın.",
      "Kâselere alıp soğutun.",
    ],
  },
  {
    id: "yulaf-lapasi",
    name: "Yulaf lapası",
    servings: 2,
    minutes: 10,
    cooking: "fuel",
    water: "low",
    ingredients: [
      { key: "yulaf", label: "Yulaf ezmesi", amount: "1 su bardağı", slugs: ["kahvaltilik-sut"], keywords: ["yulaf"] },
      { key: "sut", label: "UHT süt (ya da su)", amount: "2 su bardağı", slugs: ["kahvaltilik-sut"], keywords: ["sut"], optional: true },
      { key: "kuru-meyve", label: "Kuru meyve", amount: "1 avuç", slugs: ["kuru-meyve"], optional: true },
      { key: "bal", label: "Bal ya da pekmez", amount: "1 yemek kaşığı", slugs: ["seker-bal", "enerji-yogun", "kahvaltilik-sut"], keywords: ["bal", "pekmez"], optional: true },
    ],
    extras: ["Tarçın"],
    steps: ["Yulafı süt ya da suyla 5 dakika karıştırarak pişirin.", "Kuru meyve ve bal ekleyin."],
  },
  {
    id: "menemen",
    name: "Konserve domatesli menemen",
    servings: 2,
    minutes: 15,
    cooking: "fuel",
    water: "none",
    ingredients: [
      { key: "domates", label: "Domates konservesi", amount: "1 kutu", categories: ["Gıda"], keywords: ["domates"] },
      yag(),
      tuz(),
    ],
    extras: ["Yumurta (3 adet)", "Biber, soğan (varsa)"],
    steps: [
      "Varsa biberi yağda kavurun, konserve domatesi ekleyip suyunu biraz çektirin.",
      "Yumurtaları kırıp karıştırın, tuzlayıp pişirin.",
    ],
  },
  {
    id: "ton-balikli-salata",
    name: "Ton balıklı baklagil salatası",
    servings: 3,
    minutes: 10,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "ton", label: "Ton balığı", amount: "1 kutu", slugs: ["protein-konservesi"], keywords: ["ton"] },
      { key: "baklagil", label: "Nohut, barbunya ya da mısır konservesi", amount: "1 kutu", slugs: ["baklagil-konservesi"] },
      yag("1 yemek kaşığı"),
      tuz(),
    ],
    extras: ["Limon, soğan, maydanoz (varsa)"],
    steps: ["Konserveleri süzün.", "Yağ, tuz ve varsa limonla karıştırın."],
  },
  {
    id: "barbunya-salatasi",
    name: "Barbunya / fasulye salatası",
    servings: 3,
    minutes: 10,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "barbunya", label: "Barbunya ya da fasulye konservesi", amount: "2 kutu", slugs: ["baklagil-konservesi"], keywords: ["barbunya", "fasulye"] },
      yag(),
      tuz(),
    ],
    extras: ["Soğan, maydanoz, limon ya da sirke"],
    steps: ["Konserveyi süzüp durulayın.", "Yağ, tuz ve varsa doğranmış soğan ve limonla karıştırın."],
  },
  {
    id: "humus",
    name: "Pratik humus",
    servings: 4,
    minutes: 10,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "nohut", label: "Nohut konservesi", amount: "1 kutu", slugs: ["baklagil-konservesi"], keywords: ["nohut"] },
      { key: "tahin", label: "Tahin", amount: "3 yemek kaşığı", slugs: ["kahvaltilik-sut"], keywords: ["tahin"] },
      yag(),
      tuz(),
    ],
    extras: ["Limon, sarımsak, kimyon"],
    steps: ["Nohudu süzüp çatalla iyice ezin.", "Tahin, yağ, tuz ve varsa limonla pürüzsüz olana kadar karıştırın.", "Galeta ya da ekmekle yiyin."],
  },
  {
    id: "sardalyali-kraker",
    name: "Sardalyalı kraker",
    servings: 2,
    minutes: 5,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "sardalya", label: "Sardalya ya da ton konservesi", amount: "1 kutu", slugs: ["protein-konservesi"], keywords: ["sardalya", "ton"] },
      galeta(),
    ],
    extras: ["Limon (varsa)"],
    steps: ["Konserveyi açıp yağını süzün.", "Kraker ya da galeta üzerine paylaştırın."],
  },
  {
    id: "konserve-yemek-galeta",
    name: "Hazır konserve yemek ve galeta",
    servings: 2,
    minutes: 5,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "konserve", label: "Hazır yemek konservesi", amount: "1–2 kutu", slugs: ["hazir-yemek-konservesi"] },
      galeta(),
    ],
    extras: [],
    steps: ["Konserveyi açın; ısıtmadan da yenebilir (ocak varsa kısaca ısıtın).", "Galeta ya da krakerle servis edin."],
  },
  {
    id: "fistik-ezmeli-galeta",
    name: "Fıstık ezmeli galeta",
    servings: 2,
    minutes: 5,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "fistik-ezmesi", label: "Fıstık ezmesi", amount: "4 yemek kaşığı", slugs: ["enerji-yogun"], keywords: ["fistik ezmesi", "fistik"] },
      galeta(),
      { key: "bal", label: "Bal", amount: "1 yemek kaşığı", slugs: ["seker-bal", "enerji-yogun"], keywords: ["bal"], optional: true },
    ],
    extras: [],
    steps: ["Galetaların üzerine fıstık ezmesi sürün.", "İsterseniz bal gezdirin."],
  },
  {
    id: "tahin-pekmezli-galeta",
    name: "Tahin-pekmezli galeta",
    servings: 2,
    minutes: 5,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "tahin", label: "Tahin", amount: "3 yemek kaşığı", slugs: ["kahvaltilik-sut"], keywords: ["tahin"] },
      { key: "pekmez", label: "Pekmez", amount: "2 yemek kaşığı", slugs: ["kahvaltilik-sut", "seker-bal"], keywords: ["pekmez"] },
      galeta(),
    ],
    extras: [],
    steps: ["Tahin ve pekmezi bir kapta karıştırın.", "Galeta ya da krakerle yiyin."],
  },
  {
    id: "helvali-galeta",
    name: "Helvalı galeta",
    servings: 2,
    minutes: 5,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "helva", label: "Tahin helvası", amount: "150 g", slugs: ["enerji-yogun"], keywords: ["helva"] },
      galeta(),
    ],
    extras: [],
    steps: ["Helvayı dilimleyin.", "Galeta ya da krakerle yiyin."],
  },
  {
    id: "soguk-yulaf",
    name: "Sütlü soğuk yulaf",
    servings: 2,
    minutes: 5,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "yulaf", label: "Yulaf ezmesi", amount: "1 su bardağı", slugs: ["kahvaltilik-sut"], keywords: ["yulaf"] },
      { key: "sut", label: "UHT süt", amount: "2 su bardağı", slugs: ["kahvaltilik-sut"], keywords: ["sut"] },
      { key: "kuru-meyve", label: "Kuru meyve", amount: "1 avuç", slugs: ["kuru-meyve"], optional: true },
      { key: "bal", label: "Bal ya da pekmez", amount: "1 yemek kaşığı", slugs: ["seker-bal", "enerji-yogun", "kahvaltilik-sut"], keywords: ["bal", "pekmez"], optional: true },
    ],
    extras: [],
    steps: ["Yulafı sütle karıştırıp 10 dakika (ya da bir gece) bekletin.", "Kuru meyve ve bal ekleyin."],
  },
  {
    id: "kuruyemis-karisimi",
    name: "Kuruyemiş ve kuru meyve karışımı",
    servings: 4,
    minutes: 2,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "kuruyemis", label: "Kuruyemiş", amount: "2 avuç", slugs: ["enerji-yogun"], keywords: ["kuruyemis", "findik", "ceviz", "badem", "fistik", "leblebi"] },
      { key: "kuru-meyve", label: "Kuru meyve", amount: "2 avuç", slugs: ["kuru-meyve"] },
    ],
    extras: [],
    steps: ["Karıştırıp kişi başı birer avuç paylaştırın; enerji verir, su gerektirmez."],
  },
  {
    id: "zeytinli-kahvalti",
    name: "Zeytinli kiler kahvaltısı",
    servings: 2,
    minutes: 5,
    cooking: "none",
    water: "none",
    ingredients: [
      { key: "zeytin", label: "Zeytin", amount: "1 kâse", slugs: ["kahvaltilik-sut"], keywords: ["zeytin"] },
      galeta(),
      { key: "tahin-pekmez", label: "Tahin-pekmez, bal ya da helva", amount: "birkaç kaşık", slugs: ["kahvaltilik-sut", "enerji-yogun", "seker-bal"], keywords: ["tahin", "pekmez", "bal", "helva"], optional: true },
    ],
    extras: ["Peynir, domates (varsa)"],
    steps: ["Zeytin, galeta ve tatlıları tabaklara paylaştırın."],
  },
];
