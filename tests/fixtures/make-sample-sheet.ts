/**
 * Örnek tablo üretici: kullanıcının Google Sheets tablosunun gerçekçi bir kopyası (SPEC §5.11, §15.4).
 *
 *   pnpm tsx tests/fixtures/make-sample-sheet.ts   → tests/fixtures/kiler-ornek.xlsx
 *
 * "Liste": başlık satırları 1–3, başlık 4. satırda, ~100 satır (katalog adlarına yakın yazımlar,
 * küçük yazım farkları, yeni kalem olacak satırlar, bölüm başlıkları, boş satırlar, açıklama satırı).
 * "Siparişler": 4 sipariş, 13 satır, sonda toplam satırı.
 *
 * Testler beklenen sonuçları (eşleşecek slug ya da "new") bu dosyadaki verilerden okur.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

export type SampleSkt = string | number | { date: string; fmt?: string } | null;

export type SampleListRow =
  | {
      kind: "item";
      cat: string | null;
      name: string | null;
      qty: string | number | null;
      src: string | null;
      store: string | null;
      pri: string | null;
      done: boolean | string | null;
      skt: SampleSkt;
      check: string | null;
      note: string | null;
      /** Beklenen sonuç: katalog slug'ı, "new" (yeni kalem) ya da "skip" */
      expect: string;
    }
  | { kind: "heading"; text: string }
  | { kind: "empty" }
  | { kind: "note"; text: string };

const item = (
  cat: string | null,
  name: string | null,
  qty: string | number | null,
  src: string | null,
  store: string | null,
  pri: string | null,
  done: boolean | string | null,
  skt: SampleSkt,
  check: string | null,
  note: string | null,
  expect: string,
): SampleListRow => ({ kind: "item", cat, name, qty, src, store, pri, done, skt, check, note, expect });
const heading = (text: string): SampleListRow => ({ kind: "heading", text });
const empty: SampleListRow = { kind: "empty" };

const D = (date: string, fmt?: string) => ({ date, fmt });

/** Bugün (Kalan gün formüllerinin önbellek değeri için) */
export const SAMPLE_TODAY = "2026-12-09";

export const SAMPLE_TITLE_ROWS = [
  "ACİL DURUM STOĞU — EV (2 yetişkin + bebek)",
  "Hedef: 14 gün · Son güncelleme: 01.12.2026",
  "Tamam = evde var · SKT = son tüketim / son kullanma tarihi · Kalan gün otomatik hesaplanır",
];

export const SAMPLE_HEADERS = [
  "Kategori",
  "Ürün",
  "Miktar (14 gün)",
  "Nereden",
  "Nerede saklanır",
  "Öncelik",
  "Tamam",
  "SKT",
  "Kalan gün",
  "Kontrol",
  "Not",
];

const SEASONAL = "Yaz: merdiven altı · Kış: merdiven altı";

export const SAMPLE_LIST: SampleListRow[] = [
  heading("💧 SU"),
  item("Su", "İçme suyu (damacana)", "6 adet (≈114 L)", "Su bayii", SEASONAL, "Kritik", true, "08/2027", "6 ayda bir", "Damacanalar güneş görmeyen yerde", "icme-suyu"),
  item("Su", "Hijyen suyu (bidonlarda)", "42 L", "Su bayii", "Banyo", "Önemli", true, null, "6 ayda bir", null, "hijyen-suyu"),
  item("Su", "Boş bidon / kova", "2 adet", "Bauhaus", "Balkon", "Önemli", false, null, "Tek sefer", null, "su-bidonu"),
  item("Su", "Su arıtma tableti", "1 kutu (50 adet)", "Eczane", "İlaç dolabı", "Önemli", false, null, "SKT'ye göre", null, "su-aritma-tableti"),
  item("Su", "Kokusuz çamaşır suyu", "1 L", "Migros", "Banyo dolabı", "İyi olur", "✓", 2027, "Yılda bir", "Sadece kokusuz olanı", "kokusuz-camasir-suyu"),
  empty,
  heading("🥫 GIDA"),
  item("Gıda", "Hazır yemek konservesi", "12 adet", "Migros", "Kiler dolabı", "Kritik", true, D("2027-03-31"), "SKT'ye göre", "Kolay açılır kapaklı", "hazir-yemek-konservesi"),
  item("Gıda", "Etli fasulye konservesi", "6 adet", "Migros", "Kiler dolabı", "Önemli", true, "05/2027", "SKT'ye göre", null, "hazir-yemek-konservesi"),
  item("Gıda", "Ton balığı", "8 adet", "Migros", "Kiler dolabı", "Önemli", true, "15.06.2028", "SKT'ye göre", null, "protein-konservesi"),
  item("Gıda", "Sardalya", "4 adet", "Migros", "Kiler dolabı", "İyi olur", false, null, null, null, "protein-konservesi"),
  item("Gıda", "Nohut konservesi", "6 adet", "Migros", "Kiler dolabı", "Önemli", true, D("2027-09-01", "mm/yyyy"), "SKT'ye göre", null, "baklagil-konservesi"),
  item("Gıda", "Pirinç", "2 kg", "Migros", "Mutfak dolabı", "Önemli", true, "Ağu 2027", "SKT'ye göre", "Hava almayan kapta", "kuru-gida"),
  item("Gıda", "Bulgur", "2 kg", "Migros", "Mutfak dolabı", "Önemli", true, "10/2027", null, null, "kuru-gida"),
  item("Gıda", "Makarna", "3 paket", "Migros", "Mutfak dolabı", "Önemli", true, "2028", null, null, "kuru-gida"),
  item("Gıda", "Kırmızı mercimek", "1 kg", "Migros", "Mutfak dolabı", "Önemli", true, D("2027-11-30"), null, null, "kuru-baklagil"),
  item("Gıda", "Kuru fasulye", "1 kg", "Migros", "Mutfak dolabı", "İyi olur", false, null, null, null, "kuru-baklagil"),
  item("Gıda", "Galeta / gevrek ekmek", "4 paket", "Migros", "Kiler dolabı", "Önemli", true, "03/2027", null, null, "pismesiz-karbonhidrat"),
  item("Gıda", "Kraker", "6 paket", "Migros", "Kiler dolabı", "İyi olur", false, null, null, null, "pismesiz-karbonhidrat"),
  item("Gıda", "Fıstık ezmesi", "2 kavanoz", "Migros", "Kiler dolabı", "Önemli", true, D("2027-06-30"), "SKT'ye göre", "Yazın serin yerde", "enerji-yogun"),
  item("Gıda", "Helva", "1 kg", "Migros", "Kiler dolabı", "İyi olur", true, "12/2027", null, null, "enerji-yogun"),
  item("Gıda", "Kuruyemiş (karışık)", "500 g", "Migros", "Kiler dolabı", "İyi olur", false, null, null, null, "enerji-yogun"),
  item("Gıda", "UHT süt", "6 L", "Migros", "Kiler dolabı", "Önemli", true, "04/2027", "SKT'ye göre", null, "kahvaltilik-sut"),
  item("Gıda", "Yulaf ezmesi", "1 kg", "Migros", "Mutfak dolabı", "İyi olur", false, null, null, null, "kahvaltilik-sut"),
  item("Gıda", "Zeytin", "1 kavanoz", "Migros", "Mutfak dolabı", "İyi olur", true, D("2027-02-01", "mm/yyyy"), null, "Cam kavanoz: donmasın", "kahvaltilik-sut"),
  item("Gıda", "Kuru kayısı", "500 g", "Migros", "Kiler dolabı", "İyi olur", false, null, null, null, "kuru-meyve"),
  item("Gıda", "Ayçiçek yağı", "2 L", "Migros", "Mutfak dolabı", "Önemli", true, "09/2027", null, null, "sivi-yag"),
  item("Gıda", "Bal", "1 kavanoz", "Migros", "Kiler dolabı", "İyi olur", true, "2029", null, null, "seker-bal"),
  item("Gıda", "Toz şeker", "2 kg", "Migros", "Mutfak dolabı", "İyi olur", true, null, null, null, "seker-bal"),
  item("Gıda", "Tuz", "1 paket", "Migros", "Mutfak dolabı", "İyi olur", true, null, null, null, "tuz"),
  item("Gıda", "Çay ve kahve", "1 paket", "Migros", "Mutfak dolabı", "İyi olur", false, null, null, null, "new"),
  item("Gıda", "Konserve mısır", "4 adet", "Migros", "Kiler dolabı", "İyi olur", false, null, null, null, "new"),
  empty,
  heading("👶 BEBEK"),
  item("Bebek", "Bebek maması (2 numara)", "4 kutu", "Bebek mağazası", "Mutfak üst dolap", "Kritik", true, D("2027-05-31"), "SKT'ye göre", "Kutu gramajı 400 g", "bebek-mamasi"),
  item("Bebek", "Bebek bezi (4 numara)", "98 adet", "Bebek mağazası", "Yatak odası dolabı", "Kritik", true, null, null, "Beden kontrolü 3 ayda bir", "bebek-bezi"),
  item("Bebek", "Bebek ıslak mendili", "3 paket", "Bebek mağazası", "Yatak odası dolabı", "Kritik", true, null, null, null, "bebek-islak-mendil"),
  item("Bebek", "Uyku tulumu 2,5 TOG", "2 adet", "Bebek mağazası", "Yatak odası dolabı", "Önemli", true, null, "3 ayda bir", "Bedenini kontrol et", "bebek-uyku-tulumu-25"),
  item("Bebek", "Uyku tulumu 3,5 TOG", "1 adet", "Bebek mağazası", "Yatak odası dolabı", "Önemli", false, null, "3 ayda bir", null, "bebek-uyku-tulumu-35"),
  item("Bebek", "Oda termometresi", "1 adet", "Bebek mağazası", "Bebek odası", "Önemli", true, null, null, null, "oda-termometresi"),
  item("Bebek", "Pişik kremi", "2 adet", "Eczane", "Banyo dolabı", "Önemli", true, "11/2027", null, null, "pisik-kremi"),
  item("Bebek", "Yedek biberon ve emzik", "2 adet", "Bebek mağazası", "Mutfak üst dolap", "İyi olur", "x", null, null, null, "biberon-seti"),
  item("Bebek", "Kavanoz mama (meyve püresi)", "6 adet", "Bebek mağazası", "Mutfak üst dolap", "Doktora sor", false, null, null, "Doktor onayından sonra", "ek-gida-kavanoz"),
  item("Bebek", "Bebek şampuanı", "1 adet", "Bebek mağazası", "Banyo dolabı", "İyi olur", true, null, null, null, "new"),
  empty,
  heading("🧼 HİJYEN"),
  item("Hijyen", "Tuvalet kağıdı", "13 rulo", "Migros", "Banyo dolabı", "Önemli", true, null, null, null, "tuvalet-kagidi"),
  item("Hijyen", "Islak mendil", "4 paket", "Migros", "Banyo dolabı", "Önemli", true, null, null, null, "islak-mendil"),
  item("Hijyen", "Kedi kumu (topaklaşan)", "10,5 kg", "Migros", "Balkon", "Önemli", false, null, null, "Su kesintisinde tuvalet için", "kedi-kumu"),
  item("Hijyen", "Kalın çöp poşeti", "2 paket", "Migros", "Mutfak dolabı", "Önemli", true, null, null, null, "cop-poseti"),
  item("Hijyen", "Kolonya / el dezenfektanı", "2 şişe", "Migros", "Antre dolabı", "Önemli", true, "2028", null, "Yaz: güneşten uzak", "el-dezenfektani"),
  item("Hijyen", "Hijyenik ped", "2 paket", "Migros", "Banyo dolabı", "Önemli", true, null, null, null, "hijyenik-ped"),
  item("Hijyen", "Sabun", "2 adet", "Migros", "Banyo dolabı", "İyi olur", true, null, null, null, "sabun"),
  item("Hijyen", "Diş fırçası + macun", "3 set", "Migros", "Banyo dolabı", "İyi olur", false, null, null, null, "dis-fircasi-macun"),
  item("Hijyen", "Tek kullanımlık eldiven", "1 kutu", "Eczane", "Mutfak dolabı", "İyi olur", false, null, null, null, "tek-kullanimlik-eldiven"),
  item("Hijyen", "Kağıt tabak bardak", "1 paket", "Migros", "Mutfak dolabı", "İyi olur", true, null, null, null, "kagit-tabak-bardak"),
  item("Hijyen", "Bulaşık deterjanı", "1 şişe", "Migros", "Mutfak dolabı", "İyi olur", true, null, null, null, "new"),
  item("Hijyen", null, "1 paket", null, null, "İyi olur", false, null, null, null, "skip"),
  empty,
  heading("⛑️ SAĞLIK"),
  item("Sağlık", "İlk yardım çantası", "1 adet", "Eczane", "Antre dolabı", "Kritik", true, D("2028-01-31"), "Yılda bir", "İçindekileri yılda bir kontrol et", "ilk-yardim-cantasi"),
  item("Sağlık", "Ateş düşürücü (çocuk şurubu)", "1 kutu", "Eczane", "İlaç dolabı", "Doktora sor", true, "07/2027", "SKT'ye göre", "Doz için doktora danış", "ates-dusurucu"),
  item("Sağlık", "Ateş ölçer", "1 adet", "Eczane", "İlaç dolabı", "Önemli", true, null, "6 ayda bir", "Pilini kontrol et", "ates-olcer"),
  item("Sağlık", "FFP2 maske", "10 adet", "Eczane", "Antre dolabı", "Önemli", true, "2029", null, null, "ffp2-maske"),
  item("Sağlık", "Düzenli ilaç yedeği", "1 kutu", "Eczane", "İlaç dolabı", "Doktora sor", false, null, null, "Doktorla konuşulacak", "duzenli-ilac-yedegi"),
  item("Sağlık", "Serum fizyolojik", "20 adet", "Eczane", "İlaç dolabı", "İyi olur", true, "kutuda yazıyor", null, null, "new"),
  item("Sağlık", "Elektrolit tozu (ORS)", "5 paket", "Eczane", "İlaç dolabı", "İyi olur", false, null, null, "İshal durumunda", "new"),
  empty,
  heading("🔥 PİŞİRME"),
  item("Pişirme", "Kamp ocağı (tek gözlü)", "1 adet", "Bauhaus", "Merdiven altı", "Kritik", true, null, "Yılda bir", "Valf tipi kartuşla aynı olmalı", "kamp-ocagi"),
  item("Pişirme", "Gaz kartuşu", "11 adet", "Bauhaus", SEASONAL, "Kritik", true, "2029", "Yılda bir", "Balkonda bırakma", "kamp-ocagi-kartus"),
  item("Pişirme", "Çakmak", "3 adet", "Migros", "Mutfak çekmecesi", "Önemli", true, null, null, null, "cakmak"),
  item("Pişirme", "Kibrit", "2 kutu", "Migros", "Mutfak çekmecesi", "Önemli", true, null, null, null, "kibrit"),
  item("Pişirme", "Konserve açacağı", "1 adet", "Bauhaus", "Mutfak çekmecesi", "Kritik", true, null, null, null, "konserve-acacagi"),
  item("Pişirme", "Alüminyum folyo", "1 rulo", "Migros", "Mutfak çekmecesi", "İyi olur", false, null, null, null, "new"),
  empty,
  heading("🌡️ ISINMA"),
  item("Isınma", "CO dedektörü (karbonmonoksit)", "1 adet", "Bauhaus", "Yatak odası", "Kritik", true, D("2031-12-31"), "Ayda bir", "Test düğmesine bas", "co-dedektoru"),
  item("Isınma", "Battaniye", "4 adet", "Diğer", "Yatak odası dolabı", "Kritik", true, null, null, null, "battaniye-uyku-tulumu"),
  item("Isınma", "Termal içlik", "Kişi başı bir takım", "Diğer", "Yatak odası dolabı", "Önemli", false, null, null, null, "termal-iclik"),
  item("Isınma", "Yün çorap ve bere", "3 takım", "Diğer", "Yatak odası dolabı", "Önemli", true, null, null, null, "yun-corap-bere"),
  item("Isınma", "Termal battaniye (folyo)", "3 adet", "Hepsiburada", "Acil çanta", "Önemli", true, null, null, null, "termal-battaniye"),
  item("Isınma", "Sıcak su torbası", "2 adet", "Eczane", "Yatak odası dolabı", "İyi olur", true, null, null, null, "termofor"),
  empty,
  heading("🔋 ENERJİ"),
  item("Enerji", "Powerbank 20.000 mAh", "2 x 20.000 mAh", "Hepsiburada", "Çalışma odası", "Kritik", true, null, "3 ayda bir", "Her 3 ayda bir şarj et", "powerbank"),
  item("Enerji", "Kafa lambası", "3 adet", "Bauhaus", "Antre dolabı", "Kritik", true, null, "6 ayda bir", "Pilleri ayrı sakla", "kafa-lambasi"),
  item("Enerji", "El feneri", "2 adet", "Bauhaus", "Antre dolabı", "Önemli", true, null, "6 ayda bir", null, "alan-lambasi"),
  item("Enerji", "Pil AA", "24 adet", "Migros", "Çalışma odası", "Kritik", true, "2031", "6 ayda bir", null, "pil-aa"),
  item("Enerji", "AAA pil", "12 adet", "Migros", "Çalışma odası", "Kritik", true, "2030", "6 ayda bir", null, "pil-aaa"),
  item("Enerji", "Araç şarj cihazı", "1 adet", "Hepsiburada", "Araba", "Önemli", true, null, null, null, "arac-sarj-cihazi"),
  item(null, "Yedek şarj kablosu", "2 adet", "Hepsiburada", "Çalışma odası", "İyi olur", true, null, null, null, "sarj-kablosu"),
  item("Enerji", "Mum", "10 adet", "Migros", "Mutfak çekmecesi", "İyi olur", true, null, null, "Yangın riskine dikkat", "new"),
  item("Enerji", "Uzatma kablosu", "1 adet", "Bauhaus", "Çalışma odası", "İyi olur", false, null, null, null, "new"),
  item("Enerji", "Güneş paneli (katlanır)", "1 adet", "Hepsiburada", "Çalışma odası", "İyi olur", false, null, null, null, "gunes-paneli"),
  empty,
  heading("📻 İLETİŞİM"),
  item("İletişim", "Pilli radyo", "1 adet", "Hepsiburada", "Salon", "Önemli", true, null, "6 ayda bir", null, "radyo"),
  item("İletişim", "Düdük", "3 adet", "Bauhaus", "Acil çanta", "Önemli", true, null, null, null, "duduk"),
  item("İletişim", "Önemli telefon numaraları (kağıt)", "1 set", "Diğer", "Acil çanta", "Önemli", "✓", null, "Yılda bir", null, "telefon-listesi"),
  empty,
  heading("💰 PARA & BELGE"),
  item("Para & belge", "Nakit (küçük banknot)", "1 set", "Diğer", "Kasa", "Kritik", true, null, null, null, "nakit-para"),
  item("Para & belge", "Kimlik ve tapu fotokopileri", "1 set", "Diğer", "Acil çanta", "Kritik", true, null, "Yılda bir", null, "belge-kopyalari"),
  item("Para & belge", "Su geçirmez dosya", "2 adet", "Migros", "Acil çanta", "Önemli", true, null, null, null, "su-gecirmez-poset"),
  item(null, "Belgelerin dijital yedeği", "1 adet", "Diğer", "Çalışma odası", "İyi olur", false, null, null, null, "dijital-yedek"),
  empty,
  heading("🧯 GÜVENLİK"),
  item("Güvenlik", "Yangın tüpü (2 kg)", "1 adet", "Bauhaus", "Mutfak", "Kritik", true, D("2028-06-30"), "Yılda bir", "Basınç göstergesine bak", "yangin-sondurucu"),
  item("Güvenlik", "Yangın battaniyesi", "1 adet", "Bauhaus", "Mutfak", "Önemli", false, null, null, null, "yangin-battaniyesi"),
  item("Güvenlik", "Duman dedektörü", "1 adet", "Bauhaus", "Salon tavanı", "Önemli", true, null, "Ayda bir", null, "duman-dedektoru"),
  item("Güvenlik", "İş eldiveni", "2 çift", "Bauhaus", "Acil çanta", "Önemli", true, null, null, null, "is-eldiveni"),
  item("Güvenlik", "Çakı", "1 adet", "Bauhaus", "Acil çanta", "İyi olur", true, null, null, null, "cok-amacli-caki"),
  item("Güvenlik", "Koli bandı", "2 adet", "Bauhaus", "Çalışma odası", "İyi olur", true, null, null, null, "koli-bandi-naylon"),
  item("Güvenlik", "Deprem çantası", "1 adet", "Hepsiburada", "Antre", "Kritik", true, null, "6 ayda bir", "Kapının yanında", "acil-canta"),
  empty,
  heading("✅ YAPILACAKLAR"),
  item("Yapılacak", "Aile buluşma noktası belirle", 1, null, null, "Önemli", true, null, "Yılda bir", null, "gorev-bulusma-plani"),
  item("Yapılacak", "Ana vanaların yerini öğren", 1, null, null, "Önemli", true, null, "Tek sefer", null, "gorev-ana-vanalar"),
  item("Yapılacak", "Dolapları duvara sabitle", 1, null, null, "Önemli", false, null, null, null, "gorev-esya-sabitleme"),
  item("Yapılacak", "Komşularla acil durum planı konuş", 1, null, null, "İyi olur", false, null, null, null, "new"),
  empty,
  { kind: "note", text: "Not: Kalan gün sütunu formülle hesaplanır; SKT'si olmayanlar boş kalır." },
];

/* ------------------------------------------------------------------ */
/* Siparişler                                                          */
/* ------------------------------------------------------------------ */

export interface SampleOrderRow {
  title: string;
  qty: number | string;
  /** Sayı ya da metin ("2.499,80 TL") */
  amount: number | string;
  /** Hesaplamada kullanılan değer */
  amountValue: number;
  listItem: string | null;
  eta: string | null;
  status: string;
  site: string;
  orderNo: string | null;
  orderedOn: string;
}

const o = (
  title: string,
  qty: number | string,
  amount: number | string,
  amountValue: number,
  listItem: string | null,
  eta: string | null,
  status: string,
  site: string,
  orderNo: string | null,
  orderedOn: string,
): SampleOrderRow => ({ title, qty, amount, amountValue, listItem, eta, status, site, orderNo, orderedOn });

export const SAMPLE_ORDER_HEADERS = ["Ürün", "Adet", "Tutar", "Listedeki kalem", "Teslim", "Durum", "Site", "Sipariş no", "Sipariş tarihi"];

export const SAMPLE_ORDERS: SampleOrderRow[] = [
  o("Erikli Su 5 L", 6, 89.7, 89.7, "İçme suyu (damacana)", "2026-11-03", "Teslim alındı", "Migros Sanal Market", "MS-2026-11-0042", "2026-11-02"),
  o("Dardanel Ton Balığı 3x75 g", 3, 149.85, 149.85, "Ton balığı", "2026-11-03", "Teslim alındı", "Migros Sanal Market", "MS-2026-11-0042", "2026-11-02"),
  o("Tamek Etli Fasulye 400 g", 6, 239.4, 239.4, "Etli fasulye konservesi", "2026-11-03", "Geldi", "Migros Sanal Market", "MS-2026-11-0042", "2026-11-02"),
  o("Anker PowerCore 20000 mAh", 2, "2.499,80 TL", 2499.8, "Powerbank 20.000 mAh", "2026-11-24", "Kargoda", "Hepsiburada", "HB-7741029", "2026-11-20"),
  o("Petzl Tikkina Kafa Lambası", 3, 2397, 2397, "Kafa lambası", "2026-11-24", "Kargoda", "Hepsiburada", "HB-7741029", "2026-11-20"),
  o("Duracell AA 24'lü", 1, 649.9, 649.9, "Pil AA", "2026-11-24", "Kargoda", "Hepsiburada", "HB-7741029", "2026-11-20"),
  o("Duracell AAA 12'li", 1, 349.9, 349.9, "AAA pil", null, "İptal", "Hepsiburada", "HB-7741029", "2026-11-20"),
  o("Campingaz CV 470 Kartuş", "6 adet", 1194, 1194, "Gaz kartuşu", "2026-12-12", "Verildi", "Bauhaus", "BH-559102", "2026-12-01"),
  o("ABC Yangın Söndürücü 2 kg", 1, 899, 899, "Yangın tüpü (2 kg)", "2026-12-12", "Verildi", "Bauhaus", "BH-559102", "2026-12-01"),
  o("Yangın Battaniyesi 120x120", 1, 449, 449, null, "2026-12-12", "Verildi", "Bauhaus", "BH-559102", "2026-12-01"),
  o("FFP2 Maske 10'lu", 1, 120, 120, "FFP2 maske", "2026-11-25", "Teslim alındı", "Eczane", null, "2026-11-25"),
  o("Çocuk ateş düşürücü şurup", 1, "85,50", 85.5, "Ateş düşürücü (çocuk şurubu)", "2026-11-25", "Teslim alındı", "Eczane", null, "2026-11-25"),
  o("Pişik kremi", 1, 210, 210, null, "2026-11-25", "Teslim alındı", "Eczane", null, "2026-11-25"),
];

/** Siparişler sayfasındaki tutarların toplamı */
export const SAMPLE_ORDERS_TOTAL = Math.round(SAMPLE_ORDERS.reduce((s, r) => s + r.amountValue, 0) * 100) / 100;

/* ------------------------------------------------------------------ */
/* Çalışma kitabı                                                      */
/* ------------------------------------------------------------------ */

const utc = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((utc(toIso).getTime() - utc(fromIso).getTime()) / 86_400_000);
}

/** Liste sayfasında her örnek satırın gerçek satır numarası (başlık 4. satırda, veri 5'ten başlar). */
export function sampleListRowNumbers(): { row: SampleListRow; rowNumber: number }[] {
  return SAMPLE_LIST.map((row, i) => ({ row, rowNumber: 5 + i }));
}

export async function buildSampleWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Google Sheets";
  wb.created = utc("2026-12-01");
  wb.modified = utc("2026-12-01");

  const ws = wb.addWorksheet("Liste", { views: [{ state: "frozen", ySplit: 4 }] });
  SAMPLE_TITLE_ROWS.forEach((t, i) => {
    const r = i + 1;
    ws.getCell(r, 1).value = t;
    ws.mergeCells(r, 1, r, SAMPLE_HEADERS.length);
  });
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  const header = ws.getRow(4);
  header.values = SAMPLE_HEADERS;
  header.font = { bold: true };

  for (const { row, rowNumber } of sampleListRowNumbers()) {
    const r = ws.getRow(rowNumber);
    if (row.kind === "empty") continue;
    if (row.kind === "heading" || row.kind === "note") {
      r.getCell(1).value = row.text;
      r.getCell(1).font = { bold: row.kind === "heading", italic: row.kind === "note" };
      ws.mergeCells(rowNumber, 1, rowNumber, SAMPLE_HEADERS.length);
      continue;
    }
    const set = (col: number, v: ExcelJS.CellValue) => {
      if (v !== null && v !== undefined && v !== "") r.getCell(col).value = v;
    };
    set(1, row.cat);
    set(2, row.name);
    set(3, row.qty);
    set(4, row.src);
    set(5, row.store);
    set(6, row.pri);
    // Google Sheets onay kutusu: her satırda TRUE/FALSE
    r.getCell(7).value = row.done ?? false;
    if (row.skt && typeof row.skt === "object") {
      const c = r.getCell(8);
      c.value = utc(row.skt.date);
      c.numFmt = row.skt.fmt ?? "dd.mm.yyyy";
      r.getCell(9).value = { formula: `IF(H${rowNumber}="","",H${rowNumber}-TODAY())`, result: daysBetween(SAMPLE_TODAY, row.skt.date) };
    } else if (row.skt !== null) {
      set(8, row.skt);
    }
    set(10, row.check);
    set(11, row.note);
  }
  [16, 34, 18, 16, 30, 12, 8, 12, 10, 14, 34].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const so = wb.addWorksheet("Siparişler");
  so.getCell(1, 1).value = "Verilen siparişler";
  so.getCell(1, 1).font = { bold: true };
  const oh = so.getRow(2);
  oh.values = SAMPLE_ORDER_HEADERS;
  oh.font = { bold: true };
  SAMPLE_ORDERS.forEach((r, i) => {
    const row = so.getRow(3 + i);
    row.getCell(1).value = r.title;
    row.getCell(2).value = r.qty;
    row.getCell(3).value = r.amount;
    if (typeof r.amount === "number") row.getCell(3).numFmt = "#,##0.00 [$₺-41F]";
    if (r.listItem) row.getCell(4).value = r.listItem;
    if (r.eta) {
      row.getCell(5).value = utc(r.eta);
      row.getCell(5).numFmt = "dd.mm.yyyy";
    }
    row.getCell(6).value = r.status;
    row.getCell(7).value = r.site;
    if (r.orderNo) row.getCell(8).value = r.orderNo;
    // Sipariş tarihi: çoğu tarih hücresi, biri metin
    row.getCell(9).value = i === 10 ? "25.11.2026" : utc(r.orderedOn);
    if (i !== 10) row.getCell(9).numFmt = "dd.mm.yyyy";
  });
  const totalRow = so.getRow(3 + SAMPLE_ORDERS.length + 1);
  totalRow.getCell(1).value = "Toplam";
  totalRow.getCell(3).value = { formula: `SUM(C3:C${2 + SAMPLE_ORDERS.length})`, result: SAMPLE_ORDERS_TOTAL };
  totalRow.font = { bold: true };

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

export const SAMPLE_PATH = path.resolve(__dirname, "kiler-ornek.xlsx");

if (process.argv[1]?.endsWith("make-sample-sheet.ts")) {
  buildSampleWorkbook()
    .then((buf) => {
      writeFileSync(SAMPLE_PATH, buf);
      console.log(`Yazıldı: ${SAMPLE_PATH} (${buf.length} bayt)`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
