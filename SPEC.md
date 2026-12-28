# Kiler — Ev Acil Durum Stoğu, SKT ve Hazırlık Takibi

> **Çalışma adı.** Hane profiline göre acil durum stoğu öneren, evdeki stoğu son tüketim tarihleriyle birlikte takip eden, eksikler, yaklaşan tarihler ve mevsim geçişleri için e-posta gönderen, mobil öncelikli bir web uygulaması (PWA).
>
> Bu doküman repo kökünde `SPEC.md` olarak durması için yazıldı. Geliştirme bu dokümana göre aşama aşama yapılır (bkz. [17. Yol haritası](#17-yol-haritası)).

---

## İçindekiler

0. [Özet](#0-özet)
1. [Problem ve hedefler](#1-problem-ve-hedefler)
2. [Kapsam](#2-kapsam)
3. [Kavramlar ve sözlük](#3-kavramlar-ve-sözlük)
4. [Kullanıcı senaryoları](#4-kullanıcı-senaryoları)
5. [Özellikler](#5-özellikler)
6. [Öneri motoru: varsayılanlar ve formüller](#6-öneri-motoru-varsayılanlar-ve-formüller)
7. [Uyarı kuralları ve e-posta](#7-uyarı-kuralları-ve-e-posta)
8. [Mevsim döngüsü ve saklama kuralları](#8-mevsim-döngüsü-ve-saklama-kuralları)
9. [Veri modeli](#9-veri-modeli)
10. [Mimari ve teknoloji](#10-mimari-ve-teknoloji)
11. [Ekranlar](#11-ekranlar)
12. [Sunucu işlemleri ve API](#12-sunucu-işlemleri-ve-api)
13. [Repo yapısı](#13-repo-yapısı)
14. [Kurulum ve ortam değişkenleri](#14-kurulum-ve-ortam-değişkenleri)
15. [Testler ve kabul kriterleri](#15-testler-ve-kabul-kriterleri)
16. [Güvenlik, gizlilik ve sorumluluk reddi](#16-güvenlik-gizlilik-ve-sorumluluk-reddi)
17. [Yol haritası](#17-yol-haritası)
18. [Açık kararlar](#18-açık-kararlar)
19. [Kaynaklar](#19-kaynaklar)

---

## 0. Özet

- **Hane profili:** Kişiler (doğum tarihi, cinsiyet, bebek/çocuk/yetişkin/yaşlı, emzirme, hamilelik), evcil hayvanlar ve ev özellikleri (kat, hidrofor, ısınma, pişirme, balkon, araç).
- **Senaryo ve süre:** 3 gün, 1 hafta, 2 hafta, 1 ay, 3 ay, 1 yıl ya da özel süre. Elektrik, su, doğalgaz ve iletişim kesintisi; evden çıkış (72 saatlik çanta).
- **Öneri motoru:** Kişi başı günlük ihtiyaçlardan hedef stok çıkarır. Her hedefin yanında "neden bu kadar?" açıklaması vardır. Tüm katsayılar ayarlanabilir.
- **Envanter:** Katalog kalemi → ürün (marka, barkod) → lot (her partinin kendi miktarı, tarihi ve konumu). Mevcut Google Sheets / Excel tablosu içe aktarılır, aynı biçimde dışa aktarılır.
- **Tur modu:** Evde dolaşırken dolaba yapıştırılmış QR etiketini okut, o dolaptakileri gör, barkod okutup tarihleri ay/yıl olarak gir. İnternet olmasa da çalışır.
- **Uyarılar:** Tarihi yaklaşan ve geçen ürünler, kritik eksikler, bakım zamanı (pil, powerbank, yangın tüpü, CO dedektörü), mevsim geçişi (donma ve sıcak), bebeğin yaş eşikleri, sipariş teslim günü. Kritik olanlar anlık, diğerleri haftalık özet e-postasıyla gelir.

---

## 1. Problem ve hedefler

**Problem.** Ev tipi acil durum stoğu bir kez hazırlanıp unutuluyor. Ürünlerin tarihi geçiyor, pil ve powerbank'ler boşalıyor, balkonda donan konserveler ya da yazın ısınan gaz kartuşları fark edilmiyor. Bebek büyüdükçe ihtiyaçlar (mama numarası, bez bedeni, uyku tulumu) değişiyor ama liste güncellenmiyor. Tablo üzerinde takip mümkün ama telefonda, evde dolaşırken tarih girmek zahmetli.

**Hedefler.**

| # | Hedef | Ölçüt |
|---|---|---|
| H1 | Haneye göre doğru miktarda stok önerisi | Örnek hanede (bkz. [15](#15-testler-ve-kabul-kriterleri)) hedefler elle hesaplanan değerlerle birebir |
| H2 | Tarih girişi hızlı olsun | Tur modunda bir lotun tarihini güncellemek ≤ 3 dokunuş |
| H3 | Hiçbir ürünün tarihi habersiz geçmesin | Tarih girilmiş her lot için en az 14 gün önce e-posta |
| H4 | Mevsim kaynaklı bozulma önlensin | Kış/yaz hazırlık e-postası, yanlış konumdaki hassas ürünleri listeler |
| H5 | Mevcut tablodan kayıpsız geçiş | Liste sayfasındaki tüm satırlar içe aktarılır, eşleşmeyenler raporlanır |

---

## 2. Kapsam

**İlk sürümde var (MVP → v1):**
hane ve kişi profili, senaryo ve süre, öneri motoru, envanter ve lotlar, konumlar, tur modu (QR + barkod + çevrimdışı), eksik ve alışveriş listesi, sipariş kaydı, e-posta uyarıları, mevsim ve yaş kuralları, içe/dışa aktarma, hane paylaşımı.

**Kapsam dışı (şimdilik):**
- Mağaza sitelerine otomatik sepet ekleme ya da sipariş verme. Yalnızca ürün bağlantısı saklanır.
- İlaç dozu, mama tarifi ya da tıbbi öneri. Uygulama ilaçların yalnızca tarihini takip eder (bkz. [16](#16-güvenlik-gizlilik-ve-sorumluluk-reddi)).
- Native iOS/Android uygulaması. PWA olarak yüklenir.
- Çok dilli arayüz. Önce Türkçe; metinler i18n dosyalarında tutulur, İngilizce sonra eklenir.

---

## 3. Kavramlar ve sözlük

| Kavram | Anlamı |
|---|---|
| **Hane** (`household`) | Stoğu paylaşan ev. Birden çok kullanıcı aynı haneye üye olabilir. |
| **Kişi** (`person`) | Hanede yaşayan biri. Kullanıcı hesabı olması gerekmez (bebek gibi). |
| **Plan** (`plan`) | Bir senaryo + süre. Örnek: "Ev — 14 gün", "Acil çanta — 72 saat". Bir hanenin birden çok planı olabilir. |
| **Katalog kalemi** (`catalog_item`) | Genel ihtiyaç: "İçme suyu", "Kafa lambası", "Bebek bezi". Öneri motoru bu seviyede çalışır. |
| **Ürün** (`product`) | Kalemin somut karşılığı: marka, model, gramaj, barkod. Örn. "Damla 5 L". |
| **Lot** (`lot`) | Stoktaki bir parti: miktar, tarih, konum, durum. Aynı üründen farklı tarihli iki koli iki ayrı lottur. |
| **Konum** (`location`) | Saklama yeri: "Merdiven altı", "Mutfak üst dolap", "Kapalı balkon dolabı". İklim özellikleri vardır. |
| **Hedef** (`target`) | Planın bir kalem için önerdiği miktar. |
| **Eksik** | Hedef − geçerli stok. |
| **Kontrol görevi** (`check`) | Tarihten bağımsız bakım: pil testi, powerbank şarjı, yangın tüpü basınç kontrolü. |
| **Uyarı** (`alert`) | Bir kuralın tetiklediği bildirim. Durumu vardır: açık → bildirildi → ertelendi / görüldü → çözüldü. |
| **STT** | Son Tüketim Tarihi. Mikrobiyolojik açıdan kolay bozulan gıdalarda güvenlik sınırı; geçince tüketilmez. |
| **TETT** | Tavsiye Edilen Tüketim Tarihi. Gıdanın kalitesini koruduğu süre; geçmesi her zaman bozulduğu anlamına gelmez. |
| **SKT** | Gıda dışı ürünlerde son kullanma tarihi (ilaç, pil, yangın tüpü, CO sensörü). Arayüzde gündelik dilde tüm tarihlere kısaca "SKT" denir; veri modelinde tür ayrı tutulur. |
| **Hazırlık skoru** | Hedeflerin ağırlıklı karşılanma oranı (Kritik ×3, Önemli ×2, İyi olur ×1). |

---

## 4. Kullanıcı senaryoları

| Kod | Kullanıcı olarak… | …istiyorum ki |
|---|---|---|
| US-01 | Hanemdeki kişileri yaş, cinsiyet, bebek/emzirme bilgisiyle girmek | Öneriler bize göre hesaplansın |
| US-02 | 1 hafta, 2 hafta, 1 ay ya da 1 yıl seçmek | Aynı hane için farklı süreler karşılaştırılabilsin |
| US-03 | Her hedefin neden o kadar olduğunu görmek | Gerekirse katsayıyı değiştirebileyim |
| US-04 | Evde dolaşırken dolabın QR'ını okutup içindekilerin tarihlerini girmek | Masa başına oturmadan stoğu güncelleyeyim |
| US-05 | Barkod okutarak yeni ürün eklemek | Adı, markayı, gramajı elle yazmayayım |
| US-06 | Tarihi yalnızca ay/yıl olarak girmek | Ambalajda gün yazmayan ürünleri de takip edebileyim |
| US-07 | Tarihi 14 gün kalan ürünler için e-posta almak | Tüketip yerine yenisini alayım |
| US-08 | Kritik bir kalem eksikse haber almak | Önce onu tamamlayayım |
| US-09 | Kış gelmeden balkondaki donmaya hassas ürünler için uyarı almak | Konserveler ve cam kavanozlar bozulmasın |
| US-10 | Bebek 6 ve 12 aylık olunca hedeflerin güncellenmesini | Mama, bez, uyku tulumu bedenini kaçırmayayım |
| US-11 | Mevcut Google Sheets tablomu içe aktarmak | Sıfırdan girmeyeyim |
| US-12 | Eşimle aynı haneyi paylaşmak | İkimiz de güncelleyebilelim, ikimiz de uyarı alalım |
| US-13 | Verdiğim siparişleri kaydetmek, teslim günü hatırlatma almak | Ürün gelince tarihlerini girip stoğa alayım |
| US-14 | Mağazaya göre gruplanmış eksik listesi görmek | Alışverişi tek seferde yapayım |

---

## 5. Özellikler

### 5.1 Hane ve kişi profili

**Kişi alanları**

| Alan | Zorunlu | Not |
|---|---|---|
| Takma ad | evet | Gerçek ad gerekmez ("Yetişkin A", "Bebek"). |
| Doğum tarihi | evet | Bebekler için gün; diğerleri için yıl/ay yeterli. Yaş her gün yeniden hesaplanır. |
| Cinsiyet | hayır | Kadın / erkek / belirtilmedi. Belirtilmezse kalori için iki değerin ortalaması alınır. |
| Hareket düzeyi | hayır | Varsayılan "hareketsiz" (kesintide evde kalınır). |
| Hamilelik | hayır | Trimester ya da tahmini doğum tarihi → ek kalori. |
| Emzirme | hayır | Bebeğe bağlanır; bebeğin yaşına göre ek kalori ve su. |
| Bebek beslenmesi | bebekse | Anne sütü / mama / karışık. Mama ise günlük ml (etiketten, kullanıcı girer). |
| Bez kullanıyor | 0–4 yaş | Tuvalet eğitimi tamamlanınca kapanır. |
| Beslenme notu | hayır | Vejetaryen, alerji vb. Öneri motoru protein kalemlerinde alternatif seçer. |
| Düzenli ilaç | hayır | Yalnızca "var/yok" ve "yedek planı doktorla konuşuldu mu?" Doz tutulmaz. |

**Evcil hayvan:** tür, kilo, günlük mama (g) ve su (L), kullanıcı girer.

**Ev özellikleri:** kat (zemin/ara/üst), hidrofor var mı (elektrik gidince su kesilir mi), ısınma (kombi / merkezi kazan / elektrikli / soba), pişirme (doğalgaz / elektrikli / indüksiyon), balkon (yok / açık / kapalı), araç var mı (şarj kaynağı), konum (ülke, il, isteğe bağlı ilçe; risk düzeyi ve hava durumu için, açık adres sorulmaz).

### 5.2 Senaryo ve süre (plan)

- **Riskler:** plan, hanenin yerine ve seçtiği risklere göre süre, kesinti ve ürün önerir ([5.23](#523-konuma-ve-riske-göre-plan)). Risk seçilmemiş plan aşağıdaki ayarlarla genel hesaplanır.
- **Süre:** 3, 7, 14, 30, 90, 365 gün ya da özel.
- **Kesintiler:** elektrik, su, doğalgaz, iletişim. Ev özelliklerinden varsayılan gelir: hidrofor varsa "elektrik kesintisi → su kesintisi" otomatik işaretlenir; kombi varsa "elektrik kesintisi → ısınma yok".
- **Evden çıkış:** Ayrı bir "Acil çanta — 72 saat" planı üretir. Bu plana ayrılan lotlar ev stoğundan düşülmez ama "çantada" olarak işaretlenir.
- **Mevsim:** otomatik (tarihe göre) ya da "iki mevsim için de hazırla".
- **Uzun süreler:**
  - **Su:** Depolanan su hedefi `min(gün, su_depolama_tavanı)` ile sınırlanır (varsayılan 14 gün). Kalan günler için arıtma kalemleri önerilir (filtre, arıtma tableti, kokusuz çamaşır suyu, kaynatma için ek gaz).
  - **Gıda (30 gün ve üstü):** "Döner kiler" moduna geçer: stok gündelik yemeklerde ilk giren ilk çıkar (FIFO) mantığıyla tüketilir ve yenilenir. 90 ve 365 günde ağırlık temel gıdalara kayar (pirinç, bulgur, mercimek, nohut, yağ, tuz, şeker, bal). Aylık yenileme takvimi ve depolama hacmi uyarısı (litre tahmini) gösterilir.
  - **Enerji (7 gün ve üstü):** Powerbank'ler tek başına yetmez; yeniden şarj kaynağı (araç şarj cihazı, güneş paneli, güç istasyonu) önerilir.

### 5.3 Öneri motoru

Her plan için hedef listesi üretir: `[{ kalem, miktar, birim, öncelik, gerekçe, formül izi }]`. Hesaplar saf fonksiyonlardır; aynı girdi aynı çıktıyı verir ve birim testlerle doğrulanır. Ayrıntılar [6. bölümde](#6-öneri-motoru-varsayılanlar-ve-formüller).

- **Gerekçe metni:** "3 kişi × 14 gün: yetişkin 3 L + yetişkin 3 L + emzirme ek 1 L + bebek 0,5 L = 7,5 L/gün → 105 L".
- **Paket yuvarlama:** Hedef, tercih edilen ürünün paket boyutuna yukarı yuvarlanır (105 L → 21 × 5 L). Ürün seçilmemişse birim miktar gösterilir.
- **Ne almalı:** Kalori hedefli kalemde eksik, somut ürünlerle gösterilir ("10 adet barbunya pilaki 400 g…"; `lib/plan/picks.ts`). Ürünler dayanma süresi ve saklama kolaylığına göre sıralanır (kolaylığın her derecesi yarım yıl sayılır); örnek sepet eksiği ilk dört ürüne kalori olarak eşit dağıtır. Adetler çekmecede değişir, liste ve toplam kalori birlikte güncellenir. Kaloriler market etiketlerinin yaklaşık ortalamasıdır, marka önerilmez; herkes vejetaryense etli ve balıklı ürünler çıkar. Listeye yazılınca kalemin genel satırının yerine geçer (geri alınabilir). Bu satırdan stoğa giren ürün kendi paket kalorisiyle sayılır.
- **Görevler ("Yapılacak"):** Stok değil iştir; satıra dokununca yapıldı işaretlenir, günü yazılır ve geri alınabilir. Yapılan görev planda tamam sayılır, eksik uyarısı kapanır, envantere kayıt açılmaz (`catalog_pref.done_on`). İçe aktarılan tabloda "Tamam" yazan görev envanterdeki kayıtla tamamdır.
- **Kullanıcı düzeltmesi:** Her hedef elle değiştirilebilir; değiştirilen hedef "elle" etiketi alır ve yeniden hesaplamada korunur (isterse sıfırlanır).
- **Öncelik:** Katalogdaki varsayılan (Kritik / Önemli / İyi olur / Doktora sor) + senaryo kuralları. Örnek: ocakta gaz yakılıyorsa CO dedektörü her zaman Kritik.

### 5.4 Envanter ve lot takibi

- **Hiyerarşi:** Katalog kalemi → ürün → lot. Barkodsuz ürünler (ör. "pilli kafa lambası") doğrudan kaleme bağlı lot olabilir.
- **Tarih türü:** `STT` | `TETT` | `SKT` | `kontrol` | `yok`. Varsayılan: gıda → TETT (kullanıcı STT'ye çevirebilir), gıda dışı → SKT.
- **Tarih hassasiyeti:** `gün` | `ay` | `yıl`. "08/2027" girilirse 2027-08-31 saklanır ve "ay" işaretlenir; arayüzde "Ağu 2027" gösterilir.
- **Lot durumu:** `aktif` | `açıldı` (açıldıktan sonra X gün içinde tüket; X kullanıcı girer) | `tüketildi` | `atıldı` | `bağışlandı` | `çantada`.
- **Geçerli stok:** Hedefle karşılaştırırken tarihi plan süresinin sonundan sonra olan lotlar tam sayılır. Plan bitmeden dolacak lotlar ayara göre kısmen ya da hiç sayılmaz (varsayılan: sayılmaz, "yakında dolacak" diye ayrı gösterilir).
- **Sayılmayan kayıt:** Miktarı hedefin birimine çevrilemeyen (10 L kedi kumu ↔ kg) ya da adı plandaki eksik kalemi anlattığı halde başka bir kalemde duran kayıtlar planda "plana sayılmıyor" diye gösterilir; kullanıcı doğru miktarı girer ya da "Bu kaleme say" ile kaydı o kaleme bağlar (geri alınabilir). Kendiliğinden sayılmaz. Yanlış eşleşme "Öneriyi gizle" ile kapatılır; o kayıt o kaleme bütün hanede bir daha önerilmez. Birimi çevrilemeyen kayıt gizlenmez, çünkü eksik hesabını gerçekten bozar. Paketin içinde kaç tane olduğu bilinmeyen sayım birimleri 1'e 1 sayılır (2 paket → 2 kartuş).
- **Toplam miktar:** Adetle ya da paketle girilen kaydın toplam litresi, kilosu, enerjisi (Wh) ve kalorisi satırda ve ürün sayfasında görünür ("6 adet · 54 L"); Envanter'de kategori ve konum başlıkları toplamı verir (içme ve hijyen suyu ayrı, tarihi geçen ve miktarı olanaksız kayıt hariç; `lib/inventory/amounts.ts`). Hesap planla ortaktır. Bir adedin boyu sırayla: ürünün paketi, üründe ya da fişte yazan boy ("6x1,5 L" → 9 L), gıdada yapay zekâ bilgisi ya da ada göre tipik paket, katalog kaleminin paketi (içme suyu 5 L). Yazmayıp tahmin edilen "≈" ile gösterilir. Çöp poşeti gibi tek tek sayılanın hacmi toplanmaz.
- **Bir adedin boyu:** Ürün sayfasındaki "Boyutu gir" boyu ürüne yazar; aynı ürünün bütün kayıtları ve plan yeni boyla hesaplanır. Kalorisi girilmiş gıdada boy ve kalori birlikte "Düzenle"den değişir.
- **Ürün adı:** Marka ürün adının başında zaten yazıyorsa bir kez gösterilir (`lib/inventory/title.ts`); kayıtlı ad değişmez.
- **Gıdanın kalorisi:** Paket kalorisi sırayla şuradan gelir: ürünün kendi kalorisi, yapay zekânın verdiği paket bilgisi, üründe ya da fişte yazan paket boyutu, ada göre tipik paket (`lib/inventory/food-pack.ts`; hazır çorba 65 g, makarna 500 g, çay ve baharat 0 kcal), katalog kaleminin paketi. Yapay zekâ bilgisi: stoktaki her gıda (kaloriyle girilenler dışında) ürün başına bir kez Claude Sonnet 5.6'ya sorulur (`lib/ai/food.ts`): kayıttaki bir birimin gramı ("2 adet" makarnada paket, "100 adet" bisküvide tek bisküvi; üzerinde yazan paketi aşamaz), 100 gramın kalorisi, oda sıcaklığında dayanıp dayanmadığı (dayanmayan stok sayılmaz). Yanıt `food_fact`te saklanır ve çevrimdışı kesinti ekranına da gider. Pano, eksik ürün varsa açılışta arka planda sordurur (`/api/gida-bilgisi`; günlük okuma kotası, hane başına günde en çok 10 istek); yanıt yoksa ad tablosu kullanılır. Tek kayıt 200.000 kcal'i (tartıyla ya da kaloriyle girildiyse 400.000) aşarsa miktarı yanlış sayılır, hesaba katılmaz ve panoda "miktarı yanlış görünüyor" kartında çıkar. "100'lü" paket 100 paket değil 1 pakettir. Panodaki "Kaç gün dayanırız?" en çok kalori sayılan 5 kaydı gösterir.
- **Gıda tek havuzdur:** "Kaç gün dayanırız?" ile plandaki gıda eksikleri aynı kaloriyi sayar (`lib/engine/food-pool.ts`). Bir türün fazlası (ton balığı, planda hedefi olmayan haşlanmış nohut) başka türün eksiğini kapatır; toplam gıda plan süresine yetiyorsa gıdada eksik kalmaz, yetmiyorsa eksikler aynı oranda azalır. Pişirme imkânı yoksa pişirilmesi gereken gıda, sayılan toplamın %15'ini aşarsa yağ ve şeker iki hesapta da sayılmaz. Hedefi elle girilen kalemin eksiğini başka gıda kapatmaz.
- **Aynı ürünün ayrı kayıtları:** Ürünü, birimi, konumu, durumu ve son tarihi aynı olan kayıtlar (tarihi boş kayıt, tarihliye; birden çok tarih varsa en yakınına katılır) Envanter'in üstünde gösterilir; "Birleştir" miktarı ve tutarı en eski kayıtta toplar, diğerleri stoktan çıkar (silinmez), "Geri al" ayırır. Son tarihi ya da kullanıcının notu farklı olanlar ve açılmış paketler birleşmez.
- **Uyarılar stokla güncel kalır:** Pano ve Uyarılar açılırken son değerlendirmeden sonra stok değiştiyse uyarılar yeniden hesaplanır.
- **Plandan stok ekleme:** Plandaki her kalemde (yapılacak işler hariç) "Stok ekle" miktar, son tarih ve konum sorar; acil çanta planında eklenen kayıt çantaya girer.
- **İlk giren ilk çıkar:** "Önce bunu tüket" listesi: tarihi en yakın lotlar, mutfakta gündelik kullanım için.
- **Geçmiş:** Her değişiklik kimin, ne zaman yaptığıyla birlikte kaydedilir.

### 5.5 Tur modu (evde dolaşırken tarih girişi)

Akış:

1. **Tur başlat** → konum seç ya da dolaba yapıştırılmış QR etiketini okut.
2. O konumdaki lotlar büyük kartlarla listelenir: ürün, miktar, tarih, "tarih yok" rozeti.
3. **Tarih girişi:** Önce ay/yıl seçici (çoğu ambalajda gün yazmaz), istenirse gün. "Bu tarihi tüm adetlere uygula" kısayolu. Tarih türü (TETT/STT/SKT) tek dokunuşla değişir.
4. **Miktar:** −/+ düğmeleri; "hepsi tüketildi", "başka yere taşındı" (konum seç), "burada değil".
5. **Yeni ürün:** Barkod okut → önce kendi ürün tablosu, bulunamazsa Open Food Facts'ten ad, marka, gramaj ön doldurulur → katalog kalemiyle eşlenir → miktar ve tarih → kaydedilir. Konum otomatik.
6. **Tur özeti:** Kaç lot doğrulandı, kaç tarih girildi, tarihi eksik kaç lot kaldı.

Gereksinimler:

- **Çevrimdışı:** Hanenin tüm verisi cihazda tutulur (IndexedDB). Değişiklikler kuyruğa alınır, bağlantı gelince senkronlanır. Çakışmada alan bazında son yazan kazanır, çakışma kullanıcıya gösterilir.
- **Tek el kullanımı:** Dokunma alanları en az 48 px, alt kısımda ana düğmeler, karanlık mod.
- **QR etiketleri:** Ayarlar → Konumlar → "Etiket yazdır": A4 PDF, her etikette konum adı ve QR (uygulama adresi + konumun gizli token'ı). Etiket okutulunca giriş yapılmamışsa önce giriş istenir.
- **v2: Etiket fotoğrafından tarih okuma:** Kamera ile ambalajdaki tarihi fotoğrafla → OCR ya da bir görme modeli (ör. Claude vision API) tarihi ve tarih türünü önerir → kullanıcı onaylar. Fotoğraf saklanmaz.

### 5.6 Eksik listesi ve alışveriş listesi

- Eksikler öncelik sırasıyla: önce Kritik.
- **Mağazaya göre gruplama:** Katalogdaki "tercih edilen kaynak" (Migros, Hepsiburada, Eczane, Bauhaus, Su bayii, Bebek mağazası, Diğer). Kullanıcı değiştirebilir.
- Liste hane üyeleriyle paylaşılır; "alındı" işaretlenince isteğe bağlı olarak sipariş ve lot oluşturulur.
- **Alınan kalem:** tik atılınca "Stoğa ekle" düğmeli bildirim çıkar ve satır "Alınanlar"a geçer. Elle yazılmış satır stoğa geçerken katalog kalemi seçilir (adı tek bir kaleme uyuyorsa seçili gelir). Stoğa giren ya da iki haftadır bekleyen satırlar "Geçmiş alışverişler"de güne göre durur (son 200 kalem).
- **Stoğa giren ürün listeden düşer:** ürün eklenince (fotoğraf, barkod, elle ya da sipariş teslimi) aynı katalog kaleminin açık satırı "alındı" olur; elle yazılan satırlar ürünün adıyla eşleştirilir. Eklenen miktar listedekinden azsa satır kalan miktarla açık kalır. Bildirimdeki "Geri al" satırı eski haline getirir. Ürün önerisinden gelen satırlar (§5.3) yalnızca adı uyan ürünle düşer.
- **Listede fazlası var:** Plandan eklenmiş satır, plandaki güncel eksikten fazlaysa Liste'nin üstünde gösterilir; "Listeyi güncelle" miktarı eksiğe indirir, gerekmeyeni çıkarır (geri alınabilir). Elle yazılan ve döner kilerin eklediği satırlara dokunulmaz.
- Ürün bağlantısı saklanabilir; mağaza sepetine otomatik ekleme yapılmaz.

**Satır kaydırma (dokunmatik ekran):** sağa "tamam", sola "çıkar". Her satırda aynı yön aynı anlama gelir, işlem düğmelerden de yapılabilir ve bildirimdeki "Geri al" ile döner (kontroller ve turdaki "Doğru" dışında).

| Yer | Sağa | Sola |
|---|---|---|
| Alışveriş listesi | Alındı (Alınanlar'da: listeye geri al) | Sil |
| Envanter, tarih çizelgesinin uyarıları, "Bugün"deki tarihi geçenler | Tüketildi | Atıldı |
| Uyarılar | Gördüm | 7 gün ertele |
| "Bugün"deki kontroller | Yaptım | – |
| Tur | Doğru | Burada değil |

Ekran kenarından 24 px içinde başlayan dokunuş sayılmaz (iOS geri hareketi). Çoklu seçimde ve izleyicide kaydırma kapalıdır. Ayarlar'daki kişi, konum ve cihazlar kaydırarak silinmez. Ürün sayfasında kaydırma işlem yapmaz, sayfa çevirir ([5.17](#517-son-hareketler-ve-toplu-işlem)).

### 5.7 Siparişler

- **Sipariş:** site, sipariş no, tarih, tahmini teslim, durum. **Satır:** ürün, adet, tutar, karşıladığı katalog kalemi.
- **Teslim alma:** satır teslim alınınca miktar, tarih ve konum sorulur ve lot oluşur. Elle yazılmış satırda katalog kalemi seçilir (adı tek bir kaleme uyuyorsa seçili gelir) ve satır o kaleme bağlanır; envanterde karşılığı yoksa stoğa eklenmeden teslim alınır. Sipariş alışveriş listesinden verildiyse listedeki satır da stoğa girmiş sayılır; ürün listeden stoğa eklenirse bekleyen sipariş satırı teslim alınmış olur.
- **Teslim günü uyarısı:** "Sipariş geldi mi? Tarihleri gir." → satırlar tur modunda lota dönüştürülür.
- Mevcut tablodaki "Siparişler" sayfası içe aktarılabilir.

### 5.8 Uyarılar ve e-posta

Kurallar, eşikler ve e-posta biçimi [7. bölümde](#7-uyarı-kuralları-ve-e-posta).

### 5.9 Mevsim döngüsü

Konumların iklim özellikleri ve ürünlerin hassasiyetleriyle çalışır. Ayrıntılar [8. bölümde](#8-mevsim-döngüsü-ve-saklama-kuralları).

### 5.10 Yaş kilometre taşları

Her gün kişilerin yaşı yeniden hesaplanır; bir eşik geçilince hedefler yeniden üretilir ve "hedefleriniz değişti" bildirimi gider.

| Eşik | Ne değişir | Bildirim örneği |
|---|---|---|
| Bebek 4–6 ay | Ek gıda kalemleri (kavanoz mama, tahıl maması) "doktorla konuşun" notuyla görünür | "Ek gıdaya geçiş yaklaşıyor. Doktorunuz onaylarsa ek gıda kalemleri listeye eklensin mi?" |
| Bebek 6 ay | Su ihtiyacı başlar (az miktar), günlük bez sayısı düşer | "Bebeğin günlük bez varsayımı 8'den 7'ye indi; hedef 112 → 98." |
| Bebek 12 ay | Mama numarası / devam sütü kontrolü, UHT süt hedefi | "Stoktaki mamanın numarası bebeğin yaşına uyuyor mu? Etiketi kontrol edin." |
| Her 3 ayda bir (0–3 yaş) | Bez bedeni, uyku tulumu bedeni | "Stoktaki bezler hâlâ doğru bedende mi?" |
| Tuvalet eğitimi tamam | Bez hedefi 0, ıslak mendil azalır | — |
| 2 yaş | Kişi bebek modülünden çıkar, kalori tablosuna girer | — |
| Çocuk 4, 9, 14, 19 yaş; yetişkin 60 yaş | Kalori bandı değişir | — |

### 5.11 İçe ve dışa aktarma

**Mevcut tablodan içe aktarma** (Google Sheets'ten indirilen `.xlsx` ya da `.csv`). "Liste" sayfasında başlık 4. satırdadır; sütun eşlemesi:

| Tablo sütunu | Uygulama alanı | Not |
|---|---|---|
| Kategori | `catalog_item.category` | Su, Gıda, Bebek, Hijyen, Sağlık, Pişirme, Isınma, Enerji, İletişim, Para & belge, Güvenlik, Yapılacak |
| Ürün | `catalog_item.name` | Mevcut katalogla bulanık eşleşme; eşleşmeyen yeni kalem olur |
| Miktar (14 gün) | `target.override` + `note` | "6 adet (≈114 L)" gibi metinden sayı ve birim çıkarılır; çıkarılamazsa not olarak kalır |
| Nereden | `preferred_source` | |
| Nerede saklanır | `storage_hint` | "Yaz: balkon · Kış: merdiven altı" mevsimsel ipucuna çevrilir |
| Öncelik | `priority` | Kritik / Önemli / İyi olur / Doktora sor |
| Tamam | lot var mı | İşaretli ve lot yoksa, miktarı "kontrol et" görevli bir yer tutucu lot oluşur |
| SKT | `lot.expires_on` | Tür: gıda → TETT, diğer → SKT (içe aktarma ekranında toplu değiştirilebilir) |
| Kalan gün | — | Hesaplanır, içe alınmaz |
| Kontrol | `check.interval_days` | "3 ayda bir" → 90, "6 ayda bir" → 180, "Yılda bir" → 365, "SKT'ye göre" / "Tek sefer" → yok |
| Not | `catalog_item.note` | |

"Siparişler" sayfası da içe alınır (ürün, adet, tutar, listedeki kalem, teslim, durum, site, sipariş no, sipariş tarihi).

Akış: dosya yükle → önizleme ve eşleme ekranı (kuru çalıştırma) → onay → içe aktarma raporu (eklenen, eşleşen, atlanan satırlar).

**Dışa aktarma:** `.xlsx` (Liste + Lotlar + Siparişler sayfaları) ve `.csv`. Liste sayfası aynı sütun düzeninde olur; tablo yedeği olarak da kullanılabilir.

### 5.12 Paylaşım ve roller

- Roller: `sahip`, `düzenleyici`, `izleyici`.
- E-postayla davet; davet bağlantısı 7 gün geçerli.
- Bildirim ayarları kişiseldir: her üye kendi e-posta tercihlerini seçer.

### 5.13 Pano ve hazırlık skoru

- **Hazırlık skoru:** `Σ(ağırlık × min(1, mevcut/hedef)) / Σ ağırlık`; ağırlıklar Kritik 3, Önemli 2, İyi olur 1. Ayrıca yalnızca Kritik kalemler için ayrı yüzde.
- **Bu hafta:** Tarihi 30 gün içinde dolacaklar, zamanı gelen kontroller, kritik eksikler, mevsim kartı.
- **Tarih çizelgesi:** Tarihli lotlar ortak bir zaman ekseninde; altında tüketmeye başlanacaklar ve sıradakiler (§5.21).
- **Harcama:** Sipariş tutarlarının toplamı, kategoriye göre.
- **Tablet ve masaüstü yerleşimi (768 px ve üstü):** kartlar satır satır hizalı iki sütundur (1280 px'e kadar eşit, sonra 7:5); aynı satırdaki kartlar aynı yerde başlar ve biter. Çizelge ile "Sıradakiler" ayrı kartlara bölünür. "Kritik eksik" kartının yerini, çizelgede ve "Sıradakiler"de kaç satır görüneceğini içeriğe göre `lib/dashboard/pano-layout.ts` seçer; telefonda görünenden az satır gösterilmez. Bir liste açılınca yanındaki kart esnemez. "Daha fazlası" aynı iki sütunda kutulardır.
- **İlk adımlar:** Yeni hanede panonun en üstünde altı adımlık kart (ilerleme çubuğuyla): stoğu girin, eksikleri alışveriş listesine ekleyin, aile kartını doldurun, konumlara QR etiketi yapıştırın, telefon bildirimlerini açın, hane üyesi davet edin. Her adımın tamamı veriden çıkarılır (lot var mı, liste kullanıldı mı, kart dolu mu, etiket PDF'i en az bir kez indirildi mi, bu kullanıcının anlık bildirim aboneliği var mı, haneye ikinci üye ya da davet var mı). Hepsi bitince ya da kart kapatılınca görünmez (kapatma "Geri al" ile geri alınır). İzleyicilere gösterilmez.

### 5.14 Aile tatbikatı

- Deprem senaryosu, yedi adım: çök-kapan-tutun (30 saniye geri sayım), yoklama, gaz/su/elektrik, acil çanta, binadan çıkış, buluşma noktası, bölge dışındaki kişiye haber.
- Adımlar aile kartından doldurulur: vana ve sigorta yerleri, buluşma noktası, toplanma alanı, bölge dışındaki kişi; acil çantanın konumu stoktan (çantadaki lotların konumu). Kartta eksik bilgi adımda "eksik" olarak görünür ve tatbikat sonunda listelenir.
- Toplam süre ve adım süreleri telefonda tutulur (tatbikat boyunca ekran kararmaz); adım atlanabilir, tatbikat yarıda bırakılabilir. Sonda katılan kişi sayısı ve not (ne zorladı?) isteğe bağlı girilir; kayıt tek istekle yapılır, tatbikat sırasında bağlantı gerekmez.
- Hatırlatma yılda iki kez: hane başına bir `check` görevi (`kind = drill`, 182 gün). Yeni hanede ilki kuruluştan bir ay sonra. Zamanı gelince `CHECK_DUE` uyarısı haftalık özete girer ve panonun "Kontroller" kartında "Başlat" düğmesiyle görünür; tatbikat kaydedilince bir sonraki tarih ileri alınır ve uyarı çözülür.
- Geçmiş: tarih, süre, katılan sayısı, not (kişisel veri dışa aktarımında da yer alır).

### 5.15 Fişten toplu ekleme

- Market fişinin 1–3 fotoğrafı (uzun fiş parça parça) ya da tek bir PDF fatura (en çok 4 MB, 20 sayfa, şifresiz) Claude'a gönderilir (etiket okumayla aynı model, kota ve sınırlar; fotoğraf ve PDF saklanmaz). Model mağazayı, alış tarihini ve ürün satırlarını (kısaltması açılmış ad, marka, adet, paket boyutu, satır tutarı, hanenin katalog kalemi ve her satır için bir kategori) döndürür; toplam, KDV, ödeme, kargo ve indirim satırları atlanır. Faturada satır tutarı KDV dahil alınır; alıcının adı, adresi ve kimlik/vergi numarası istenmez.
- Doğrulama: gelecekteki ya da iki yıldan eski alış tarihi atılır; adet tam sayı değilse 1; akla yatmayan paket boyutu ve tutar null olur.
- Gözden geçirme: bütün satırlar seçili gelir. Kalemle eşleşmeyen satırda "Yeni kalem · kategori" seçilidir (kategoriyi model verir, değiştirilebilir ya da mevcut bir kalem seçilebilir); eklenince haneye özel kalem açılır, aynı adlı kalem varsa o kullanılır. İstenmeyen satırın işareti kaldırılır; miktar düzeltilebilir (paket boyutu biliniyorsa adet × boyut, o birimde; gıda kaleminde "100'lü" gibi sayılı paket 1 paket; yoksa adet). Konum ve alış tarihi tüm satırlar için seçilir.
- "Ürünlerin tam halini bul" (isteğe bağlı, tek dokunuş): market fişten tanınır, değiştirilebilir (Migros, CarrefourSA, A101, ŞOK, Macrocenter, Getir, Trendyol, Hepsiburada, Amazon; ötekiler bütün internette). Seçili satırların belgedeki yazısı, okunan adı ve birim fiyatı Claude Sonnet 5.5'e gider; web aramasıyla marketin sitesinde tam ad, paketteki kap sayısı, kap boyutu, kalori ve ürün sayfası bulunur ("DARDANEL FUME TON" → 6 kutu, kutusu 75 g). Aynı fiyat doğru boyu ayırır; birden çok çeşit uyarsa en çok 4 aday listelenir ve "Kesin değil" yazar. Adresi arama sonuçlarında geçmeyen aday ve fişte yazan boyutla çelişen aday atılır. Bir aramada en çok 24 farklı ürün, hane başına günde 10 arama. Seçilen ürün lota bağlanır (paket boyutu, kalori, bağlantı).
- "Stoğa ekle" tek işlemde satırları lot yapar; aynı ürünün satırları (aynı kalem, birim ve marketteki ürün; ürün seçilmediyse aynı yazı) miktarı ve tutarı toplanarak tek lot olur (kalemin tarih türüyle, tarihsiz; fiyat ve alış günüyle; not: "Fiş" ya da "Fatura", mağaza ve belgedeki satır) ve alışveriş listesinden düşer (§5.6). Son kullanma tarihleri tur modunda girilir.

### 5.16 Genel arama

- Panodaki büyüteç (masaüstünde "/" ya da Ctrl/⌘+K) `/ara`yı açar. Tek kutuda: stoktaki lotlar, katalog kalemleri (stokta yoksa "stoğa ekle"ye gider), konumlar, açık alışveriş listesi satırları, siparişler ve uygulama sayfaları.
- Türkçe karakter ve büyük/küçük harf farkı gözetilmez; yazılan her sözcük satırda geçmelidir. Grup başına en çok 8 sonuç. Aranan metin adreste durur (geri tuşu ve paylaşılan bağlantı aynı aramayı açar).

### 5.17 Son hareketler ve toplu işlem

- `/hareketler`: hanenin stok geçmişi (`audit_log`), en yeni üstte, günlere ayrılmış (Bugün, Dün, tarih). Kim, neyi ekledi, tüketti, taşıdı ya da güncelledi; tablo içe aktarmaları tek satır. Süzgeçler: tür (eklenen, tüketilen, taşınan, güncellenen) ve kişi; sayfa başına 50 kayıt ("Daha eski hareketler").
- Aynı kişinin iki dakika içinde art arda yaptığı aynı işlemler (aynı konuma ekleme ya da taşıma, aynı durum değişikliği) tek satırda toplanır: "5 ürün taşındı → Kiler". Silinen ürün ya da kullanıcı adı yerine "Silinmiş …" yazar.
- Envanterde toplu işlem (yazabilen üyeler): "Seç" ile lotlar işaretlenir (grup başına "Tümünü seç"); alttaki çubuktan seçilenler tek işlemde başka konuma taşınır ya da tüketildi / atıldı işaretlenir (en çok 200 lot). Zaten o konumda ya da stokta olmayan lotlar atlanır. Tek kayıt ve toplu taşımada "+ Yeni konum ekle…" ile konum oracıkta açılır (ad ve "Kışın ısıtılmıyor"); aynı adlı konum varsa o kullanılır. Bildirimdeki "Geri al" her lotu önceki durumuna ve konumuna döndürür. Her lot için ayrı geçmiş kaydı yazılır.
- Ürün sayfaları arasında geçiş: sola kaydırınca sonraki, sağa kaydırınca önceki ürün; sağ üstteki sıra göstergesinin ("12 / 58") ok düğmeleri aynı işi yapar. Sıra envanterdeki listenin sırasıdır; süzülmüş ya da konuma göre dizilmiş listeden açılan üründe o liste izlenir (bu sekmede). Listenin sonunda başa dönülmez. Bağlantı yokken ürün yerinde kalır, bildirim çıkar. Geçişler tarayıcı geçmişine eklenmez: geri hareketi doğrudan envantere döner. Tüketilmiş kayıtta geçiş yoktur.

### 5.18 Deprem sonrası kontrol

- Veri: zamanlanmış iş (`/api/cron/deprem`, ~15 dakikada bir) AFAD'ın açık deprem servisinden (ulaşılamazsa EMSC) son 24 saatin Türkiye ve çevresindeki M4+ depremlerini çeker ve `quake` tablosuna yazar (kurum büyüklüğü düzeltirse güncellenir; aynı depremin diğer kaynaktaki kopyası atlanır). Hesap yok, ücret yok; istekte hane bilgisi yoktur. 30 günden eski depremler ve durumları silinir.
- Yakınlık: hanenin il merkezine uzaklık. "Hissedilmiş olabilir": 60 km içinde M4,5+, 120 km içinde M5+, 250 km içinde M6+, 450 km içinde M7+.
- Uyarı: `QUAKE_NEARBY` (§7.1), deprem başına hane başına bir; 72 saat açık kalır. Deprem 3 saatten yeniyse "Yakında deprem olursa bildir" ayarı açık (varsayılan) üyelere anlık bildirim gider; sessiz saatler uygulanmaz, her deprem için kişi başına bir kez. Panoda en üstte kırmızı şerit.
- `/deprem`: depremin özeti (büyüklük, yer, saat, derinlik, uzaklık, kaynak); "İyiyim / Yardım lazım" (her üye, izleyici dahil; durum değişince diğer üyelere bildirim) ve üyelerin durumu; kontrol listesi (yaralanma, gaz, su ve elektrik, binada hasar, aileye haber, artçılar, kesinti modu, resmî duyurular), aile kartındaki vana, sigorta, toplanma alanı, buluşma noktası ve bölge dışındaki kişi (ara / SMS) ile ve çantanın konumuyla doldurulur; işaretler cihazda tutulur. Altta son 7 günün 300 km içindeki depremleri. Deprem yokken de liste açılabilir.

### 5.19 Ana ekran kısayolları ve rozet

- Yüklü uygulamanın simgesine basılı tutunca (Android ilk dördünü gösterir): Ara, Tur modu, Fişten toplu ekle, Kesinti modu, Deprem sonrası, Alışveriş listesi, Envanter. Simgeler uygulama içi simgelerden üretilir (`pnpm brand:shortcuts`).
- **Açılış logosu:** Ana ekrandan açılınca sayfa gelene kadar kavanoz ve "kiler" yazısı görünür. iPhone'da ekran boyuna ve sistem temasına göre hazır görsel (`lib/splash.ts`, `pnpm brand:splash`), Android'de manifest'teki simge. Sayfanın içinde perde ya da animasyon yoktur; açılışı bekletmez. Görseller çevrimdışı önbelleğe alınmaz, iOS kendisi saklar.
- Rozet (Badging API; destekleyen yüklü uygulamalarda): açık önemli uyarı sayısı (anlık kanaldaki uyarılar ve yakın deprem). Pano açılınca ve bildirim gelince güncellenir; sayı sıfırsa rozet kalkar.

### 5.20 Nottan güncelleme

- `/envanter/metin` (Envanter başlığı ve menüsü, hızlı ekle, arama): rafta tutulan not yapıştırılır; her satır bir ürün (ad, miktar, son tarih; sıra serbest). En çok 100 satır, 10.000 karakter.
- Ad, miktar ve tarih metinden kurallarla okunur (`lib/paste/parse.ts`), yapay zekâya bırakılmaz. Yalnızca ay ya da yıl yazan tarih o hassasiyetle saklanır. Olmayan ya da akla yatmayan tarih yazılmaz, satır uyarıyla açık gelir. Miktarı da tarihi de olmayan satırlar atlanır ve listelenir. Çoklu pakette paket sayısı ile içindeki adet ayrı okunur ("6x75 g 4 adet", "3'lü 2 adet").
- Eşleştirme: Claude (etiket okumayla aynı model, kota ve sınırlar) her satır için stoktaki kaydı, katalog kalemini ve kategoriyi önerir. Yalnızca ürün satırları, kayıtların adı, miktarı, tarihi ve fiş/fatura satırı gönderilir; kullanıcının kayda yazdığı not gönderilmez. Yapay zekâ kapalı, meşgul ya da hakkı doluysa ad benzerliği kullanılır ve ekranda söylenir. Bir kayıt en çok bir satıra verilir. Ürün aynı tarihli (ya da hepsi tarihsiz) birkaç ayrı kayıttaysa (§5.4) miktarlara dokunulmaz: nottaki miktar kayıtların toplamını tutuyorsa ya da notta miktar yoksa tarih hepsine yazılır, tutmuyorsa yalnızca eşleşene yazılır ve ekranda söylenir.
- Gözden geçirme: her satırda "Güncellenir", "Yeni" ya da "Aynı" ve önce → sonra değerleri görünür; "Düzelt" ile kayıt, miktar ve tarih değiştirilir. Kayıt ölçüyle (g, L) tutuluyorsa paket sayısı paket boyutuyla çevrilir; boyut bilinmiyorsa kayıttaki miktar kalır. Çoklu pakette kaydın paketi mi içindekileri mi saydığı paket boyundan, o yoksa kayıttaki miktara yakınlıktan anlaşılır; çarpılan miktar ekranda "4 paket × 6" diye açıklanır. "Yalnızca tarihleri işle" açılırsa eşleşen kayıtların miktarına dokunulmaz (en az bir miktar değişecekse görünür).
- "Envantere işle" tek işlemde yazar: eşleşen kaydın yalnızca miktarı ve tarihi değişir (geçmişe yazılır), diğerleri seçilen konumda yeni kayıt olur ve alışveriş listesinden düşer (§5.6). Genel bir kalemde açılan yeni kayıt nottaki adı ürün adı olarak alır. Tarih türü kaydın, yoksa kalemin türüdür.

### 5.21 Tüketim planı ve tarih çizelgesi

Son güne yakın gelen uyarı, birden çok paketi bitirmeye yetmez. Bu yüzden her lot için **tüketmeye başlama günü** hesaplanır (`lib/inventory/use-plan.ts`; pano ve `USE_SOON` uyarısı aynı hesabı kullanır):

- **Tüketilen ürün (STT/TETT):** bitiş hedefi = son tarih − 30 gün pay; başlangıç = bitiş − miktar ÷ aylık hız. Hız ürüne göredir (`lib/inventory/use-rate.ts`; iki yetişkin: nohut 2, makarna ve hazır çorba 4, süt 8, pirinç 1,5, bulgur ve yağ 1, bal 0,5, tuz 0,3 paket/ay; tanınmayan ürün 2) ve evdekilerin yetişkin eşdeğerine oranlanır (`lib/inventory/household-use.ts`): 18+ yaş 1 (hamilelik ve emzirmenin ek kalorisi eklenir); 2–17 yaş kalori tablosundaki payı; 12–24 ay 0,4; 12 aydan küçük 0; kişi girilmemişse iki yetişkin. Sütte 1–17 yaş 1,5; çay ve kahvede 12 yaşa kadar 0, 12–17 yaş 0,5; tuz ve baharatta 24 aya kadar 0. Hesap ay ay yürür: çocukların büyümesi, hamilelik ve emzirmenin bitmesi hesaba girer. Doğacak bebek tahmini doğum gününden sonra sayılır (anne sütü varsayılır; kişi olarak girilince o kayıt geçerlidir, girilmezse 60 gün daha sayılır). Kuru hayvan maması kayıtlı hayvanların günlük gramına göredir, kayıt yoksa tablo hızı (kg ve L: 1 birim = 1 paket; kcal ile girilen stok paket kalorisine bölünür), içme suyunda yetişkin başı günde 1,5 L (çocuk ve bebek su tablosundaki payıyla, mama suyu dahil). Bebek maması bebeğin günlük ml'sine, ek gıda kavanozu 6–24 aylık bebeğin öğün sayısına göre hesaplanır; böyle bir bebek yoksa tablo hızı geçerlidir. Örnek (iki yetişkin): 4 kutu nohut, Kasım 2027 → eylül başı. Ayarlar → Katsayılar'daki hız bütün ürünleri birlikte ölçekler; pay da oradan değişir.
- **Hanenin girdiği hız:** lot sayfasındaki "Tüketim hızı"ndan bir ürün için ayda kaç birim tüketildiği girilir (`use_rate`; kalem, ürün adı ve birim başına). Tahminin yerine geçer, kişi sayısı ve genel hızla ölçeklenmez; "Tahmine dön" ile silinir.
- **Aynı üründen birden çok lot:** ilk giren ilk çıkar; öndeki lot, sonrakine yer açacak kadar erken başlar.
- **Yetişmeyecek miktar:** "daha sık kullanın ya da bir kısmını bağışlayın" denir.
- **Değiştirilen ürün (ilaç, pil, filtre):** miktardan bağımsız, 60 gün kala "yenisini alın".
- **Pano:** her satır bir lot; çubuk bugünden son tarihe uzanır, koyu bölümü tüketme zamanıdır (en çok 36 ay). Eksen karekökle açılır (işaretler: 1, 3, 6 ay, 1, 2 yıl), yakın tarihler daha geniş yer kaplar. Altında "Tüketin ve yenileyin" ("Listeye ekle" yenisini listeye yazar) ve sıradakiler. "Gördüm" denen ya da ertelenen uyarı, son 30 güne kadar burada da görünmez.
- **E-posta:** haftalık özetin en üstündeki "Şimdi bunları tüketin" listesi (§7.4); konu satırında zamanı gelen ürün sayısı yazar.

---

### 5.22 Ürün bağlantısından doldurma

- "Stoğa ekle" ve kaydı düzenleme ekranının başındaki "Ürün bağlantısı" alanına market sayfasının adresi (ya da adresi içeren paylaşım metni) yapıştırılır. İzleme parametreleri atılır; IP, yerel ad, özel kapı ve parolalı adres kabul edilmez. Ürünü bilinmeyen ya da kalorisi tahminle sayılan kaydın sayfasında "Ürün bilgisi eksik" kartı bu alana götürür.
- Sayfayı Claude Sonnet 5.5 kendi sayfa açma aracıyla okur (yalnızca verilen adres; uygulamanın sunucusu adrese bağlanmaz). Sayfa açılamazsa ürün, adresinde yazan adla web'de aranır; aramada gerçekten çıkan bir sayfaya dayanmayan bilgi reddedilir, dayanılan site ekranda söylenir. Etiket okumayla aynı günlük hak ve dakika sınırı.
- Okunan ad, marka, kap boyutu ve paket kalorisi formda yeni ürün olarak görünür; kaydetmeden hiçbir şey değişmez. Pakette birden çok kap varsa (6 × 75 g) ve kayıt paketi sayıyorsa miktar kaplara çevrilir ve söylenir. Fiyat yalnızca yeni kayıtta ve boşsa yazılır. Aynı sayfadan daha önce açılmış ürün yinelenmez, bilgisi yenilenir.
- Kalem: kullanıcının seçtiği katalog kalemi kalır; yoksa uyan katalog kalemi, o da yoksa ürünün adıyla haneye özel kalem. Kaydın kalemi yalnızca o kaydın kullandığı bir hane kalemiyse ("Gurme ürün") yeni kalem açılmaz, adı ve kategorisi düzeltilir.
- Fişte ne olduğu yazmayan satır ("ORNEK GOLD SERISI") uydurma adla değil belgedeki yazıyla eklenir ve gözden geçirmede işaretlenir.

### 5.23 Konuma ve riske göre plan

- **Riskler (16):** deprem, sel, heyelan, çığ, orman yangını, aşırı soğuk, aşırı sıcak, tsunami, savaş, nükleer/kimyasal kaza; her yerde olabilenler: siber saldırı, salgın, uzun elektrik/internet kesintisi, uzun su kesintisi, tedarik kesintisi, ev yangını (`lib/risk/risks.ts`).
- **Düzey:** düşük / orta / yüksek. Sıra: hanenin seçimi → ilçe → il → "veri yok" (orta sayılır, düşük sayılmaz). İl verisi 81 il için, ilçe verisi (deprem ve tsunami) Ankara, İstanbul ve Hatay için vardır (`data/risk.tr.ts`). Deprem düzeyi yer ivmesinden: < 0,135 g düşük, < 0,27 g orta, üstü yüksek (sınırlar 0,15 ve 0,30; %10 pay). Değerler sağlam zemin içindir; ekranda olasılık ya da resmî harita olmadığı söylenir.
- **Seçili gelenler:** il ya da ilçede orta ve yüksek olanlar. Her yerde olabilen riskler ve savaş hiçbir zaman, tsunami kıyı ilçesi bilinmeden seçili gelmez.
- **Süre:** seçilen risklerin en uzunu; toplanmaz. Taban 3, öneri tavanı 14 gün. Türkiye dışında ülkenin resmî süresi taban olur (`lib/risk/countries.ts`), risk düzeyi verisi yoktur.
- **Su:** yalnızca suyu kesen risklerin süresi kadar hesaplanır (en az 3 gün). Kullanıcı su kesintisini kendisi işaretlerse planın bütün süresi.
- **Ürünler:** temel hedeflerin üstüne riske özel ihtiyaçlar gelir (`lib/engine/risk-items.ts`). Aynı ürün birden çok riskte varsa büyük miktar ve yüksek öncelik alınır. Düdük, iş eldiveni ve FFP2 maske risk seçilen planda yalnızca ilgili riskle önerilir. Düşük düzey yalnızca süreyi etkiler.
- **Çıkış çantası:** evden çıkmanın gerçekten beklendiği durumda önerilir: deprem, orman yangını ve heyelan yüksekken; tsunami ve savaş ortadan itibaren; sel yalnızca zemin katta; konum bilinmiyorsa. Kapatılınca çanta planı durur, silinmez. Çantanın içeriği riske göre değişmez.
- **Öneriyi izleme:** risk ya da yer değişince süre, kesintiler ve çanta yeni öneriye geçer; hanenin elle değiştirdiği değer kalır (`lib/risk/draft.ts`). Eski planlar risk seçilene kadar aynı kalır; Plan sayfası bir kez risk seçmeyi önerir.
- **Kaynak ve sınır:** ilçe değerleri ikincil bir yayından (sayfada bağlantı verilir), illerin bir bölümü harita renginden yaklaşık okunmuştur. Günler, eşikler ve miktarlar varsayımdır; veri yılda bir ve büyük afetten sonra gözden geçirilmelidir.

### 5.24 Eksik ürün bilgisini internetten tamamlama

- Ürünü bilinmeyen ya da kalorisi tahminle sayılan gıdalar Envanter'in üstünde "… gıdanın kalorisi bilinmiyor" kartında toplanır; kart "Bilgileri tamamla" ekranını (`/envanter/tamamla`) açar. Aynı arama kaydın kendi sayfasında "Adından bul" düğmesindedir (gıda dışı kayıtta da).
- Aranan ad: belgedeki yazı, yoksa ürünün ya da hanenin kendi kaleminin adı. Genel kalemde ("Kuru gıda") aranacak ad yoktur, kayıt listeye girmez. Mağaza nottan tanınır ve kendi sitesinde aranır; aynı ürün bir kez sorulur. Arama, fişteki ürün aramasıyla aynıdır ([5.15](#515-fişten-toplu-ekleme)): aynı model, aynı günlük hak, sayfası aramada çıkmayan ya da yazan boyutla çelişen aday atılır.
- Sonuç onaylanmadan hiçbir şey değişmez. Kesin olmayan eşleşme seçili gelmez, çeşit kullanıcıya sorulur. Onaylanınca kayda ad, marka, paket, kalori ve sayfa adresi yazılır; konum, tarih, fiyat ve not kalır. Paket sayan kayıtta kap sayısı düzeltilir (1 adet 6 × 75 g → 6 kutu) ve önceden gösterilir. Arama sürerken değişen kayıt atlanır. "Geri al" vardır.

## 6. Öneri motoru: varsayılanlar ve formüller

> Tüm değerler **yaklaşık ve ayarlanabilir** varsayılanlardır. Kaynaklar [19. bölümde](#19-kaynaklar). Hane ayarlarında her katsayının üstüne yazılabilir; yazılan değer gerekçe metninde "elle" olarak görünür.

### 6.1 Su

| Parametre | Varsayılan | Gerekçe |
|---|---|---|
| İçme + yemek suyu, yetişkin (13+ yaş) | 3 L/gün | Sphere: hayatta kalma için içme ve yemekte 2,5–3 L. Ready.gov: içme ve temizlik için kişi başı günde en az 1 galon (~3,8 L). |
| İçme + yemek suyu, çocuk (2–12) | 2 L/gün | Varsayım; ayarlanabilir. |
| Bebek 0–6 ay | 0 (anne sütü) / mama suyu | Mama ise: kullanıcının girdiği günlük ml × 1,2 (biberon durulama payı). |
| Bebek 6–24 ay | 0,5 L/gün | Ek gıda ve su; mama kullanılıyorsa mama suyu eklenir. |
| Emziren kişi | +1 L/gün | Ready.gov ve diğer kaynaklar emziren annelerin daha fazla suya ihtiyaç duyabileceğini belirtir. |
| Sıcak hava çarpanı | ×1,5 (yaz modunda) | Çok sıcak havada ihtiyaç iki katına çıkabilir; ayarlanabilir. |
| Hijyen suyu | 2 L/kişi/gün | Sphere: temel hijyen için 2–6 L. |
| Hijyen suyunun depolanan oranı | %50 | Kalanı kesinti başında küvet ve kovaları doldurarak karşılanır. |
| Depolanan su tavanı | 14 gün | Daha uzun planlarda kalan günler için arıtma kalemleri önerilir. CDC mümkünse 2 haftalık su stoklanmasını önerir. |
| Evcil hayvan | kullanıcı girer | |

```ts
// Örnek kural (özet)
export const drinkingWater: Rule = ({ people, plan, season, params }) => {
  const perDay = people.reduce((sum, p) => sum + drinkingLitresPerDay(p, plan, params), 0)
  const heat = season === 'summer' ? params.water.heatMultiplier : 1
  const days = Math.min(plan.days, params.water.storedDaysCap)
  const litres = Math.ceil(perDay * heat * days)
  return target('icme-suyu', litres, 'L', 'kritik',
    `${people.length} kişi: ${perDay} L/gün${heat > 1 ? ` × ${heat} (sıcak)` : ''} × ${days} gün = ${litres} L`)
}
```

### 6.2 Enerji (kalori) ve gıda

**Günlük kalori varsayılanları** (hareketsiz; Amerikan Beslenme Rehberi 2020–2025 tahminlerinden yuvarlanmış):

| Yaş | Kadın | Erkek |
|---|---|---|
| 2–3 | 1.000 | 1.000 |
| 4–8 | 1.200 | 1.400 |
| 9–13 | 1.600 | 1.800 |
| 14–18 | 1.800 | 2.200 |
| 19–30 | 1.900 | 2.500 |
| 31–59 | 1.800 | 2.300 |
| 60+ | 1.600 | 2.000 |

| Ek | Varsayılan |
|---|---|
| Emzirme (bebek 0–6 ay) | +330 kcal |
| Emzirme (bebek 6–12 ay) | +400 kcal |
| Hamilelik 2. trimester | +340 kcal |
| Hamilelik 3. trimester | +450 kcal |
| Stres / soğuk payı | ×1,10 |

0–24 ay bebekler kalori tablosuna girmez; bebek modülü (mama, ek gıda) ayrı hesaplanır.

**Gıda dağılımı.** Toplam kalori kategorilere bölünür, her kategori ürünün etiketteki kalorisiyle (Open Food Facts ya da elle) adede çevrilir:

| Kategori | Pay | Örnek |
|---|---|---|
| Hazır yemek konservesi (ısıtmadan da yenir) | %35 | etli fasulye, nohut, türlü, sarma |
| Protein konservesi | %15 | ton, sardalya, kavurma |
| Pişirme gerektiren kuru gıda | %20 | pirinç, bulgur, makarna, mercimek |
| Pişirmesiz karbonhidrat | %10 | galeta, gevrek ekmek, kraker |
| Enerjisi yoğun | %10 | fıstık ezmesi, helva, kuruyemiş, bal |
| Kahvaltılık ve süt | %7 | UHT süt, yulaf, tahin-pekmez, zeytin |
| Kuru meyve | %3 | kayısı, incir, üzüm |

Kurallar:
- **Pişirme yoksa** (gaz/ocak yok ya da evden çıkış planı) "pişirme gerektiren" payı sıfırlanır, diğerlerine dağıtılır.
- **Vejetaryen** işaretliyse protein konservesi baklagil ve fıstık ezmesine kayar.
- **30 gün ve üstü:** Pay temel kuru gıdalara (pirinç, bulgur, mercimek, nohut, yağ, şeker, tuz) kayar; döner kiler takvimi üretilir.

**Bebek modülü** (yalnızca hatırlatma ve stok miktarı; beslenme kararı ebeveyn ve doktorundur):
- Mama: kullanıcı günlük ml'yi ve kutu gramajını etiketten girer → gün sayısı kadar kutu. Anne sütüyle besleniyorsa "yedek mama günü" (varsayılan 3 gün) sorulur.
- Ek gıda (6+ ay ve doktor onayı işaretliyse): günde 2 öğün varsayımıyla kavanoz/poşet sayısı.

### 6.3 Hijyen ve bebek bakımı

| Kalem | Varsayılan |
|---|---|
| Bebek bezi | 0–1 ay 10/gün · 1–6 ay 8/gün · 6–12 ay 7/gün · 12–24 ay 6/gün · 24+ ay 5/gün (bez kullanıyorsa) |
| Bebek ıslak mendili | 12/gün (bez kullanan çocuk başına) |
| Islak mendil (genel) | 4/kişi/gün (su kesintisinde) |
| Tuvalet kâğıdı | 0,3 rulo/kişi/gün |
| Acil tuvalet: topaklaşan kedi kumu | 0,25 kg/kişi/gün (yalnızca su kesintisinde) |
| Acil tuvalet: kalın çöp poşeti | 0,5/kişi/gün (yalnızca su kesintisinde) |
| El dezenfektanı / kolonya | 250 ml/kişi/14 gün |

### 6.4 Pişirme

| Parametre | Varsayılan |
|---|---|
| Günlük gaz tüketimi | `100 g + 25 g × kişi sayısı` (yaklaşık 1 saat ocak/gün: sıcak su + 1–2 öğün) |
| Kartuş boyutu | ürüne göre (227 g, 450 g…) |
| Ocak | 1 adet; kartuş ve ocak valf tipi eşleşmeli (katalogda `valve_type`) |
| Öncelik | Asıl ocak senaryoda çalışmıyorsa kamp ocağı ve kartuş Kritik; çalışıyorsa yedek olarak Önemli |
| Çakmak | 3 adet; kibrit 2 kutu |
| Manuel konserve açacağı | 2 adet (kolay açılır kapaklı olmayan konserve varsa Kritik) |

### 6.5 Enerji, aydınlatma, iletişim

| Parametre | Varsayılan |
|---|---|
| Telefon şarjı | 20 Wh/telefon/gün (bir tam şarj); telefon sayısı = yetişkin sayısı |
| Powerbank verimi | etiket mAh × 3,7 V / 1000 × 0,65 = kullanılabilir Wh |
| Powerbank hedefi (etiket kapasitesi) | `telefon × min(gün, 5) × 20 Wh / 0,65` Wh; 7+ günde yeniden şarj kaynağı önerilir |
| Kafa lambası | yetişkin başına 1 |
| Alan lambası | 2 |
| Pil | Her pilli cihaz için: `ceil(gün × günlük kullanım saati / çalışma süresi) + 1` set |
| Radyo | 1 pilli / dinamolu FM |

Pilli cihazlar `device` tablosunda tutulur (pil tipi, adet, çalışma süresi, günlük kullanım). Pil hedefi cihazlardan türetilir; cihaz eklenmemişse katalog varsayılanı kullanılır.

### 6.6 Isınma ve güvenlik

| Koşul | Önerilen |
|---|---|
| Ev içinde gazla pişirme ya da ısınma var | CO dedektörü: yatak bölgesi başına 1 + pişirme alanı için 1 (Kritik) |
| Isınma elektriğe bağlı ve kış | Kişi başı 1 kalın battaniye ya da uyku tulumu; termal içlik; yün çorap, bere |
| Bez kullanan bebek ve kış | Bebek uyku tulumu: 2,5 TOG (oda 16–20 °C) + 3,5 TOG (16 °C altı); oda termometresi |
| Her hane | 2 kg ABC yangın söndürücü + yangın battaniyesi (mutfak) |
| Evden çıkış planı | Acil çanta: 72 saatlik su, atıştırmalık, ilaç, bez ve mama, belgeler, powerbank, fener |

Bebek için yorgan ya da yastık önerilmez; soğukta daha kalın TOG'lu uyku tulumu ve ek kat kıyafet önerilir (bkz. kaynaklar).

### 6.7 Örnek hesap (kabul testinde kullanılır)

Hane: **Yetişkin A** (erkek, 40), **Yetişkin B** (kadın, 35, emziriyor), **Bebek** (6 ay, anne sütü, bez kullanıyor). Plan: 14 gün; elektrik + su kesintisi; kış; gazlı kamp ocağı.

| Kalem | Hesap | Hedef |
|---|---|---|
| İçme + yemek suyu | (3 + 3 + 1 + 0,5) × 14 | **105 L** (21 × 5 L) |
| Hijyen suyu (depolanan) | 2 × 3 × 14 × 0,5 | **42 L** |
| Kalori | (2.300 + 1.800 + 400) × 1,10 × 14 | **69.300 kcal** |
| Gaz | (100 + 25 × 3) × 14 = 2.450 g | **11 kartuş** (227 g) |
| Bebek bezi | 7 × 14 | **98 adet** |
| Bebek ıslak mendili | 12 × 14 | **168 adet** |
| Tuvalet kâğıdı | 0,3 × 3 × 14 = 12,6 | **13 rulo** |
| Kedi kumu | 0,25 × 3 × 14 | **10,5 kg** |
| Powerbank | 2 telefon × 5 gün × 20 Wh / 0,65 | **≈ 308 Wh etiket kapasitesi** (≈ 83.000 mAh) + araç şarj cihazı önerisi |
| CO dedektörü | gazlı ocak var | **2 adet, Kritik** |
| Bebek uyku tulumu | kış | **2,5 TOG + 3,5 TOG** |

---

## 7. Uyarı kuralları ve e-posta

### 7.1 Kurallar

| Kod | Tetikleyici | Varsayılan eşik | Önem | Kanal |
|---|---|---|---|---|
| `EXPIRY_SOON` | Lotun tarihi yaklaşıyor | 60, 30, 14, 7 gün (her eşikte bir kez) | 14 ve 7 gün: yüksek | Özet; 14 ve 7 gün anlık |
| `USE_SOON` | Miktarı tarihine kadar bitirmek için tüketmeye başlama zamanı (§5.21) | 60 günden uzak tarihler; sonrasını `EXPIRY_SOON` üstlenir | Orta | Özet: "öne alın, bittikçe yenisini alın" |
| `EXPIRED_STT` | STT geçti | 0 gün | Kritik | Anlık: "tüketmeyin, atın" |
| `EXPIRED_TETT` | TETT geçti | 0 gün | Orta | Özet: "kalite düşmüş olabilir; kontrol edip tüketin ya da yenileyin" |
| `EXPIRED_SKT` | Gıda dışı SKT geçti (ilaç, CO sensörü, yangın tüpü) | 0 gün | Kritik | Anlık |
| `MISSING_CRITICAL` | Kritik kalem hedefin altında | %100'ün altı | Yüksek | Anlık (günde en fazla bir), sonra özet. Yeni hanede ilk 3 gün e-posta ve bildirim gitmez (uygulamada görünür) |
| `BELOW_TARGET` | Diğer kalemler hedefin altında | %80'in altı | Düşük | Özet |
| `NO_DATE` | Tarih gerektiren kalemin lotunda tarih yok | 7 gün sonra | Düşük | Özet: "tur modunda tamamla" |
| `BAG_PACK` | Acil çantada eksik ama evdeki stok karşılıyor: eksik uyarısı açılmaz, hepsi çanta başına tek "çantaya koyun" uyarısında toplanır; toplu "listeye ekle" ve bütçe de bu ürünleri almaz | — | Orta | Özet |
| `CHECK_DUE` | Bakım zamanı | Powerbank şarjı 90 gün · pil testi 180 gün · yangın tüpü basıncı 365 gün · CO dedektörü testi 30 gün, pili 365 gün · ilk yardım çantası 365 gün | Orta | Özet |
| `SEASON_WINTER` | Kış hazırlığı | 15 Ekim (ya da tahminde 3 gün içinde < 2 °C) | Yüksek | Anlık + özet |
| `SEASON_SUMMER` | Yaz hazırlığı | 15 Mayıs (ya da tahminde 3 gün içinde > 30 °C) | Yüksek | Anlık + özet |
| `LOCATION_RISK` | Hassas ürün riskli konumda (bkz. [8](#8-mevsim-döngüsü-ve-saklama-kuralları)) | Mevsim içinde | Yüksek | Anlık |
| `CHILD_REACH` | 6+ aylık çocuk var ve tehlikeli ürün (çakmak, gaz, çamaşır suyu, ilaç) yere yakın, kilitsiz konumda | — | Yüksek | Bir kez anlık |
| `AGE_MILESTONE` | Yaş eşiği geçildi ([5.10](#510-yaş-kilometre-taşları)) | — | Orta | Anlık |
| `ORDER_DUE` | Sipariş teslim günü | tahmini teslim günü 18:00 | Düşük | Anlık |
| `QUAKE_NEARBY` | İl merkezine yakın, hissedilecek büyüklükte deprem (§5.18) | deprem başına; 72 saat açık | Yüksek (120 km içinde M6+: kritik) | Anlık bildirim zamanlanmış işten, hemen; e-posta yok (özete girer) |
| `FROST_FORECAST` (v2) | Balkon konumunda donmaya hassas lot var ve önümüzdeki 72 saatte min < 0 °C | — | Yüksek | Anlık |

### 7.2 Uyarı yaşam döngüsü

`açık → bildirildi → (ertelendi | görüldü) → çözüldü`

- **Tekilleştirme:** `(hane, kural, nesne, eşik)` için tek kayıt. Aynı uyarı aynı eşikte ikinci kez gönderilmez.
- **Erteleme:** 1, 7, 30 gün. Erteleme süresi bitince yeniden değerlendirilir.
- **Topluca:** Uyarılar sayfasındaki "Hepsini gördüm", ekrandaki açık uyarıları birlikte kapatır (geri alınabilir); ertelenmişler kalır.
- **Otomatik çözülme:** Koşul ortadan kalkınca (lot tüketildi, tarih güncellendi, eksik kapandı) uyarı kendiliğinden çözülür.

### 7.3 Zamanlama

```mermaid
flowchart TD
  A["Günlük iş: 05:00 UTC = 08:00 Türkiye"] --> B["Her hane için"]
  B --> C["Yaşları güncelle; eşik geçildiyse hedefleri yeniden hesapla"]
  C --> D["Tüm kuralları değerlendir"]
  D --> E{"Yeni uyarı ya da yeni eşik?"}
  E -->|Hayır| Z["Atla"]
  E -->|Evet| F["Uyarı kaydı: açık → bildirildi"]
  F --> G{"Anlık kanal ve sessiz saat dışı?"}
  G -->|Evet| H["Anlık e-posta"]
  G -->|Hayır| I["Haftalık özete ekle"]
```

- Türkiye 2016'dan beri kalıcı olarak UTC+3. Zamanlayıcılar (Vercel Cron, GitHub Actions) UTC ile çalışır: 08:00 TR = `0 5 * * *`.
- **Haftalık özet:** varsayılan Pazar 10:00 (kullanıcı değiştirebilir). Gönderim zamanı gelmemiş uyarılar özete girmez.
- **Sessiz saatler:** 22:00–08:00. Bu aralıkta tetiklenen anlık uyarılar 08:00'de gönderilir.

### 7.4 E-posta içeriği

Anlık örnek:

```
Konu: [Kiler] 2 ürünün tarihi 14 gün içinde doluyor

Merhaba,

Önümüzdeki 14 gün içinde tarihi dolacak ürünler:

• Migros İri Parçalı Ton Balığı 2×160 g — 4 adet — TETT 23 Ara 2026 — Merdiven altı
• Fıstık ezmesi 360 g — 1 adet — TETT 20 Ara 2026 — Mutfak üst dolap

Öneri: Bu hafta gündelik yemeklerde kullanın, yerine yenisini alın.

[Tüketildi]  [Yenisini listeye ekle]  [7 gün ertele]
Uygulamada aç: https://…/lots?ids=…

Bildirim ayarları · Abonelikten çık
```

Haftalık özet, "önce neyi kullanmalı?" sorusuyla başlar. Sıra (`lib/email/digest.ts`, `lib/email/templates/alerts.tsx`):

1. Deprem (varsa).
2. **Tarihi geçenler**, ne yapılacağıyla.
3. **Şimdi bunları tüketin:** tüketme zamanı gelen (`USE_SOON`, `EXPIRY_SOON`) ya da 30 gün içinde dolan ürünler; son tarihe göre, en çok 8. "Gördüm" denmiş ürün son 30 güne kadar yeniden hatırlatılmaz.
4. **Sıradakiler:** başlama gününe göre, listeyi 5 satıra tamamlar. Zamanı gelen yoksa başlık "Önce bunları tüketin" olur; e-posta her hafta sırayı söyler.
5. Hazırlık (geçen haftaya göre değişim) ve dayanma süresi (ilk biten kaynak).
6. Yenisi alınacaklar (ilaç, pil), kritik eksikler, acil çanta, kontroller, mevsim, hedefin altında kalanlar, diğer.

Tüketim listesi panodaki tarih çizelgesiyle aynı hesaptır (§5.21) ve her ürün bir kez geçer. Satırın solunda kalan süre büyük yazılır; renk (geçti, şimdi, sırada) yazıyı destekler, tek başına bilgi taşımaz. Eksikler ad ve "mevcut / hedef" satırıdır; yapılacak işte miktar yerine "Yapılacak" yazar. Şablonlar tablo ve satır içi stille çizilir, düğmeler 44 px'tir, düz metin hali de aynı sırayla okunur.

- **E-postadaki düğmeler:** İmzalı, tek kullanımlık, 7 gün geçerli bağlantılar. Tehlikeli olmayan işlemler (tüketildi, ertele, listeye ekle) girişsiz yapılabilir; silme ya da paylaşım gibi işlemler giriş ister.
- Her e-postada abonelikten çıkma bağlantısı; kişisel bildirim ayarları.

---

## 8. Mevsim döngüsü ve saklama kuralları

### 8.1 Konum iklim profili

| Alan | Örnek | Nasıl belirlenir |
|---|---|---|
| `heated` | merdiven altı: evet; balkon dolabı: hayır | Kullanıcı |
| `winter_min_c` | balkon: bilinmiyor → test | Min-maks termometre testi ya da IoT sensör (v2) |
| `summer_max_c` | camlı balkon: 40+ | Tahmin ya da sensör |
| `sunlight` | var / yok | Kullanıcı |
| `humidity` | normal / nemli | Kullanıcı |
| `floor_level_open` | yere yakın ve kapaksız/kilitsiz | Çocuk güvenliği kuralı için |
| `child_lock` | var / yok | |

Donma bilinmiyorsa uygulama ilk kışta bir "donma testi" görevi açar: "En soğuk gecede dolaba bir bardak su koyun; sabah donmuş mu?" Sonuç `winter_min_c` alanını günceller.

### 8.2 Ürün hassasiyetleri (katalog alanları)

| Hassasiyet | Örnek kalemler | Kural |
|---|---|---|
| `freeze_damage` | sıvılı konserveler, cam kavanoz (salça), zeytin, ıslak mendil, UHT süt, su | Kışın `winter_min_c < 0` konumda olamaz |
| `glass_crack` | cam kavanozlar | Donma riskinde ek uyarı: "kavanoz çatlayabilir" |
| `cold_performance` | bütan gaz kartuşu, çakmak | Kışın soğuk konumdaysa: "kullanmadan önce içeri alın" |
| `heat_sensitive` (max °C) | konserve (29 °C), yağlı gıdalar (fıstık ezmesi, tahin, yulaf), gaz kartuşu (etiketteki sınır), pil ve powerbank, ilaç (etiketteki sınır), çikolata | `summer_max_c` sınırı aşıyorsa yaz uyarısı |
| `sunlight_sensitive` | PET su şişesi, ilaç | Güneş alan konumda olamaz |
| `odor_absorbing` | PET su | Kimyasal ve gazla aynı konumda olamaz |
| `humidity_sensitive` | tahıl, kuru meyve, kedi kumu | Nemli konumda "hava almayan kap" uyarısı |
| `hazard_child` | çakmak, gaz, çamaşır suyu, ilaç | `floor_level_open` konumda ve 6+ aylık çocuk varsa `CHILD_REACH` |
| `heavy` | konserveler, cam kavanoz, su | Üst dolapta "depremde düşebilir" uyarısı |

### 8.3 Mevsim takvimi (varsayılan: Ankara)

| Tarih | Olay | İçerik |
|---|---|---|
| 15 Ekim | Kış hazırlığı | Donmaya hassas ürünler riskli konumlardan içeri; donma testi; CO dedektörü testi ve pili; battaniye, uyku tulumu, bebek TOG tulumu ve bedeni; gaz kartuşlarını içeride tutma hatırlatması |
| Kasım–Mart | Kış | `LOCATION_RISK` kuralları kış profiliyle çalışır |
| 15 Mayıs | Yaz hazırlığı | Isıya hassas ürünler balkondan ve güneşten uzağa; yağlı ürünlerde acılaşma kontrolü; su şişeleri güneşten uzak; su hedefinde sıcak hava çarpanı |
| Haziran–Eylül | Yaz | `LOCATION_RISK` kuralları yaz profiliyle çalışır |

Tarihler hane ayarlarından değiştirilebilir. v2'de Open-Meteo günlük tahmini (anahtar gerektirmez) ile sabit tarihlere ek olarak "önümüzdeki 3 gün don / sıcak" tetikleyicileri çalışır.

---

## 9. Veri modeli

```mermaid
erDiagram
  USER ||--o{ MEMBERSHIP : "üyedir"
  HOUSEHOLD ||--o{ MEMBERSHIP : "sahiptir"
  HOUSEHOLD ||--o{ PERSON : "içerir"
  HOUSEHOLD ||--o{ PET : "içerir"
  HOUSEHOLD ||--o{ LOCATION : "sahiptir"
  HOUSEHOLD ||--o{ PLAN : "tanımlar"
  HOUSEHOLD ||--o{ DEVICE : "sahiptir"
  HOUSEHOLD ||--o{ LOT : "stoklar"
  HOUSEHOLD ||--o{ ALERT : "üretir"
  HOUSEHOLD ||--o{ ORDER : "verir"
  PLAN ||--o{ TARGET : "üretir"
  CATALOG_ITEM ||--o{ TARGET : "için"
  CATALOG_ITEM ||--o{ PRODUCT : "karşılığı"
  PRODUCT ||--o{ LOT : "partisi"
  LOCATION ||--o{ LOT : "barındırır"
  ORDER ||--o{ ORDER_LINE : "içerir"
  LOT ||--o{ CHECK : "bakımı"
```

### 9.1 Tablolar (özet)

**household** — `id`, `name`, `country` (varsayılan `TR`), `city`, `district` (nullable), `lat`, `lon`, `timezone` (varsayılan `Europe/Istanbul`), `floor` (`ground|mid|top`), `has_booster_pump`, `heating` (`combi|central|electric|stove`), `cooking` (`gas|electric|induction`), `balcony` (`none|open|closed`), `has_car`, `season_winter_start` (`10-15`), `season_summer_start` (`05-15`), `params` (jsonb, katsayı üstüne yazımları), `created_at`.

**membership** — `household_id`, `user_id`, `role` (`owner|editor|viewer`), `notify` (jsonb: anlık açık mı, özet günü/saati, sessiz saatler, eşikler).

**person** — `id`, `household_id`, `nickname`, `birth_date`, `birth_precision` (`day|month|year`), `sex` (`female|male|unspecified`), `activity` (`sedentary|moderate|active`), `pregnancy_due` (nullable), `breastfeeding_for_person_id` (nullable), `infant_feeding` (`breast|formula|mixed|null`), `formula_ml_per_day` (nullable), `uses_diapers`, `diaper_size` (nullable), `diet_flags` (text[]), `has_regular_meds` (bool), `meds_plan_discussed` (bool).

**pet** — `id`, `household_id`, `species`, `weight_kg`, `food_g_per_day`, `water_l_per_day`.

**location** — `id`, `household_id`, `name`, `heated`, `winter_min_c` (nullable), `summer_max_c` (nullable), `sunlight`, `humidity`, `floor_level_open`, `child_lock`, `qr_token` (benzersiz, gizli), `sort`.

**plan** — `id`, `household_id`, `name`, `days`, `outages` (text[]: `power|water|gas|comms`), `evacuation` (bool), `season_mode` (`auto|both`), `risks` (jsonb, nullable: risk → `auto|low|mid|high`; null = genel plan), `active`.

**catalog_item** — `id`, `slug`, `name`, `category`, `unit`, `default_priority`, `preferred_source`, `date_type_default` (`STT|TETT|SKT|none`), `check_kind` + `check_interval_days`, `sensitivities` (text[]; bkz. 8.2), `max_storage_c` (nullable), `valve_type` (gaz için), `rule_key` (öneri kuralı), `note`, `household_id` (null = genel katalog; dolu = haneye özel kalem).

**product** — `id`, `catalog_item_id`, `household_id` (nullable), `brand`, `name`, `barcode` (EAN, indeksli), `pack_size`, `pack_unit`, `kcal_per_pack` (nullable), `url` (mağaza), `source` (`manual|openfoodfacts|import`), `image_url`.

**lot** — `id`, `household_id`, `catalog_item_id`, `product_id` (nullable), `location_id`, `quantity`, `unit`, `date_type`, `expires_on` (nullable), `date_precision`, `status` (`active|opened|consumed|discarded|donated|in_bag`), `opened_on`, `use_within_days_after_open`, `acquired_on`, `price`, `order_line_id` (nullable), `note`, `updated_at`, `updated_by`, `version` (senkron için).

**device** — `id`, `household_id`, `name`, `battery_type` (`AA|AAA|18650|USB|builtin`), `battery_count`, `runtime_hours`, `daily_use_hours`.

**target** — `plan_id`, `catalog_item_id`, `quantity`, `unit`, `priority`, `reason`, `trace` (jsonb), `is_override`, `computed_at`.

**check** — `id`, `household_id`, `lot_id` (nullable), `catalog_item_id` (nullable), `kind` (`recharge|battery_test|pressure|sensor_test|kit_review|freeze_test`), `interval_days`, `last_done_on`, `next_due_on`.

**alert** — `id`, `household_id`, `rule`, `subject_type`, `subject_id`, `threshold`, `severity`, `state` (`open|notified|snoozed|acknowledged|resolved`), `first_seen_at`, `last_notified_at`, `snooze_until`, `payload` (jsonb). Benzersiz anahtar: `(household_id, rule, subject_type, subject_id, threshold)`.

**order / order_line** — `order`: `id`, `household_id`, `site`, `order_no`, `ordered_on`, `status`. `order_line`: `id`, `order_id`, `product_id` (nullable), `title`, `quantity`, `amount`, `eta`, `catalog_item_id` (nullable), `received_on`.

**email_action_token** — `token_hash`, `alert_id`, `action`, `expires_at`, `used_at`.

**audit_log** — `household_id`, `user_id`, `entity`, `entity_id`, `change` (jsonb), `at`.

---

## 10. Mimari ve teknoloji

### 10.1 Önerilen yığın

| Katman | Seçim | Neden |
|---|---|---|
| Uygulama | **Next.js (App Router) + TypeScript** | Tek kod tabanında web + API; Vercel'e kolay dağıtım |
| Arayüz | Tailwind CSS + shadcn/ui | Hızlı, erişilebilir bileşenler; karanlık mod |
| Veritabanı | **Postgres (Neon)** + **Drizzle ORM** | Tipli şema ve göçler; ücretsiz katmanla başlanabilir |
| Kimlik | **Better Auth** (e-posta ile sihirli bağlantı ya da tek kullanımlık kod) | Şifresiz giriş; hane davetleri için uygun |
| E-posta | **Resend** + React Email şablonları | Şablonlar kodda; kendi alan adından gönderim (alan adı doğrulaması gerekir) |
| Zamanlanmış işler | **Vercel Cron** → `/api/cron/daily` | Günde bir iş yeterli. Hobby planında cron sayısı ve sıklığı sınırlıdır; güncel limitleri kontrol edin. Alternatif: GitHub Actions `schedule` (UTC çalışır, birkaç dakika gecikebilir) |
| PWA ve çevrimdışı | Serwist (service worker) + Dexie (IndexedDB) | Kurulabilir uygulama, çevrimdışı tur modu, değişiklik kuyruğu |
| Barkod | `BarcodeDetector` API, desteklenmeyen tarayıcılarda ZXing (`@zxing/browser`) yedeği | iOS Safari'de BarcodeDetector olmayabilir; yedek şart |
| Ürün bilgisi | Open Food Facts API v2 (`/api/v2/product/{barkod}`) | Ücretsiz; Türk ürünlerinde kapsama eksik olabilir, sonuçlar `product` tablosunda önbelleğe alınır; özel User-Agent gönderilir |
| Hava durumu (v2) | Open-Meteo | Anahtarsız günlük min/maks tahmini |
| Testler | Vitest (motor ve kurallar), Playwright (mobil görünümde tur modu) | |
| CI | GitHub Actions: lint, tip kontrolü, test, Drizzle göç kontrolü | |

**Alternatif (kendi sunucunda):** Docker Compose ile Next.js + Postgres + bir cron konteyneri. E-posta için SMTP.

### 10.2 Bileşenler

```
[PWA (telefon)] ──► Next.js sunucu işlemleri ──► Postgres
     │  ▲                    │
     │  └── senkron API ◄────┤
     ▼                       ├──► Open Food Facts (barkod, önbellekli)
 IndexedDB                   ├──► Resend (e-posta)
 (çevrimdışı veri + kuyruk)  └──► Open-Meteo (v2)
                     ▲
     Vercel Cron ────┘  /api/cron/daily (CRON_SECRET ile korumalı)
```

### 10.3 Çevrimdışı senkron

- İstemci her değişikliği `{id (UUID), entity, patch, base_version, at}` olarak kuyruğa yazar.
- Sunucu sırayla uygular; `base_version` eskiyse alan bazında birleştirir, aynı alanda çakışma varsa son yazanı alır ve `conflicts` listesine ekler.
- İstemci her senkronda `since` ile değişen kayıtları çeker.
- Lot kimlikleri istemcide üretilir (UUID); çevrimdışı eklenen lotlar sonradan çakışmaz.

### 10.4 Öneri motoru ve kurallar

- `lib/engine/` saf fonksiyonlar: `computeTargets(household, people, pets, devices, plan, params, today) → Target[]`.
- Her kural `rule_key` ile katalog kalemine bağlıdır; yeni kalem eklemek için kural dosyası + katalog satırı yeterli.
- `lib/alerts/` saf fonksiyonlar: `evaluate(state, today) → AlertCandidate[]`; tekilleştirme ve gönderim ayrı katmanda.
- Hem motor hem kurallar zaman bağımlıdır; testlerde `today` dışarıdan verilir.

---

## 11. Ekranlar

Mobil öncelikli; alt sekme çubuğu: **Pano · Envanter · Kesinti · Tur · Liste** (Ayarlar panonun sağ üstünde). Geniş ekranda aynı bölümler sol yan menüdedir; pano, kesinti modu, plan, liste ve ayarlar iki sütun olur (pano 768 px'ten itibaren).

1. **Karşılama (ilk kurulum):** hane adı ve yeri → kişiler → ev özellikleri → konum şablonları (Mutfak dolabı, Mutfak üst dolap, Merdiven altı, Çalışma odası, Kapalı balkon dolabı) → riskler ve süre → ilk öneriler. İsteğe bağlı: "Mevcut tablomu içe aktar".
2. **Pano:** yeni hanede "İlk adımlar" kartı; su ve gıdanın kaç gün yeteceği (kavanozlar) ile hazırlık skoru (genel ve yalnızca Kritik); "Bugün" (tarihi geçenler, zamanı gelen kontroller, önemli uyarılar), tarih çizelgesi (altında tüketilecek ve yenilenecekler) ve kritik eksik kartları; "Daha fazlası" listesinde uyarılar, aile kartı, tarifler, hesabın gerekçesi ve mevsim; arama (büyüteç) ve "+" menüsü (fotoğraf, barkod, elle, fişten toplu ekleme).
3. **Plan ve öneriler:** üstte tek cümle ("58 kalemin 9'u tamam"), altında kritik eksikler (su ve gıda önce), sonra kapalı gelen kategoriler; filtreli bağlantıda (`?goster=kritik|eksik`) kategoriler açıktır. Satırda mevcut / hedef ve eksik; dokununca gerekçe, hesap, "Listeye ekle", hedefi değiştirme ve tercihler açılır. Süre (3 gün · 1 hafta · 2 hafta · 1 ay · 3 ay · 1 yıl · özel) ve senaryo "Planı düzenle" çekmecesindedir. Bütçe, hesabın dayandığı bilgiler ve döner kiler takvimi "Daha fazlası"nda.
4. **Envanter:** arama ve tek "Filtrele" düğmesi (gruplama: kategori ya da konum; kategori, konum, tarih durumu, öncelik, tüketilenler); açık filtreler dokununca kalkan etiketlerdir. Satırda solda ad, miktar ve yer, sağda kalan süre ve tarih; geniş ekranda sütunlu tablo. Lot detayı (geçmişiyle).
5. **Tur modu:** konum seç / QR okut → büyük kartlar → ay/yıl seçici, −/+, taşı, tüketildi; barkodla ekle; tur özeti.
6. **Alışveriş listesi:** mağazaya göre gruplar (geniş ekranda iki sütun), miktar sağda; "Elle ekle" ve "Paylaş" açıkta, siparişler ve alınanlar "⋯" menüsünde; mağazanın "⋯" menüsünde "Sipariş verdim" ve ad değiştirme; "alındı".
7. **Siparişler:** sipariş listesi, teslim günü rozetleri, "teslim alındı → tarihleri gir".
8. **Ayarlar:** hane ve kişiler, konumlar ve QR etiketleri, cihazlar (pilli), katsayılar, mevsim tarihleri, bildirimler, üyeler ve davet, içe/dışa aktarma, hesap. Alt sayfalarda alanlar başlıklı kartlarda, kayıtlar (kişi, konum, cihaz) tek çizgili listede; geniş ekranda iki sütun. Kalıcı silme işlemleri Hesap sayfasının en sonundadır.

---

## 12. Sunucu işlemleri ve API

| İşlem | Tür | Not |
|---|---|---|
| `createHousehold`, `updateHousehold` | sunucu işlemi | |
| `upsertPerson`, `deletePerson` | sunucu işlemi | Silme onay ister |
| `upsertLocation`, `printLocationLabels` | sunucu işlemi | Etiketler PDF döner |
| `upsertPlan`, `recomputeTargets` | sunucu işlemi | |
| `upsertLot`, `moveLot`, `consumeLot` | sunucu işlemi | Çevrimdışı kuyruktan da gelir |
| `POST /api/sync` | route | `{mutations[], since}` → `{applied[], conflicts[], changes[]}` |
| `GET /api/barcode/:ean` | route | Önce yerel `product`, sonra Open Food Facts (önbellekli) |
| `POST /api/import` | route | `.xlsx` / `.csv`; `dryRun=true` önizleme |
| `GET /api/export?format=xlsx` | route | |
| `POST /api/cron/daily` | route | `Authorization: Bearer ${CRON_SECRET}` |
| `GET /api/cron/deprem` | route | `Authorization: Bearer ${CRON_SECRET}`; ~15 dakikada bir (§5.18) |
| `GET /api/email-action/:token` | route | İmzalı, tek kullanımlık |
| `inviteMember`, `acceptInvite` | sunucu işlemi | |

Her sunucu işlemi kullanıcının o haneye üyeliğini ve rolünü doğrular (izleyici yazamaz).

---

## 13. Repo yapısı

```
kiler/
├─ app/
│  ├─ (auth)/giris/
│  ├─ (app)/pano/  envanter/  tur/[konum]/  plan/  liste/  siparisler/  ayarlar/
│  └─ api/  sync/  barcode/[ean]/  import/  export/  cron/daily/  email-action/[token]/
├─ components/            # arayüz bileşenleri (shadcn/ui tabanlı)
├─ lib/
│  ├─ db/                 # schema.ts (Drizzle), client.ts
│  ├─ engine/             # needs.ts, rules/*.ts, gap.ts, score.ts, params.ts
│  ├─ alerts/             # rules/*.ts, evaluate.ts, dedupe.ts, schedule.ts
│  ├─ email/              # templates/*.tsx, send.ts, tokens.ts
│  ├─ offline/            # dexie.ts, queue.ts, sync.ts
│  ├─ barcode/            # scan.ts, openfoodfacts.ts
│  ├─ season/             # calendar.ts, sensitivities.ts, forecast.ts (v2)
│  └─ import/             # xlsx.ts, mapping.ts, parseQuantity.ts
├─ data/seed/
│  ├─ catalog.tr.yaml     # genel katalog (mevcut tablodaki ~100 kalemden türetilir)
│  ├─ params.default.yaml # bölüm 6'daki katsayılar
│  └─ locations.tr.yaml   # konum şablonları
├─ drizzle/               # göçler
├─ public/                # manifest, ikonlar
├─ tests/
│  ├─ engine/             # örnek hane (6.7) ve uç durumlar
│  ├─ alerts/             # eşikler, tekilleştirme, sessiz saatler
│  └─ e2e/                # tur modu, içe aktarma (Playwright, mobil görünüm)
├─ .github/workflows/     # ci.yml (+ isteğe bağlı cron.yml)
├─ .env.example
├─ SPEC.md
└─ README.md
```

### 13.1 Katalog tohum örneği

```yaml
- slug: icme-suyu
  name: İçme suyu
  category: Su
  unit: L
  default_priority: kritik
  preferred_source: Migros
  date_type_default: TETT
  sensitivities: [freeze_damage, sunlight_sensitive, odor_absorbing, heavy]
  check: { kind: kit_review, interval_days: 180 }
  rule_key: water.drinking
  note: "5 L kapalı şişe tercih edilir; açılan şişe aynı gün biter."

- slug: kamp-ocagi-kartus
  name: Gaz kartuşu (kamp ocağı)
  category: Pişirme
  unit: adet
  default_priority: kritik
  date_type_default: SKT
  sensitivities: [heat_sensitive, cold_performance, hazard_child]
  max_storage_c: 50   # etiketteki sınıra göre güncellenir
  valve_type: null    # ürün seçilince ocakla eşleşmeli
  check: { kind: kit_review, interval_days: 365 }
  rule_key: cooking.gas

- slug: bebek-bezi
  name: Bebek bezi
  category: Bebek
  unit: adet
  default_priority: kritik
  date_type_default: none
  rule_key: baby.diapers
  note: "Beden kontrolü 3 ayda bir."

- slug: co-dedektoru
  name: Karbonmonoksit (CO) dedektörü
  category: Isınma
  unit: adet
  default_priority: kritik
  date_type_default: SKT   # sensör ömrü
  sensitivities: []
  check: { kind: sensor_test, interval_days: 30 }
  rule_key: safety.co
  note: "Doğalgaz dedektörü CO dedektörü değildir. Ocağın hemen yanına değil, yatak bölgesine yakın takılır."
```

---

## 14. Kurulum ve ortam değişkenleri

```bash
pnpm install
cp .env.example .env.local     # değerleri doldurun
pnpm db:migrate                # drizzle-kit
pnpm db:seed                   # katalog + katsayılar + konum şablonları
pnpm dev
```

| Değişken | Açıklama |
|---|---|
| `DATABASE_URL` | Postgres bağlantısı (Neon) |
| `BETTER_AUTH_SECRET` | Oturum imzası |
| `BETTER_AUTH_URL` / `APP_URL` | Uygulamanın tam adresi |
| `RESEND_API_KEY` | E-posta gönderimi |
| `EMAIL_FROM` | Gönderen adres (doğrulanmış alan adı) |
| `CRON_SECRET` | `/api/cron/daily` ve `/api/cron/deprem` koruması |
| `EMAIL_ACTION_SECRET` | E-posta düğmelerinin imzası |
| `OFF_USER_AGENT` | Open Food Facts için uygulama adı ve iletişim |
| `DEFAULT_TZ` | `Europe/Istanbul` |

`vercel.json`:

```json
{
  "crons": [{ "path": "/api/cron/daily", "schedule": "0 5 * * *" }],
  "schedules": { "deprem": { "schedule": "*/15 * * * *", "path": "/api/cron/deprem", "requestMethod": "GET" } }
}
```

Günlük iş üç dilimde çalışır (05:00, 07:00, 15:00 UTC). Deprem işi Vercel Schedules ile çalışır; Hobby planında 15 dakikalık sapma payı vardır, yani bildirim depremden en geç ~30 dakika sonra gelir.

---

## 15. Testler ve kabul kriterleri

### 15.1 Öneri motoru

- **AC-ENG-01:** [6.7'deki örnek hane](#67-örnek-hesap-kabul-testinde-kullanılır) için hedefler tablodaki değerlerle birebir aynı (su 105 L, hijyen 42 L, kalori 69.300, gaz 11 kartuş, bez 98, bebek mendili 168, tuvalet kâğıdı 13, kedi kumu 10,5 kg).
- **AC-ENG-02:** Aynı hane 365 günlük planda depolanan su 14 günle sınırlı kalır; arıtma kalemleri hedef listesine eklenir; "döner kiler" takvimi üretilir.
- **AC-ENG-03:** Bebek 12 aylık olunca (`today` ilerletilerek) bez hedefi 6/gün'e düşer ve `AGE_MILESTONE` uyarısı üretilir.
- **AC-ENG-04:** Elle değiştirilen hedef yeniden hesaplamada korunur; "sıfırla" ile varsayılana döner.
- **AC-ENG-05:** Gazlı ocak tanımlıysa CO dedektörü hedefi her senaryoda Kritik.

### 15.2 Envanter ve tur modu

- **AC-INV-01:** "08/2027" girişi 2027-08-31 olarak saklanır, "Ağu 2027" gösterilir, hassasiyet `month`.
- **AC-INV-02:** Plan bitmeden tarihi dolacak lot geçerli stokta sayılmaz, "yakında dolacak" olarak görünür.
- **AC-TOUR-01:** Konum QR'ı okutulunca o konumun lotları açılır; bir lotun tarihini güncellemek en fazla 3 dokunuş.
- **AC-TOUR-02:** Çevrimdışıyken yapılan 5 güncelleme kuyruğa alınır; bağlantı gelince senkronlanır ve sunucuda görünür.
- **AC-TOUR-03:** Bilinen bir barkod okutulunca ürün bilgisi 1 saniye içinde (önbellekten) dolar; bilinmeyen barkodda elle giriş formu açılır.

### 15.3 Uyarılar

- **AC-ALR-01:** Tarihi bugünden 14 gün sonra olan lot için ertesi sabah 08:00 (TR) anlık e-posta gider; aynı lot için 7 gün eşiğine kadar tekrar gönderilmez.
- **AC-ALR-02:** 15 Ekim'de kış hazırlık e-postası, `winter_min_c < 0` olan konumdaki `freeze_damage` lotlarını listeler.
- **AC-ALR-03:** 22:00'de tetiklenen anlık uyarı ertesi gün 08:00'de gönderilir.
- **AC-ALR-04:** E-postadaki "Tüketildi" bağlantısı bir kez çalışır; ikinci tıklamada "bu bağlantı kullanıldı" gösterilir.
- **AC-ALR-05:** Lot tüketilince ilgili `EXPIRY_SOON` uyarısı otomatik çözülür.

### 15.4 İçe aktarma

- **AC-IMP-01:** Mevcut tablonun "Liste" sayfası (başlık 4. satırda, ~100 satır) içe aktarılır; her satır bir katalog kalemine eşlenir ya da yeni kalem olur; rapor eklenen / eşleşen / atlanan sayılarını verir.
- **AC-IMP-02:** "Kontrol" sütunu gün sayısına çevrilir ("6 ayda bir" → 180).
- **AC-IMP-03:** "Siparişler" sayfası sipariş ve satırlara dönüşür; tutar toplamı tablodakiyle aynı.

---

## 16. Güvenlik, gizlilik ve sorumluluk reddi

- **Yetki:** Her okuma ve yazma, kullanıcının haneye üyeliği ve rolüyle doğrulanır. Konum QR token'ı tek başına veri göstermez; giriş gerekir.
- **Asgari veri:** Gerçek ad, tam doğum günü (yetişkinlerde), ilaç adı ya da doz istenmez. Sağlık bilgisi sayılabilecek alanlar (hamilelik, düzenli ilaç, alerji) isteğe bağlıdır.
- **KVKK:** Uygulama başkalarına açılırsa aydınlatma metni, açık rıza (özel nitelikli veri için), veri silme ve dışa aktarma talepleri, yurt dışına aktarım bilgisi (barındırma sağlayıcıları) gerekir.
- **E-posta bağlantıları:** HMAC imzalı, tek kullanımlık, süreli; token'ın yalnızca özeti saklanır.
- **Gizli bilgiler:** Ortam değişkenlerinde; repoda `.env.example` dışında değer bulunmaz.
- **Sorumluluk reddi (uygulamada ve e-postalarda görünür):** Öneriler genel hazırlık amaçlıdır, tıbbi ya da beslenme tavsiyesi değildir. Bebek maması, ek gıdaya geçiş ve ilaçlar için ürün etiketine, doktorunuza ya da eczacınıza danışın. Uygulama ilaç dozu hesaplamaz ve önermez.

---

## 17. Yol haritası

| Aşama | İçerik | Bitti sayılır |
|---|---|---|
| **M0 — İskelet** | Repo, Next.js, Drizzle şeması, Better Auth, CI, Vercel + Neon | Giriş yapılıp boş pano görülüyor |
| **M1 — Envanter + tarih uyarısı (MVP)** | Hane, kişiler, konumlar, katalog tohumu, lotlar (elle), tablo içe aktarma, günlük iş, `EXPIRY_SOON` / `EXPIRED_*` e-postaları | AC-INV-01/02, AC-ALR-01/03/05, AC-IMP-01/02 |
| **M2 — Öneri motoru** | Planlar, kurallar (bölüm 6), hedef / eksik, hazırlık skoru, alışveriş listesi, `MISSING_CRITICAL` | AC-ENG-01…05 |
| **M3 — Tur modu** | PWA kurulumu, QR etiketleri, barkod + Open Food Facts, ay/yıl seçici, çevrimdışı kuyruk | AC-TOUR-01…03 |
| **M4 — Mevsim ve yaş** | Konum iklim profili, hassasiyetler, donma testi görevi, mevsim e-postaları, yaş eşikleri, kontrol görevleri, haftalık özet | AC-ALR-02, AC-ENG-03 |
| **M5 — Paylaşım ve siparişler** | Davet ve roller, sipariş kaydı, teslim günü uyarısı, dışa aktarma, e-posta düğmeleri | AC-ALR-04, AC-IMP-03 |
| **v2** | Open-Meteo don/sıcak tahmini; balkon için IoT sıcaklık sensörü webhook'u (`POST /api/sensors/:location`); Web Push (iOS'ta ana ekrana eklenmiş PWA gerekir) ya da Telegram; etiket fotoğrafından tarih okuma; çok dil | |

---

## 18. Açık kararlar

| Konu | Seçenekler | Varsayılan |
|---|---|---|
| Uygulama adı | Kiler, Erzak, Hazırlık… | Kiler (çalışma adı) |
| Barındırma | Vercel + Neon / kendi sunucu (Docker) | Vercel + Neon |
| Giriş | Sihirli bağlantı / tek kullanımlık kod / Google | Tek kullanımlık kod (mobilde bağlantı açma sorunu yaşamamak için) |
| Plan bitmeden dolacak lot | sayılmaz / kısmen / tam | sayılmaz |
| TETT geçmiş gıda | eksik say / say ama uyar | eksik say, "kontrol edip tüket" uyarısı |
| Depolanan su tavanı | 14 / 30 gün | 14 gün |
| Uyarı kanalları | yalnız e-posta / + Web Push / + Telegram | MVP'de yalnız e-posta |

---

## 19. Kaynaklar

Varsayılan katsayıların ve saklama kurallarının dayandığı kaynaklar. Değerler yuvarlanmış ve ev ölçeğine uyarlanmıştır; uygulamada ayarlanabilir.

**Su**
- Ready.gov — Determine Water Needs: https://www.ready.gov/water
- CDC — How to Create an Emergency Water Supply (mümkünse 2 haftalık stok): https://www.cdc.gov/disasters/foodwater/prepare.html
- Sphere — Water supply standard 1 (içme 2,5–3 L, hijyen 2–6 L, toplam 7,5–15 L): https://sphereprototype.conted.ox.ac.uk/standards/watersupply/accessAndWaterQuantity.html
- Sphere interaktif standartlar (hane başına en az 15 L/kişi/gün): https://interactive.spherestandards.org/
- Alaska DEC — Emergency water supply (çok sıcakta ihtiyaç iki katına çıkabilir; evcil hayvanlar): https://dec.alaska.gov/eh/dw/resources/emergency-water-supply

**Kalori**
- AAFP özeti, Dietary Guidelines for Americans 2020–2025 (yaş ve cinsiyete göre kalori, hamilelik ve emzirme ekleri): https://www.aafp.org/pubs/afp/issues/2021/1100/p533.html

**Bebek uykusu ve oda sıcaklığı**
- The Lullaby Trust — Room temperature (16–20 °C): https://www.lullabytrust.org.uk/safer-sleep-advice/room-temperature/
- South Tees NHS — TOG ve oda sıcaklığı: https://www.southtees.nhs.uk/?p=48625

**Gıda tarihleri (Türkiye)**
- Tarım ve Orman Bakanlığı — Gıda etiketlerinde raf ömrü kılavuzu (STT ve TETT): https://www.tarimorman.gov.tr/GKGM/Duyuru/516/Gida-Etiketlerinde-Raf-Omru-Bilgisinin-Belirlenmesi-Ve-Belirtilmesi-Hakkinda-Kilavuz-Raf-Omrune-Iliskin-Brosur_afis

**Konserve saklama**
- USDA FSIS — Shelf-stable food safety (donan konserveler şişebilir; yüksek sıcaklık): https://www.fsis.usda.gov/es/node/3296
- Oregon State University Extension — Safety of canned food that freezes: https://extension.oregonstate.edu/food/preservation/safety-canned-food-freezes
- Kansas State University — Frozen canned foods (ideal 10–21 °C, bir yıl içinde tüketin): https://www.ksre.k-state.edu/news-and-publications/news/stories/2026/01/food-safety-frozen-canned-foods.html

**Gaz ve karbonmonoksit**
- Makina Mühendisleri Odası — LPG ve piknik tüpü güvenliği: https://www.kmo.org.tr/resimler/ekler/bce191b22f6b84a_ek.pdf?dergi=187
- MEC — bütan/propan kartuş raf ömrü örneği: https://www.mec.ca/en/product/6041-614/mec-butanepropane-450g-fuel-canister
- DSB (Norveç) — Küçük gaz kartuşlarının kullanımı ve saklanması: https://www.dsb.no/en/Safe-everyday-life/Gas-and-flammable-washing/Use-and-storage-of-small-gas-canisters/
- Google Nest — CO alarmı yerleşimi: https://support.google.com/googlehome/answer/9259392

**Teknik**
- Open Food Facts API v2: `https://world.openfoodfacts.org/api/v2/product/{barkod}.json`
- Open-Meteo: https://open-meteo.com/

