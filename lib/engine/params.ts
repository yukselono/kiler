/**
 * Öneri motoru ve uyarı kurallarının varsayılan katsayıları (SPEC §6, §7).
 * Tüm değerler yaklaşık ve ayarlanabilirdir; hane ayarlarında (household.params) üstüne yazılabilir.
 * `data/seed/params.default.yaml` bu nesnenin insan tarafından okunur kopyasıdır
 * (`pnpm params:dump` ile üretilir, testler ikisinin aynı olduğunu doğrular).
 */

export interface KcalBand {
  /** Bu bandın alt yaş sınırı (yıl, dahil) */
  minAge: number;
  female: number;
  male: number;
}

export interface DiaperBand {
  /** Bu bandın üst sınırı (ay, hariç). Son bant için null = sınırsız */
  maxMonths: number | null;
  perDay: number;
}

export interface FoodShares {
  /** Hazır yemek konservesi (ısıtmadan da yenir) */
  ready: number;
  /** Protein konservesi */
  protein: number;
  /** Pişirme gerektiren kuru gıda (tahıl) */
  dry: number;
  /** Kuru baklagil (pişirme gerektirir) */
  legumes: number;
  /** Pişirmesiz karbonhidrat */
  nocookCarbs: number;
  /** Enerjisi yoğun */
  dense: number;
  /** Kahvaltılık ve süt */
  breakfast: number;
  /** Kuru meyve */
  driedFruit: number;
  /** Sıvı yağ */
  oil: number;
  /** Şeker / bal */
  sugar: number;
}

/** Döner kiler: kalemlerin raf ömrü (ay), gıda payı anahtarlarıyla. `cannedLegumes`: baklagil konservesi. 0 = döngüye girmez */
export interface FoodShelfLife extends FoodShares {
  cannedLegumes: number;
}

export interface DefaultDevice {
  name: string;
  batteryType: "AA" | "AAA";
  batteryCount: number;
  runtimeHours: number;
  dailyUseHours: number;
  /** "adult" → yetişkin başına bir cihaz, sayı → sabit adet */
  per: "adult" | number;
}

export interface Params {
  water: {
    /** İçme + yemek suyu, yetişkin (13+ yaş), L/gün */
    adultLPerDay: number;
    /** Çocuk (2–12 yaş), L/gün */
    childLPerDay: number;
    /** Bebek 6–24 ay, L/gün */
    infantLPerDay: number;
    /** Mama suyu çarpanı (biberon durulama payı) */
    formulaRinseMultiplier: number;
    /** Emziren kişi ek su, L/gün */
    breastfeedingExtraLPerDay: number;
    /** Yaz modunda sıcak hava çarpanı */
    heatMultiplier: number;
    /** Hijyen suyu, L/kişi/gün */
    hygieneLPerPersonDay: number;
    /** Hijyen suyunun depolanan oranı (kalanı kesinti başında küvet/kovalarla) */
    hygieneStoredRatio: number;
    /** Depolanan su tavanı (gün). Uzun planlarda kalan günler için arıtma önerilir */
    storedDaysCap: number;
    /** Kaynatma için gaz, g/L (yaklaşık) */
    boilGasGPerL: number;
    /** Arıtma tableti, adet/L */
    purificationTabletsPerL: number;
    /** Kokusuz çamaşır suyu, ml/L (yaklaşık 2 damla ≈ 0,1 ml) */
    bleachMlPerL: number;
    /** Acil çantada yedek arıtma tableti (adet) */
    bagPurificationTablets: number;
  };
  food: {
    kcalTable: KcalBand[];
    breastfeeding0to6Kcal: number;
    breastfeeding6to12Kcal: number;
    pregnancyT2Kcal: number;
    pregnancyT3Kcal: number;
    /** Stres / soğuk payı */
    stressMultiplier: number;
    /** < 30 gün */
    shares: FoodShares;
    /** 30–89 gün ("döner kiler") */
    sharesLong: FoodShares;
    /** 90+ gün */
    sharesVeryLong: FoodShares;
    /** Döner kiler moduna geçiş (gün) */
    rotatingPantryMinDays: number;
    /** Tuz, g/kişi/gün (30+ gün) */
    saltGPerPersonDay: number;
    /** Mama tozu, g/ml hazır mama (≈ 4,5 g / 30 ml) */
    formulaPowderGPerMl: number;
    /** Anne sütüyle beslenen bebek için yedek mama günü */
    formulaBackupDays: number;
    /** Kullanıcı girmediyse varsayılan günlük mama (ml) */
    formulaDefaultMlPerDay: number;
    /** Ek gıda öğün/gün (6+ ay, doktor onaylıysa) */
    complementaryMealsPerDay: number;
    /** Varsayılan kutu mama (g) */
    formulaBoxG: number;
    /** Bu süre ve üstünde gıda dağılımı `sharesVeryLong` olur (gün) */
    veryLongMinDays: number;
    /** Döner kiler: raf ömrü (ay); aylık tüket-yenile miktarı = hedef / raf ömrü */
    shelfLifeMonths: FoodShelfLife;
    /** Depolama hacmi tahmini: 1 L raf hacmine düşen kalori */
    kcalPerStorageLitre: number;
  };
  hygiene: {
    diaperBands: DiaperBand[];
    babyWipesPerDay: number;
    wetWipesPerPersonDay: number;
    toiletPaperRollsPerPersonDay: number;
    catLitterKgPerPersonDay: number;
    garbageBagsPerPersonDay: number;
    /** El dezenfektanı ml/kişi/14 gün */
    sanitizerMlPerPersonPer14Days: number;
    /** Hijyenik ped, adet / adet dönemi */
    padsPerCycle: number;
    /** FFP2 maske, adet/kişi/gün */
    masksPerPersonDay: number;
    /** Hijyenik ped: adet dönemi yaş aralığı (yıl, iki uç dahil) */
    menstruationMinAge: number;
    menstruationMaxAge: number;
    /** Adet döngüsü (gün) */
    cycleDays: number;
  };
  cooking: {
    gasBaseGPerDay: number;
    gasPerPersonGPerDay: number;
    defaultCartridgeG: number;
    stoves: number;
    lighters: number;
    matchBoxes: number;
    canOpeners: number;
    /** Acil çantada çakmak */
    bagLighters: number;
    /** Acil çantada konserve açacağı */
    bagCanOpeners: number;
  };
  energy: {
    /** Telefon başı günlük şarj (Wh) */
    phoneWhPerDay: number;
    /** Powerbank verimi (etiket → kullanılabilir) */
    powerbankEfficiency: number;
    /** Powerbank hedefinde hesaba katılan en fazla gün */
    powerbankDaysCap: number;
    nominalVoltage: number;
    headlampsPerAdult: number;
    areaLamps: number;
    radios: number;
    /** Bu süre ve üstünde yeniden şarj kaynağı önerilir */
    rechargeSourceMinDays: number;
    /** Hanede cihaz tanımlı değilse varsayılan pilli cihazlar */
    defaultDevices: DefaultDevice[];
  };
  safety: {
    /** CO dedektörü için yatak bölgesi sayısı */
    coSleepingZones: number;
    fireExtinguishers: number;
    fireBlankets: number;
  };
  heating: {
    blanketsPerPerson: number;
  };
  stock: {
    /** Plan bitmeden dolacak lot: sayılmaz / kısmen / tam (SPEC §18) */
    expiringBeforePlanEnd: "none" | "partial" | "full";
    /** TETT'i geçmiş gıda: eksik say / say ama uyar (SPEC §18) */
    expiredTett: "missing" | "count";
  };
  score: {
    weights: Record<"kritik" | "onemli" | "iyi" | "doktora", number>;
  };
  alerts: {
    /** EXPIRY_SOON eşikleri (gün) */
    expiryThresholds: number[];
    /** Bu eşiklerde anlık e-posta */
    instantExpiryThresholds: number[];
    /** Tüketim planı: orta hızdaki üründen (ör. nohut) ayda kaç paket; diğer ürünler buna oranlanır (lib/inventory/use-rate.ts) */
    usePacksPerMonth: number;
    /** Tüketim planı: son tarihten kaç gün önce bitmiş olsun */
    useMarginDays: number;
    /** BELOW_TARGET oranı */
    belowTargetRatio: number;
    /** NO_DATE: tarih girilmemiş lot için bekleme (gün) */
    noDateGraceDays: number;
    /** Kontrol görevlerinin varsayılan aralıkları (gün) */
    checkIntervals: {
      recharge: number;
      battery_test: number;
      pressure: number;
      sensor_test: number;
      sensor_battery: number;
      kit_review: number;
      freeze_test: number;
    };
    /** Bu yaş ve üstü çocuk varsa CHILD_REACH (ay) */
    childReachMinMonths: number;
    /** CHILD_REACH: bu yaştan (ay) küçük çocuklar dikkate alınır (varsayılan 10 yaş) */
    childReachMaxMonths: number;
    /** Yaş eşiği uyarısı, eşikten sonra kaç gün içinde üretilebilir */
    milestoneWindowDays: number;
    /** SEASON_WINTER / SEASON_SUMMER: hazırlık tarihinden sonra uyarının açık kaldığı gün sayısı */
    seasonWindowDays: number;
    /** Sipariş teslim günü hatırlatma saati (yerel) */
    orderDueHour: number;
  };
}

export const DEFAULT_PARAMS: Params = {
  water: {
    adultLPerDay: 3,
    childLPerDay: 2,
    infantLPerDay: 0.5,
    formulaRinseMultiplier: 1.2,
    breastfeedingExtraLPerDay: 1,
    heatMultiplier: 1.5,
    hygieneLPerPersonDay: 2,
    hygieneStoredRatio: 0.5,
    storedDaysCap: 14,
    boilGasGPerL: 10,
    purificationTabletsPerL: 1,
    bleachMlPerL: 0.1,
    bagPurificationTablets: 10,
  },
  food: {
    kcalTable: [
      { minAge: 2, female: 1000, male: 1000 },
      { minAge: 4, female: 1200, male: 1400 },
      { minAge: 9, female: 1600, male: 1800 },
      { minAge: 14, female: 1800, male: 2200 },
      { minAge: 19, female: 1900, male: 2500 },
      { minAge: 31, female: 1800, male: 2300 },
      { minAge: 60, female: 1600, male: 2000 },
    ],
    breastfeeding0to6Kcal: 330,
    breastfeeding6to12Kcal: 400,
    pregnancyT2Kcal: 340,
    pregnancyT3Kcal: 450,
    stressMultiplier: 1.1,
    shares: {
      ready: 0.35,
      protein: 0.15,
      dry: 0.2,
      legumes: 0,
      nocookCarbs: 0.1,
      dense: 0.1,
      breakfast: 0.07,
      driedFruit: 0.03,
      oil: 0,
      sugar: 0,
    },
    sharesLong: {
      ready: 0.2,
      protein: 0.1,
      dry: 0.25,
      legumes: 0.1,
      nocookCarbs: 0.08,
      dense: 0.08,
      breakfast: 0.07,
      driedFruit: 0.03,
      oil: 0.06,
      sugar: 0.03,
    },
    sharesVeryLong: {
      ready: 0.1,
      protein: 0.07,
      dry: 0.33,
      legumes: 0.15,
      nocookCarbs: 0.05,
      dense: 0.07,
      breakfast: 0.06,
      driedFruit: 0.03,
      oil: 0.09,
      sugar: 0.05,
    },
    rotatingPantryMinDays: 30,
    saltGPerPersonDay: 5,
    formulaPowderGPerMl: 0.15,
    formulaBackupDays: 3,
    formulaDefaultMlPerDay: 800,
    complementaryMealsPerDay: 2,
    formulaBoxG: 400,
    veryLongMinDays: 90,
    shelfLifeMonths: {
      ready: 24,
      protein: 24,
      cannedLegumes: 24,
      dry: 18,
      legumes: 18,
      nocookCarbs: 12,
      dense: 9,
      breakfast: 6,
      driedFruit: 12,
      oil: 12,
      sugar: 24,
    },
    kcalPerStorageLitre: 1500,
  },
  hygiene: {
    diaperBands: [
      { maxMonths: 1, perDay: 10 },
      { maxMonths: 6, perDay: 8 },
      { maxMonths: 12, perDay: 7 },
      { maxMonths: 24, perDay: 6 },
      { maxMonths: null, perDay: 5 },
    ],
    babyWipesPerDay: 12,
    wetWipesPerPersonDay: 4,
    toiletPaperRollsPerPersonDay: 0.3,
    catLitterKgPerPersonDay: 0.25,
    garbageBagsPerPersonDay: 0.5,
    sanitizerMlPerPersonPer14Days: 250,
    padsPerCycle: 25,
    masksPerPersonDay: 0.5,
    menstruationMinAge: 12,
    menstruationMaxAge: 50,
    cycleDays: 28,
  },
  cooking: {
    gasBaseGPerDay: 100,
    gasPerPersonGPerDay: 25,
    defaultCartridgeG: 227,
    stoves: 1,
    lighters: 3,
    matchBoxes: 2,
    canOpeners: 2,
    bagLighters: 1,
    bagCanOpeners: 1,
  },
  energy: {
    phoneWhPerDay: 20,
    powerbankEfficiency: 0.65,
    powerbankDaysCap: 5,
    nominalVoltage: 3.7,
    headlampsPerAdult: 1,
    areaLamps: 2,
    radios: 1,
    rechargeSourceMinDays: 7,
    defaultDevices: [
      { name: "Kafa lambası", batteryType: "AAA", batteryCount: 3, runtimeHours: 20, dailyUseHours: 3, per: "adult" },
      { name: "Alan lambası", batteryType: "AA", batteryCount: 4, runtimeHours: 30, dailyUseHours: 4, per: 2 },
      { name: "Radyo", batteryType: "AA", batteryCount: 2, runtimeHours: 40, dailyUseHours: 2, per: 1 },
    ],
  },
  safety: {
    coSleepingZones: 1,
    fireExtinguishers: 1,
    fireBlankets: 1,
  },
  heating: {
    blanketsPerPerson: 1,
  },
  stock: {
    expiringBeforePlanEnd: "none",
    expiredTett: "missing",
  },
  score: {
    weights: { kritik: 3, onemli: 2, iyi: 1, doktora: 0 },
  },
  alerts: {
    expiryThresholds: [60, 30, 14, 7],
    instantExpiryThresholds: [14, 7],
    usePacksPerMonth: 2,
    useMarginDays: 30,
    belowTargetRatio: 0.8,
    noDateGraceDays: 7,
    checkIntervals: {
      recharge: 90,
      battery_test: 180,
      pressure: 365,
      sensor_test: 30,
      sensor_battery: 365,
      kit_review: 365,
      freeze_test: 365,
    },
    childReachMinMonths: 6,
    childReachMaxMonths: 120,
    milestoneWindowDays: 30,
    seasonWindowDays: 30,
    orderDueHour: 18,
  },
};

/** Hane ayarlarında saklanan kısmi üstüne yazım. */
export type ParamsOverride = DeepPartial<Params>;

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends (infer U)[]
    ? U[]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Varsayılanların üstüne hane üstüne yazımlarını derin birleştirir (diziler bütün olarak değişir). */
export function mergeParams(overrides?: ParamsOverride | null, base: Params = DEFAULT_PARAMS): Params {
  if (!overrides) return structuredClone(base);
  const merge = (a: unknown, b: unknown): unknown => {
    if (b === undefined || b === null) return structuredClone(a);
    if (isPlainObject(a) && isPlainObject(b)) {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(a)) out[key] = merge(a[key], b[key]);
      return out;
    }
    if (typeof a === "number" && typeof b !== "number") return a;
    return structuredClone(b);
  };
  return merge(base, overrides) as Params;
}

/** Üstüne yazılmış yaprak yolları: ["water.adultLPerDay", ...] — gerekçede "elle" göstermek için. */
export function overriddenParamPaths(overrides?: ParamsOverride | null, base: Params = DEFAULT_PARAMS): string[] {
  const out: string[] = [];
  const walk = (a: unknown, b: unknown, prefix: string) => {
    if (b === undefined || b === null) return;
    if (isPlainObject(a) && isPlainObject(b)) {
      for (const key of Object.keys(b)) walk(a[key], b[key], prefix ? `${prefix}.${key}` : key);
      return;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push(prefix);
  };
  walk(base, overrides, "");
  return out;
}

/** "water.adultLPerDay" gibi bir yolu okur. */
export function getParam(params: Params, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (isPlainObject(acc) ? acc[key] : undefined), params);
}
