import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/app/logo";
import { INVITE_RETENTION_DAYS, INVITE_TTL_DAYS } from "@/lib/services/invites";

/**
 * KVKK aydınlatma metni (6698 sayılı Kanun md. 10) ve çerez bilgisi. Giriş gerektirmez; çalışma zamanı verisi
 * okumadığı için derlemede statik olarak üretilir.
 *
 * DİKKAT: Hukuki inceleme gerekir (veri sorumlusu ve iletişim kanalı dahil).
 */

export const metadata: Metadata = {
  title: "Gizlilik ve KVKK aydınlatma metni",
  description: "Kiler'in hangi kişisel verileri, hangi amaçla ve ne kadar süre işlediği; haklarınız ve çerezler.",
};

const LAST_UPDATED = "25 Aralık 2026";
const CONTROLLER = "yukselono";
const CONTACT_URL = "https://github.com/yukselono";

function ContactLink() {
  return (
    <a href={CONTACT_URL} rel="noopener noreferrer" className="font-medium underline underline-offset-4">
      {CONTACT_URL.replace(/^https:\/\//, "")}
    </a>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}


/** KVKK md. 11/1 (a–ğ) */
const RIGHTS: [string, string][] = [
  ["a", "kişisel verilerinizin işlenip işlenmediğini öğrenme,"],
  ["b", "işlenmişse buna ilişkin bilgi talep etme,"],
  ["c", "işlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme,"],
  ["ç", "yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme,"],
  ["d", "eksik veya yanlış işlenmişse düzeltilmesini isteme,"],
  ["e", "KVKK madde 7'deki şartlar çerçevesinde silinmesini veya yok edilmesini isteme,"],
  ["f", "düzeltme, silme ve yok etme işlemlerinin verilerin aktarıldığı üçüncü kişilere bildirilmesini isteme,"],
  [
    "g",
    "işlenen verilerin münhasıran otomatik sistemlerle analiz edilmesi sonucunda aleyhinize bir sonuç çıkmasına itiraz etme,",
  ],
  ["ğ", "kanuna aykırı işleme sebebiyle zarara uğramanız hâlinde zararın giderilmesini talep etme"],
];

export default function PrivacyPage() {
  return (
    <main className="pt-safe-8 mx-auto max-w-2xl px-4 pb-16">
      <header className="mb-8 space-y-3">
        <Link href="/" className="inline-flex min-h-12 items-center gap-2 font-semibold">
          <LogoMark className="h-10 w-auto" id="gizlilik-logo" />
          Kiler
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Gizlilik ve KVKK aydınlatma metni</h1>
        <p className="text-sm text-muted-foreground">Son güncelleme: {LAST_UPDATED}</p>
      </header>

      <div className="space-y-8 text-sm leading-relaxed [&_li]:ml-5 [&_ul]:list-disc [&_ul]:space-y-1">
        <p>
          Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) madde 10 uyarınca, Kiler uygulamasını
          kullandığınızda kişisel verilerinizin nasıl işlendiğini açıklar. Kiler, evdeki acil durum stoğunu ve son
          tüketim tarihlerini takip etmenize yardım eden bir uygulamadır; reklam göstermez, verilerinizi satmaz ve
          profil çıkarmak için kullanmaz.
        </p>

        <Section id="sorumlu" title="1. Veri sorumlusu">
          <p>
            Veri sorumlusu: {CONTROLLER}
            <br />
            İletişim: <ContactLink />
          </p>
        </Section>

        <Section id="veriler" title="2. İşlenen kişisel veriler">
          <ul>
            <li>
              <strong>Hesap:</strong> e-posta adresiniz ve (girdiyseniz) adınız. Şifre kullanılmaz; girişte e-postanıza
              tek kullanımlık kod gönderilir ve kodun yalnızca özeti saklanır.
            </li>
            <li>
              <strong>Oturum ve güvenlik:</strong> oturumun açıldığı ve son kullanıldığı zaman, tarayıcı/cihaz bilgisi
              (User-Agent) ve IP adresi; size gönderilen e-postaların gönderim kaydı (alıcı, konu, tür, zaman, durum).
              Giriş kodları bu kayda yazılmaz.
            </li>
            <li>
              <strong>Hane bilgileri:</strong> hane adı, ülke, il (hava tahmini için il merkezinin yaklaşık konumu) ve isterseniz
              ilçe (yalnızca planın risk düzeyi için; açık adres istenmez), planda seçtiğiniz riskler, ev
              özellikleri (kat, ısınma, pişirme, balkon, araç), mevsim tarihleri, saklama konumları, pilli cihazlar,
              stok ve son kullanma tarihleri, planlar, alışveriş listesi, siparişler (site, sipariş numarası, tutar),
              girdiyseniz aylık hazırlık bütçesi ve kalemler için tahmini fiyatlar, aile tatbikatı kayıtları (tarih, süre, katılan
              kişi sayısı ve yazdığınız not), deprem sonrası bildirdiğiniz durum (&quot;İyiyim&quot; ya da &quot;Yardım
              lazım&quot; ve zamanı; yalnızca hanenizin üyeleri görür).
            </li>
            <li>
              <strong>Hanedeki kişiler:</strong> takma ad (gerçek ad istenmez), doğum tarihi (yetişkinlerde ay ve yıl
              yeterlidir, bebeklerde gün), cinsiyet, hareket düzeyi, bebek beslenmesi ve günlük mama miktarı, bez
              kullanımı ve bedeni, vejetaryen beslenme tercihi.
            </li>
            <li>
              <strong>Sağlık bilgileri (özel nitelikli kişisel veri):</strong> hamilelik (tahmini doğum tarihi),
              emzirme, düzenli ilaç kullanımı (yalnızca var/yok ve yedek planının doktorla konuşulup konuşulmadığı;
              ilaç adı ve doz istenmez), kısa alerji/beslenme notu. Bu alanlar isteğe bağlıdır ve yalnızca hanede
              açık rıza verildiyse kaydedilir.
            </li>
            <li>
              <strong>Paylaşım:</strong> hane üyelikleri ve rolleri, davet ettiğiniz kişinin e-posta adresi.
            </li>
            <li>
              <strong>Kayıt davet kodu:</strong> Kiler yalnızca davetle açıldığında, giriş sayfasında girdiğiniz kod
              hesabınız açılana kadar e-posta adresinize ayrılır; hesap açılınca kod hesabınızla eşleşir.
            </li>
            <li>
              <strong>Ürün ve fiş fotoğrafları, PDF faturalar (isteğe bağlı):</strong> &quot;Fotoğrafla doldur&quot;u ya da &quot;Fişten
              toplu ekle&quot;yi kullanırsanız çektiğiniz fotoğraflar cihazınızda küçültülür (konum dahil fotoğraf bilgileri
              çıkarılır) ve yalnızca etiketin ya da fişin okunması için gönderilir. Fişte mağaza adresi ya da kart numarasının
              son haneleri gibi bilgiler varsa fotoğrafla birlikte giderler; Kiler fişten yalnızca ürün satırlarını, mağaza adını
              ve alış tarihini kullanır. Seçtiğiniz PDF fatura olduğu gibi (dosya adı hariç) gönderilir: üzerinde yazan ad, adres,
              telefon ve T.C. kimlik ya da vergi numarası gibi bilgiler de birlikte gider; Kiler bunları istemez ve
              kaydetmez. Kiler fotoğrafları, PDF&apos;leri ve okuma sonucunu saklamaz; okunan bilgiler siz kaydedene kadar
              yalnızca ekranda durur. Maliyet sınırı için her okumanın zamanı, hanesi, kullanıcısı ve işlem miktarı kaydedilir.
            </li>
            <li>
              <strong>Tercihler:</strong> bildirim ayarlarınız (anlık e-posta uyarıları, haftalık özet, sessiz saatler,
              anlık bildirim).
            </li>
            <li>
              <strong>Anlık bildirim (isteğe bağlı):</strong> bir cihazda anlık bildirimi açarsanız tarayıcınızın
              oluşturduğu bildirim aboneliği (bildirim hizmetindeki cihaz adresi ve şifreleme anahtarları), kısa cihaz
              etiketi (ör. &quot;Chrome · Android&quot;; tam tarayıcı bilgisi saklanmaz), aboneliğin oluşturulma ve son
              başarılı gönderim zamanı.
            </li>
            <li>
              <strong>Ziyaret istatistiği:</strong> çerez kullanılmadan, anonim olarak: görüntülenen sayfanın adresi
              (davet ve QR etiket belirteçleri, ürün kimlikleri, saklama yeri adları ve sorgu dizesi çıkarılarak), sizi
              yönlendiren site, tarayıcı, işletim sistemi, cihaz türü ve ülke. Tekil ziyaretçiler isteğin bilgilerinden
              üretilen ve her gün sıfırlanan bir özetle sayılır; IP adresi bu amaçla saklanmaz ve istatistik hesabınızla
              ya da hanenizle ilişkilendirilmez.
            </li>
          </ul>
          <p>
            Veriler uygulamadaki formlardan, içe aktardığınız tablolardan ve kullanım sırasında otomatik olarak
            (oturum ve cihaz bilgisi, çerezler) elektronik ortamda toplanır. Evcil hayvan bilgileri kişisel veri
            değildir ancak hane verisiyle birlikte saklanır.
          </p>
        </Section>

        <Section id="amaclar" title="3. İşleme amaçları ve hukuki sebepler">
          <ul>
            <li>
              <strong>Hesabın açılması, girişin sağlanması ve uygulamanın sunulması</strong> (stok önerisi, son
              kullanma tarihi takibi, uyarılar, haftalık özet, hane paylaşımı, dışa aktarma): sözleşmenin kurulması ve
              ifası için gerekli olması (KVKK md. 5/2-c).
            </li>
            <li>
              <strong>Güvenlik ve kötüye kullanımın önlenmesi</strong> (oturum yönetimi, giriş denemelerinin
              sınırlanması, e-posta gönderim kayıtları, hata ayıklama): veri sorumlusunun meşru menfaati (md. 5/2-f)
              ve hukuki yükümlülüklerin yerine getirilmesi (md. 5/2-ç).
            </li>
            <li>
              <strong>Hizmetin iyileştirilmesi</strong> (hangi sayfaların kullanıldığını anonim ziyaret istatistiğiyle
              görmek): veri sorumlusunun meşru menfaati (md. 5/2-f).
            </li>
            <li>
              <strong>Sağlık bilgileri:</strong> yalnızca stok önerisini hesaplamak için (hamilelik ve emzirmede ek
              kalori ve su, düzenli ilaçta yedek planı hatırlatması, alerji/beslenme notu): açık rızanız (md. 6).
              Rıza Ayarlar → Kişiler&apos;de verilir ve istediğiniz zaman geri alınır; geri alınınca bu alanlar
              hanedeki tüm kişilerden silinir ve öneriler onlarsız hesaplanır.
            </li>
          </ul>
          <p>
            Öneriler ve uyarılar otomatik olarak hesaplanır; yalnızca bilgilendirme amaçlıdır, sizin hakkınızda hukuki
            sonuç doğuran bir karar vermez. Öneriler tıbbi ya da beslenme tavsiyesi değildir.
          </p>
        </Section>

        <Section id="aktarim" title="4. Aktarım, hizmet sağlayıcılar ve yurt dışı">
          <p>
            Hane verisi yalnızca o hanenin üyelerine görünür. Kişisel verileriniz, uygulamayı çalıştırmak için
            yararlanılan aşağıdaki hizmet sağlayıcılara (veri işleyen) aktarılır:
          </p>
          <ul>
            <li>
              <strong>Vercel</strong> (uygulamanın barındırılması ve çerezsiz ziyaret istatistiği, Vercel Web Analytics;
              sunucu bölgesi Frankfurt, Almanya; içerik dağıtım ağı küresel).
            </li>
            <li>
              <strong>Neon</strong> (veritabanı; Amazon Web Services Frankfurt bölgesi, Almanya).
            </li>
            <li>
              <strong>Resend</strong> (e-posta gönderimi; AB, İrlanda bölgesi). E-posta adresiniz ve e-postanın
              içeriği bu hizmete iletilir.
            </li>
            <li>
              <strong>Open Food Facts</strong> (barkoddan ürün bilgisi): yalnızca okutulan barkod numarası gönderilir;
              hesabınıza ya da hanenize ait bir bilgi gönderilmez.
            </li>
            <li>
              <strong>Chasing Pink</strong> (yalnızca Ayarlar sayfasının altındaki canlı Kp endeksi rozeti; aynı
              geliştiricinin kuzey ışıkları tahmin sitesi): rozet görseli chasing.pink adresinden yüklenir. Bu sırada
              tarayıcınız bu siteye IP adresinizi ve tarayıcı bilgisini iletir; hangi sayfadan gelindiği gönderilmez,
              hesabınıza ya da hanenize ait bir bilgi paylaşılmaz.
            </li>
            <li>
              <strong>Anthropic</strong> (Claude yapay zekâ modeli; ABD): &quot;Fotoğrafla doldur&quot;u ya da
              &quot;Fişten toplu ekle&quot;yi kullandığınızda o fotoğraflar ya da PDF fatura, hanenizin katalog kalem adları ve günün tarihi;
              &quot;Nottan güncelle&quot;yi kullandığınızda yapıştırdığınız ürün satırları, stoktaki ürünlerinizin adı, miktarı ve son tarihi, fiş ya da faturadan
              gelenlerin belgedeki satırı, katalog kalem adları ve günün tarihi gönderilir. Gıda gününü hesaplamak için stoktaki gıdaların adı, fiş satırı,
              kalemi, paketi ve miktarı, siz bir düğmeye basmadan, ürün başına bir kez gönderilir ve gelen paket ağırlığı ile kalori hanenizde saklanır. Fiş ekranında &quot;Ürünleri ara&quot;ya basarsanız seçili satırların
              yazısı, okunan adı ve fiyatı ile mağaza adı gönderilir; Claude ürün adlarını web aramasıyla arar. &quot;Bilgileri tamamla&quot; ekranında ya da bir ürünün sayfasında aramayı başlatırsanız aynı bilgiler (fişteki yazı ya da ürünün adı, paket boyutu, birim fiyatı, mağaza) seçili kayıtlar için gönderilir; kendi yazdığınız notlar gönderilmez. &quot;Ürün bağlantısı&quot; alanına yapıştırdığınız adres (izleme parametreleri atılarak) ve katalog kalem adları gönderilir; sayfayı Anthropic&apos;in sunucusu açar, IP adresiniz markete iletilmez. Hesabınızdaki adınız, e-posta
              adresiniz ve hane adınız gönderilmez (faturanın üzerinde yazan bilgiler dosyayla birlikte gider). Anthropic&apos;in ticari koşullarına göre API ile gönderilen veriler
              model eğitiminde kullanılmaz; kötüye kullanım denetimi için sınırlı bir süre saklanabilir.
            </li>
            <li>
              <strong>Open-Meteo</strong> (hava tahmini; don, aşırı sıcak ve fırtına uyarıları): sunucumuz günde bir
              kez, seçtiğiniz ilin merkezinin yaklaşık (yaklaşık 10 km&apos;ye yuvarlanmış) koordinatını gönderir. Hesap,
              hane ya da kişi bilgisi gönderilmez; tarayıcınız bu hizmete bağlanmaz.
            </li>
            <li>
              <strong>AFAD ve EMSC</strong> (deprem verisi; AFAD&apos;a ulaşılamazsa Avrupa-Akdeniz Sismoloji Merkezi):
              sunucumuz yaklaşık 15 dakikada bir Türkiye ve çevresindeki son depremleri ister. İstekte yalnızca zaman
              aralığı, bölge sınırları ve en küçük büyüklük vardır; hanenize, konumunuza ya da size ait hiçbir bilgi
              gönderilmez. Depremin hanenize uzaklığı sunucumuzda, il merkezine göre hesaplanır.
            </li>
            <li>
              <strong>Tarayıcınızın anlık bildirim hizmeti</strong> (yalnızca bir cihazda anlık bildirimi açtıysanız):
              tarayıcınıza göre Google (Firebase Cloud Messaging; Chrome ve Android), Apple (Apple Push Notification
              service; Safari, iPhone ve iPad), Mozilla (Firefox) ya da Microsoft (Windows Push Notification Services;
              Edge). Bildirimin içeriği (uyarı başlığı ve kısa açıklaması) cihazınıza özel anahtarla uçtan uca
              şifrelenir; hizmet içeriği okuyamaz, yalnızca şifreli yükü, cihaz adresini ve gönderim zamanını alır.
              Hangi hizmetin kullanılacağını tarayıcınız belirler.
            </li>
          </ul>
          <p>
            Bu sağlayıcıların sunucuları Türkiye dışında bulunduğundan verileriniz yurt dışına aktarılır. Aktarım,
            KVKK madde 9&apos;da öngörülen şartlara uygun olarak yapılır. Kanunen yetkili kamu kurum ve kuruluşlarına,
            talep hâlinde ve yalnızca mevzuatın gerektirdiği ölçüde bilgi verilebilir.
          </p>
        </Section>

        <Section id="sureler" title="5. Saklama süreleri">
          <ul>
            <li>
              <strong>Hesap verileri:</strong> hesabınız açık kaldığı sürece. Hesabınızı sildiğinizde kişisel
              verileriniz hemen silinir; tek üyesi olduğunuz haneler de tüm verisiyle silinir.
            </li>
            <li>
              <strong>Oturumlar:</strong> son kullanımdan itibaren en çok 30 gün; süresi dolan oturum kayıtları
              düzenli olarak silinir.
            </li>
            <li>
              <strong>E-posta gönderim kayıtları:</strong> 180 gün.
            </li>
            <li>
              <strong>Anlık bildirim abonelikleri:</strong> bildirimi kapatana kadar; bildirim hizmeti aboneliğin
              geçersiz olduğunu bildirirse hemen, cihaza 30 gün boyunca hiç ulaşılamazsa düzenli temizlikte silinir.
            </li>
            <li>
              <strong>Hava tahmini önbelleği:</strong> 14 gün (yalnızca yaklaşık koordinat ve tahmin; kişisel veri
              içermez).
            </li>
            <li>
              <strong>Giriş ve onay kodları:</strong> 10 dakika geçerlidir; kullanılınca ya da süresi dolunca silinir.
            </li>
            <li>
              <strong>Davetler:</strong> {INVITE_TTL_DAYS} gün geçerlidir; kabul edilmeyen davetler (e-posta adresiyle)
              süresi dolduktan {INVITE_RETENTION_DAYS} gün sonra silinir.
            </li>
            <li>
              <strong>Kayıt davet kodları:</strong> kod kullanıldıktan, süresi dolduktan ya da iptal edildikten 30 gün
              sonra, ayrıldığı e-posta adresiyle birlikte silinir. Kullanılmayan bir ayırma 24 saat sonra geçersizleşir.
            </li>
            <li>
              <strong>Deprem verisi ve durum bildirimleri:</strong> depremler ve bunlara verilen &quot;İyiyim / Yardım
              lazım&quot; durumları depremden 30 gün sonra silinir.
            </li>
            <li>
              <strong>Fotoğraftan okuma kayıtları:</strong> 90 gün (yalnızca zaman, hane, kullanıcı ve işlem miktarı;
              fotoğraf, PDF ya da okunan bilgi değil).
            </li>
            <li>
              <strong>Hane verisi:</strong> hane silinene kadar. Sağlık bilgileri rıza geri alınınca hemen silinir.
              Hesabınız silindiğinde, diğer üyelerle paylaşılan hanelerdeki değişiklik kayıtlarından kimliğiniz
              kaldırılır.
            </li>
          </ul>
          <p>Silinen veriler, sağlayıcıların teknik yedeklerinden yedekleme süresi dolunca kendiliğinden kalkar.</p>
        </Section>

        <Section id="haklar" title="6. Haklarınız (KVKK md. 11)">
          <p>Veri sorumlusuna başvurarak:</p>
          <ul className="list-none! space-y-1">
            {RIGHTS.map(([letter, text]) => (
              <li key={letter} className="ml-0! flex gap-2">
                <span className="w-5 shrink-0 font-medium">{letter})</span>
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <p>haklarına sahipsiniz.</p>
          <p>Bu hakların çoğunu doğrudan uygulamadan kullanabilirsiniz:</p>
          <ul>
            <li>
              <strong>Verilerinizi indirme:</strong> Ayarlar → Hesap ve gizlilik → &quot;Kişisel verilerim
              (JSON)&quot;; stok listesi için Ayarlar → İçe / dışa aktarma.
            </li>
            <li>
              <strong>Düzeltme:</strong> Ayarlar&apos;daki hane, kişiler ve bildirim sayfaları.
            </li>
            <li>
              <strong>Silme:</strong> Ayarlar → Hesap ve gizlilik → &quot;Hesabımı sil&quot; (e-postanıza gelen kodla
              onaylanır) ya da yalnızca &quot;Haneyi sil&quot;.
            </li>
            <li>
              <strong>Rızayı geri alma:</strong> Ayarlar → Kişiler → sağlık bilgileri rızası.
            </li>
            <li>
              <strong>Oturumları kapatma:</strong> Ayarlar → Hesap ve gizlilik → Oturumlar.
            </li>
          </ul>
          <p>
            Diğer talepleriniz için <ContactLink /> üzerinden veri sorumlusuna ulaşabilirsiniz; kimliğinizin
            doğrulanabilmesi için başvurunuzda hesabınıza kayıtlı e-posta adresini belirtin. Başvurunuz en geç 30 gün içinde ücretsiz olarak sonuçlandırılır.
            Başvurunuzun reddedilmesi, cevabı yetersiz bulmanız ya da süresinde cevap verilmemesi hâlinde Kişisel
            Verileri Koruma Kurulu&apos;na şikâyette bulunabilirsiniz.
          </p>
        </Section>

        <Section id="cerezler" title="7. Çerezler ve cihazdaki depolama">
          <p>
            Kiler yalnızca uygulamanın çalışması için zorunlu çerezleri kullanır. Reklam, analitik ya da izleme çerezi
            yoktur; ziyaret istatistiği çerez ve cihazda depolama kullanmadan tutulur (bkz. 2. bölüm). Bu nedenle çerez
            onayı istenmez.
          </p>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Kullanılan çerezler</caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="p-3 font-medium">
                    Ad
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    Amaç
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    Süre
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                <tr>
                  <td className="p-3 font-mono text-xs break-all">__Secure-better-auth.session_token</td>
                  <td className="p-3">Oturum: giriş yaptığınızı hatırlar.</td>
                  <td className="p-3">30 gün</td>
                </tr>
                <tr>
                  <td className="p-3 font-mono text-xs break-all">__Secure-better-auth.session_data</td>
                  <td className="p-3">Oturum bilgisinin kısa süreli imzalı kopyası (her istekte veritabanına gitmemek için).</td>
                  <td className="p-3">5 dakika</td>
                </tr>
                <tr>
                  <td className="p-3 font-mono text-xs break-all">kiler_hh</td>
                  <td className="p-3">Birden çok haneye üyeyseniz seçili hane.</td>
                  <td className="p-3">1 yıl</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            Çerezler yalnızca Kiler&apos;in kendi alan adına aittir ve tarayıcıdaki betiklerden okunamaz (HttpOnly).
            Ayrıca cihazınızda şunlar tutulur: tema tercihi (yerel depolama), çevrimdışı çalışma için stok verisinin
            kopyası ve gönderilmeyi bekleyen değişiklikler (IndexedDB), uygulama dosyaları ve çevrimdışı açılan
            sayfalar (önbellek). Çıkış yaptığınızda ya da hesabınızı sildiğinizde bu kopyalar silinir. Anlık bildirimi
            açtıysanız bildirim izni ve aboneliği tarayıcınızda tutulur; Ayarlar → Bildirimler&apos;den kapatabilir ya
            da tarayıcının site ayarlarından izni geri alabilirsiniz.
          </p>
        </Section>

        <Section id="degisiklik" title="8. Değişiklikler">
          <p>
            Bu metin güncellenebilir; önemli değişiklikler uygulamada duyurulur. Güncel sürüm her zaman bu sayfadadır.
          </p>
        </Section>
      </div>

      <footer className="mt-10 border-t pt-6">
        <Link href="/ayarlar/hesap" className="inline-flex min-h-12 items-center text-sm font-medium underline underline-offset-4">
          Hesap ve gizlilik ayarlarına git
        </Link>
      </footer>
    </main>
  );
}
