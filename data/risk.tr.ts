/**
 * Konuma göre risk düzeyleri (SPEC §5.23). Olasılık tahmini ya da resmî risk haritası DEĞİLDİR; il ve ilçe düzeyi
 * mahalle, zemin ve bina riskini göstermez.
 *
 * Kaynaklar: deprem — AFAD tehlike haritası değerleri (PGA, 475 yıl); ilçeler 2 Aralık 2026 sorgusu, ilçenin coğrafi orta
 * noktası, insapedia.com üzerinden (Ankara, İstanbul, Hatay); `yaklasik` işaretli iller harita renk bandından okundu.
 * Sel, heyelan, çığ — AFAD olay sayıları (1950–Haziran 2018), 2019 raporuyla düzeltildi. Orman yangını — Bakanlık ve OGM
 * uyarı listeleri. Soğuk, sıcak, tsunami, savaş, nükleer/kimyasal — tamamen ya da kısmen varsayım.
 *
 * Harfler: D düşük, O orta, Y yüksek, - uygulanmaz. Veri yoksa anahtar hiç yoktur; boş veri asla "düşük" sayılmaz.
 */

/** `PROVINCE_RISKS` dizgesindeki harflerin sırası */
export const PROVINCE_RISK_ORDER = ["sel", "heyelan", "cig", "orman_yangini", "soguk", "sicak", "tsunami", "savas", "nukleer_kimyasal"] as const;

/** Deprem düzeyi eşikleri (g): 0,15 ve 0,30; sınıra %10 yakın olan üst düzeye yazılır (varsayım). */
export const PGA_MID = 0.135;
export const PGA_HIGH = 0.27;

export interface ProvinceRisk {
  /** İl merkezi, g */
  pga: number;
  /** Değer harita renk bandından yaklaşık okundu */
  yaklasik?: true;
  levels: string;
}

export const PROVINCE_RISKS: Readonly<Record<string, ProvinceRisk>> = {
  Adana: { pga: 0.32, yaklasik: true, levels: "YODYDYODD" },
  Adıyaman: { pga: 0.48, yaklasik: true, levels: "OYOOOO-DD" },
  Afyonkarahisar: { pga: 0.22, yaklasik: true, levels: "YO-DOD-DD" },
  Ağrı: { pga: 0.28, yaklasik: true, levels: "YOODYD-OD" },
  Aksaray: { pga: 0.14, yaklasik: true, levels: "YD-DOD-DD" },
  Amasya: { pga: 0.436, levels: "OO-DOD-DD" },
  Ankara: { pga: 0.15, levels: "YD-OOO-DD" },
  Antalya: { pga: 0.2, yaklasik: true, levels: "OODYDOODD" },
  Ardahan: { pga: 0.16, yaklasik: true, levels: "DDDDYD-DD" },
  Artvin: { pga: 0.12, yaklasik: true, levels: "OYODODDDD" },
  Aydın: { pga: 0.591, levels: "OO-YDOODD" },
  Balıkesir: { pga: 0.38, yaklasik: true, levels: "OO-YDOODD" },
  Bartın: { pga: 0.14, yaklasik: true, levels: "OY-ODDDDD" },
  Batman: { pga: 0.18, yaklasik: true, levels: "DDODDY-DD" },
  Bayburt: { pga: 0.16, yaklasik: true, levels: "ODYDYD-DD" },
  Bilecik: { pga: 0.38, yaklasik: true, levels: "DDDOOD-DD" },
  Bingöl: { pga: 0.652, levels: "YYYOYD-DD" },
  Bitlis: { pga: 0.32, yaklasik: true, levels: "YYYDYD-DD" },
  Bolu: { pga: 0.616, levels: "DODOOD-DD" },
  Burdur: { pga: 0.35, yaklasik: true, levels: "DD-OOD-DD" },
  Bursa: { pga: 0.361, levels: "OODYDOODD" },
  Çanakkale: { pga: 0.38, yaklasik: true, levels: "DD-YDDODD" },
  Çankırı: { pga: 0.22, yaklasik: true, levels: "OODOOD-DD" },
  Çorum: { pga: 0.275, levels: "YYDDOD-DD" },
  Denizli: { pga: 0.462, levels: "OODODO-DD" },
  Diyarbakır: { pga: 0.3, yaklasik: true, levels: "OOOODY-DD" },
  Düzce: { pga: 0.544, levels: "OO-DODDDD" },
  Edirne: { pga: 0.24, yaklasik: true, levels: "DD-OODDDD" },
  Elazığ: { pga: 0.42, yaklasik: true, levels: "OOYDYO-DD" },
  Erzincan: { pga: 0.601, levels: "YYYDYD-DD" },
  Erzurum: { pga: 0.454, levels: "YYYDYD-DD" },
  Eskişehir: { pga: 0.24, yaklasik: true, levels: "DY-OOD-DD" },
  Gaziantep: { pga: 0.32, yaklasik: true, levels: "OD-ODO-OD" },
  Giresun: { pga: 0.1, yaklasik: true, levels: "YYODDDDDD" },
  Gümüşhane: { pga: 0.14, yaklasik: true, levels: "OOODYD-DD" },
  Hakkari: { pga: 0.35, yaklasik: true, levels: "ODYDYD-OD" },
  Hatay: { pga: 0.449, levels: "OO-YDOOOD" },
  Iğdır: { pga: 0.32, yaklasik: true, levels: "ODDDYO-OO" },
  Isparta: { pga: 0.38, yaklasik: true, levels: "DODOOD-DD" },
  İstanbul: { pga: 0.403, levels: "OD-ODOODD" },
  İzmir: { pga: 0.455, levels: "OODYDOODD" },
  Kahramanmaraş: { pga: 0.377, levels: "YOOOOO-DD" },
  Karabük: { pga: 0.18, yaklasik: true, levels: "DY-OOD-DD" },
  Karaman: { pga: 0.14, yaklasik: true, levels: "DO-OOD-DD" },
  Kars: { pga: 0.16, yaklasik: true, levels: "OODDYD-DO" },
  Kastamonu: { pga: 0.18, yaklasik: true, levels: "OYDOODDDD" },
  Kayseri: { pga: 0.187, levels: "YYODYD-DD" },
  Kırıkkale: { pga: 0.2, yaklasik: true, levels: "OD-DOD-DD" },
  Kırklareli: { pga: 0.2, yaklasik: true, levels: "DD-OODDDD" },
  Kırşehir: { pga: 0.087, levels: "DD-DOD-DD" },
  Kilis: { pga: 0.24, yaklasik: true, levels: "DD-ODO-OD" },
  Kocaeli: { pga: 0.662, levels: "DODODDODO" },
  Konya: { pga: 0.14, yaklasik: true, levels: "OODDOD-DD" },
  Kütahya: { pga: 0.3, yaklasik: true, levels: "DODOOD-DD" },
  Malatya: { pga: 0.4, yaklasik: true, levels: "OYYDYO-DD" },
  Manisa: { pga: 0.468, levels: "OO-YDO-DD" },
  Mardin: { pga: 0.14, yaklasik: true, levels: "OD-ODY-OD" },
  Mersin: { pga: 0.2, yaklasik: true, levels: "OODYDOODO" },
  Muğla: { pga: 0.36, yaklasik: true, levels: "DD-YDOODD" },
  Muş: { pga: 0.34, yaklasik: true, levels: "OOODYD-DD" },
  Nevşehir: { pga: 0.09, levels: "OO-DOD-DD" },
  Niğde: { pga: 0.18, yaklasik: true, levels: "OODDOD-DD" },
  Ordu: { pga: 0.12, yaklasik: true, levels: "OODDDDDDD" },
  Osmaniye: { pga: 0.31, levels: "ODDODO-DD" },
  Rize: { pga: 0.1, yaklasik: true, levels: "OYODDDDDD" },
  Sakarya: { pga: 0.622, levels: "DODODDDDD" },
  Samsun: { pga: 0.14, yaklasik: true, levels: "YO-DDDDDD" },
  Siirt: { pga: 0.24, yaklasik: true, levels: "DOOODY-DD" },
  Sinop: { pga: 0.14, yaklasik: true, levels: "OYDODDDDD" },
  Sivas: { pga: 0.18, yaklasik: true, levels: "YYODYD-DD" },
  Şanlıurfa: { pga: 0.18, yaklasik: true, levels: "OD-ODY-OD" },
  Şırnak: { pga: 0.2, yaklasik: true, levels: "DDOODY-OD" },
  Tekirdağ: { pga: 0.421, levels: "DD-ODDODD" },
  Tokat: { pga: 0.32, yaklasik: true, levels: "YO-DOD-DD" },
  Trabzon: { pga: 0.12, yaklasik: true, levels: "YYYDDDDDD" },
  Tunceli: { pga: 0.38, yaklasik: true, levels: "OYYOYD-DD" },
  Uşak: { pga: 0.28, yaklasik: true, levels: "DD-OOD-DD" },
  Van: { pga: 0.42, yaklasik: true, levels: "YOYDYD-OD" },
  Yalova: { pga: 0.596, levels: "DO-ODDODD" },
  Yozgat: { pga: 0.16, yaklasik: true, levels: "YODDYD-DD" },
  Zonguldak: { pga: 0.16, yaklasik: true, levels: "OY-ODDDDD" },
};

export interface DistrictRisk {
  /** İlçenin coğrafi orta noktası, g */
  pga: number;
  /** Kıyı durumu elle işaretlendi (varsayım) */
  tsunami: "O" | "D" | "-";
}

/** İlçe verisi hazır olan iller. Diğer illerde il düzeyi kullanılır ve ekranda söylenir. */
export const DISTRICT_RISKS: Readonly<Record<string, Readonly<Record<string, DistrictRisk>>>> = {
  Ankara: {
    Kalecik: { pga: 0.246, tsunami: "-" },
    Çamlıdere: { pga: 0.234, tsunami: "-" },
    Akyurt: { pga: 0.224, tsunami: "-" },
    Kızılcahamam: { pga: 0.21, tsunami: "-" },
    Çubuk: { pga: 0.202, tsunami: "-" },
    Bala: { pga: 0.185, tsunami: "-" },
    Elmadağ: { pga: 0.185, tsunami: "-" },
    Nallıhan: { pga: 0.175, tsunami: "-" },
    Haymana: { pga: 0.165, tsunami: "-" },
    Mamak: { pga: 0.164, tsunami: "-" },
    Altındağ: { pga: 0.163, tsunami: "-" },
    Pursaklar: { pga: 0.158, tsunami: "-" },
    Şereflikoçhisar: { pga: 0.157, tsunami: "-" },
    Çankaya: { pga: 0.155, tsunami: "-" },
    Gölbaşı: { pga: 0.155, tsunami: "-" },
    Keçiören: { pga: 0.154, tsunami: "-" },
    Güdül: { pga: 0.153, tsunami: "-" },
    Kahramankazan: { pga: 0.153, tsunami: "-" },
    Polatlı: { pga: 0.153, tsunami: "-" },
    Beypazarı: { pga: 0.145, tsunami: "-" },
    Yenimahalle: { pga: 0.144, tsunami: "-" },
    Etimesgut: { pga: 0.138, tsunami: "-" },
    Sincan: { pga: 0.135, tsunami: "-" },
    Ayaş: { pga: 0.132, tsunami: "-" },
    Evren: { pga: 0.113, tsunami: "-" },
  },
  İstanbul: {
    Adalar: { pga: 0.568, tsunami: "O" },
    Beylikdüzü: { pga: 0.519, tsunami: "O" },
    Bakırköy: { pga: 0.5, tsunami: "O" },
    Büyükçekmece: { pga: 0.443, tsunami: "O" },
    Bahçelievler: { pga: 0.441, tsunami: "-" },
    Küçükçekmece: { pga: 0.427, tsunami: "O" },
    Zeytinburnu: { pga: 0.427, tsunami: "O" },
    Avcılar: { pga: 0.424, tsunami: "O" },
    Tuzla: { pga: 0.417, tsunami: "O" },
    Güngören: { pga: 0.412, tsunami: "-" },
    Kartal: { pga: 0.41, tsunami: "O" },
    Maltepe: { pga: 0.409, tsunami: "O" },
    Kadıköy: { pga: 0.397, tsunami: "O" },
    Fatih: { pga: 0.396, tsunami: "O" },
    Esenyurt: { pga: 0.382, tsunami: "-" },
    Bağcılar: { pga: 0.377, tsunami: "-" },
    Ataşehir: { pga: 0.37, tsunami: "-" },
    Pendik: { pga: 0.364, tsunami: "O" },
    Bayrampaşa: { pga: 0.361, tsunami: "-" },
    Beyoğlu: { pga: 0.357, tsunami: "D" },
    Sultanbeyli: { pga: 0.352, tsunami: "-" },
    Üsküdar: { pga: 0.343, tsunami: "D" },
    Esenler: { pga: 0.337, tsunami: "-" },
    Sancaktepe: { pga: 0.337, tsunami: "-" },
    Gaziosmanpaşa: { pga: 0.335, tsunami: "-" },
    Ümraniye: { pga: 0.335, tsunami: "-" },
    Şişli: { pga: 0.333, tsunami: "-" },
    Başakşehir: { pga: 0.319, tsunami: "-" },
    Beşiktaş: { pga: 0.318, tsunami: "D" },
    Kağıthane: { pga: 0.317, tsunami: "-" },
    Sultangazi: { pga: 0.301, tsunami: "-" },
    Silivri: { pga: 0.293, tsunami: "O" },
    Çekmeköy: { pga: 0.286, tsunami: "-" },
    Eyüpsultan: { pga: 0.276, tsunami: "D" },
    Şile: { pga: 0.275, tsunami: "D" },
    Sarıyer: { pga: 0.264, tsunami: "D" },
    Beykoz: { pga: 0.263, tsunami: "D" },
    Arnavutköy: { pga: 0.247, tsunami: "D" },
    Çatalca: { pga: 0.239, tsunami: "D" },
  },
  Hatay: {
    Hassa: { pga: 0.605, tsunami: "-" },
    Kırıkhan: { pga: 0.504, tsunami: "-" },
    Defne: { pga: 0.474, tsunami: "-" },
    Yayladağı: { pga: 0.452, tsunami: "O" },
    Antakya: { pga: 0.431, tsunami: "-" },
    Belen: { pga: 0.405, tsunami: "-" },
    İskenderun: { pga: 0.391, tsunami: "O" },
    Kumlu: { pga: 0.377, tsunami: "-" },
    Samandağ: { pga: 0.372, tsunami: "O" },
    Altınözü: { pga: 0.371, tsunami: "-" },
    Reyhanlı: { pga: 0.364, tsunami: "-" },
    Payas: { pga: 0.335, tsunami: "O" },
    Dörtyol: { pga: 0.297, tsunami: "O" },
    Erzin: { pga: 0.292, tsunami: "O" },
    Arsuz: { pga: 0.278, tsunami: "O" },
  },
};
