/**
 * Genel aramada çıkan uygulama sayfaları (lib/services/search.ts). `words`: sayfayı anlatan, kullanıcının
 * yazabileceği sözcükler (Türkçe karakterler fark etmez).
 */
export interface SearchPage {
  title: string;
  href: string;
  detail: string;
  words: string;
}

export const SEARCH_PAGES: readonly SearchPage[] = [
  { title: "Pano", href: "/pano", detail: "Hazırlık skoru ve özet", words: "pano özet skor hazırlık ana sayfa" },
  { title: "Envanter", href: "/envanter", detail: "Evdeki stok ve son tarihler", words: "envanter stok ürün son kullanma tarih" },
  { title: "Elle ürün ekle", href: "/envanter/yeni", detail: "Stoğa yeni ürün; ürün bağlantısından da doldurulur", words: "ekle yeni ürün elle lot bağlantı link url market" },
  { title: "Fişten toplu ekle", href: "/envanter/fis", detail: "Fiş fotoğrafından ya da PDF faturadan", words: "fiş market fatura pdf e-arşiv toplu fotoğraf" },
  { title: "Nottan güncelle", href: "/envanter/metin", detail: "Yapıştırdığınız listeden miktar ve son tarihler", words: "not metin yapıştır liste toplu güncelle skt tarih sayım" },
  { title: "Tur modu", href: "/tur", detail: "Raf raf dolaşıp tarihleri girin", words: "tur qr barkod tarih gir dolaş" },
  { title: "Alışveriş listesi", href: "/liste", detail: "Alınacaklar, mağazaya göre", words: "liste alışveriş market alınacak" },
  { title: "Siparişler", href: "/siparisler", detail: "Verilen siparişler ve teslim günü", words: "sipariş kargo teslim online" },
  { title: "Stoktan düş", href: "/tuket", detail: "Kullandığınız ürünü azaltın", words: "tüket düş kullandım bitti azalt" },
  { title: "Plan ve öneriler", href: "/plan", detail: "Hedefler, eksikler, senaryo", words: "plan hedef öneri senaryo eksik gün" },
  { title: "Bütçeyle tamamlama", href: "/plan/butce", detail: "Eksikleri aylık bütçeye yayın", words: "bütçe harcama para fiyat ay" },
  { title: "Kesinti modu", href: "/kesinti", detail: "Elektrik, su, doğalgaz kesintisi ya da deprem anında", words: "kesinti elektrik su doğalgaz deprem tahliye acil" },
  { title: "Aile acil durum kartı", href: "/aile-karti", detail: "Buluşma noktası, iletişim, vana yerleri", words: "aile kart buluşma toplanma vana sigorta telefon iletişim" },
  { title: "Aile tatbikatı", href: "/tatbikat", detail: "Adım adım deprem provası", words: "tatbikat deprem prova çök kapan tutun" },
  { title: "Deprem sonrası", href: "/deprem", detail: "Herkes iyi mi, gaz ve su kontrolü, artçılara hazırlık", words: "deprem sarsıntı artçı iyiyim güvende afad" },
  { title: "Son hareketler", href: "/hareketler", detail: "Kim neyi ekledi, tüketti, taşıdı", words: "hareket geçmiş kim ekledi tüketti taşıdı kayıt" },
  { title: "Bu hafta ne pişirsek?", href: "/tarifler", detail: "Tarihi yaklaşan ürünlerle tarifler", words: "tarif yemek pişir" },
  { title: "Uyarılar", href: "/uyarilar", detail: "Tüm açık uyarılar", words: "uyarı bildirim" },
  { title: "Ayarlar", href: "/ayarlar", detail: "Hane, kişiler, konumlar, bildirimler", words: "ayar" },
  { title: "Hane bilgileri", href: "/ayarlar/hane", detail: "Ev, kat, ısınma, pişirme", words: "hane ev kat ısınma pişirme ocak balkon" },
  { title: "Kişiler ve evcil hayvanlar", href: "/ayarlar/kisiler", detail: "Yaş, ihtiyaçlar", words: "kişi bebek çocuk yetişkin evcil kedi köpek" },
  { title: "Konumlar ve QR etiketleri", href: "/ayarlar/konumlar", detail: "Dolaplar ve etiket yazdırma", words: "konum qr etiket dolap yazdır" },
  { title: "Bildirimler", href: "/ayarlar/bildirimler", detail: "E-posta ve telefon bildirimleri", words: "bildirim e-posta eposta push telefon" },
  { title: "Üyeler ve davet", href: "/ayarlar/uyeler", detail: "Haneyi paylaşın", words: "üye davet paylaş aile" },
  { title: "İçe / dışa aktarma", href: "/ayarlar/aktar", detail: "Excel ile içe aktar, verinizi indirin", words: "içe aktar dışa tablo excel csv indir yedek" },
  { title: "Takvim bağlantısı", href: "/ayarlar/takvim", detail: "Son tarihler telefon takviminizde", words: "takvim ics" },
  { title: "Pilli cihazlar", href: "/ayarlar/cihazlar", detail: "El feneri, radyo, powerbank", words: "cihaz pil fener radyo powerbank" },
  { title: "Döner kiler", href: "/ayarlar/donen-kiler", detail: "Aylık yenileme otomatik pilotu", words: "döner rotasyon yenile otomatik" },
  { title: "Katsayılar", href: "/ayarlar/katsayilar", detail: "Su, kalori ve diğer varsayımlar", words: "katsayı su kalori miktar" },
  { title: "Hesap ve gizlilik", href: "/ayarlar/hesap", detail: "Oturumlar, hesabı silme", words: "hesap gizlilik sil çıkış oturum kvkk" },
];
