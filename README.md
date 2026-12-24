# Kiler

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/kiler-logo-dark.svg">
  <img src="public/brand/kiler-logo.svg" alt="Kiler" width="240">
</picture>

Hane profiline göre acil durum stoğu öneren, evdeki stoğu son tüketim tarihleriyle birlikte takip eden ve eksikler,
yaklaşan tarihler, mevsim geçişleri için e-posta gönderen, mobil öncelikli bir web uygulaması (PWA).
Ayrıntılı ürün tanımı: [SPEC.md](SPEC.md).

> Kiler resmî bir kurumun önerisi değildir. Hedefler AFAD, Kızılay, FEMA ve benzeri kaynaklardaki genel ilkelerden
> türetilmiş tahminlerdir; ilaç ve tıbbi ihtiyaçlar için hekiminize danışın.

## Hızlı başlangıç (yerel)

Gerekenler: Node.js 24 ve pnpm (`corepack enable`). Docker ya da ayrıca kurulmuş Postgres gerekmez; yerelde gömülü
bir Postgres (`embedded-postgres`) kullanılır.

```bash
pnpm install
cp .env.example .env.local
pnpm dev:local
```

`.env.local` içinde en azından `BETTER_AUTH_SECRET` değerini doldurun (`openssl rand -base64 32`).

`pnpm dev:local` sırasıyla gömülü Postgres'i başlatır (`.data/pg`, port 54329), göçleri uygular, katalog tohumunu
yazar ve `next dev` çalıştırır. Ardından http://localhost:3000 adresini açın:

1. E-posta adresinizi girin. `RESEND_API_KEY` boşken e-posta gönderilmez: giriş kodu terminale yazılır ve
   http://localhost:3000/dev/posta sayfasında görünür.
2. Kurulum sihirbazında haneyi, kişileri ve konumları girin; plan sayfası hedefleri "neden?" açıklamalarıyla gösterir.

Telefonda denemek için bilgisayarla aynı ağdayken `http://<bilgisayarın-yerel-ip>:3000` adresini açın
(kamera ile QR/barkod okuma, tarayıcıların güvenlik kuralı gereği yalnızca `localhost` ya da HTTPS üzerinde çalışır).

## Komutlar

| Komut | Ne yapar |
|---|---|
| `pnpm dev:local` | Gömülü Postgres + göçler + tohum + geliştirme sunucusu |
| `pnpm db:local` | Yalnızca gömülü Postgres'i başlatır |
| `pnpm db:migrate` / `pnpm db:seed` | Göçleri uygular / genel kataloğu yazar (idempotent) |
| `pnpm db:generate` | Şema değişikliğinden göç üretir (`lib/db/schema.ts` → `drizzle/`) |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm test` | Vitest: öneri motoru, uyarı kuralları, e-posta düğmeleri, içe aktarma, senkron, ayarlar ve davetler (bellek içi Postgres, PGlite) |
| `pnpm test:e2e` | Playwright (mobil görünüm): pano/plan, içe aktarma, tur modu, davet ve giriş, e-posta düğmesi. Geçici `e2e-…@example.com` kullanıcıları açar ve sonunda siler; geliştirme sunucusu yoksa kendisi başlatır |
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript |
| `pnpm cron:daily` | Günlük işi sunucusuz çalıştırır (hedefler → uyarılar → e-postalar) |
| `pnpm params:dump` | Motor katsayılarını yazdırır |
| `pnpm brand` | Logo, PWA simgeleri ve favicon'u `lib/brand.ts`'ten yeniden üretir |
| `pnpm vapid` | Anlık bildirim (Web Push) için VAPID anahtar çifti üretir ve yazdırır (bkz. Anlık bildirim) |

## Yapı

```
app/
  (auth)/giris            e-posta + tek kullanımlık kodla giriş
  kurulum/                ilk kurulum sihirbazı
  (app)/pano              hazırlık skoru, bu hafta, uyarılar, tarih zaman çizelgesi
  (app)/plan              senaryolar, hedefler, "neden?" izleri, elle değiştirme
  (app)/envanter          kalem → ürün → lot; lot ayrıntısı ve geçmişi
  (app)/tur               tur modu (QR, barkod, çevrimdışı kuyruk)
  (app)/liste, siparisler alışveriş listesi ve sipariş kaydı
  (app)/ayarlar           hane, kişiler, konumlar, bildirimler, paylaşım, içe/dışa aktarma
  api/cron/daily          günlük iş (CRON_SECRET ile korumalı)
  api/email-action/[token] e-postadaki tek kullanımlık düğmeler
  api/sync, api/barcode   çevrimdışı senkron, Open Food Facts
lib/
  engine/                 öneri motoru (saf fonksiyonlar)
  alerts/                 uyarı kuralları, tekilleştirme, zamanlama (saf)
  services/               veritabanı işlemleri (plan, envanter, liste, sipariş, uyarı, bildirim)
  offline/, sync/         Dexie (IndexedDB) kuyruğu ve sunucu birleştirme
  import/, export/        xlsx/csv içe ve dışa aktarma
  email/                  React Email şablonları; Resend ya da geliştirici posta kutusu
data/                     katalog ve katsayı tohumları
tests/                    Vitest ve Playwright testleri
```

## E-posta ve günlük iş

- `RESEND_API_KEY` boşsa e-postalar gönderilmez; `email_log` tablosuna yazılır, terminalde ve `/dev/posta`
  sayfasında görünür. `/dev/posta` üretim derlemesinde kapalıdır.
- Günlük iş her hane için hedefleri yeniden hesaplar, kuralları değerlendirir ve e-postaları dağıtır: anlık uyarılar
  (sessiz saatlere uyarak; kritik eksikler günde en fazla bir e-posta), haftalık özet (varsayılan pazar 10:00).
- E-postadaki "Tüketildi", "7 gün ertele", "Listeye ekle" ve "Abonelikten çık" düğmeleri tek kullanımlıktır, 7 gün
  geçerlidir; bağlantı önce bir onay sayfası açar, işlem onaydan sonra yapılır.
- `vercel.json` günlük işi UTC 05:00, 07:00 ve 15:00'te (Türkiye 08:00, 10:00, 18:00) çağırır: sabah değerlendirme,
  pazar özeti ve teslim günü akşamki "Sipariş geldi mi?" e-postası için. Vercel Cron, `CRON_SECRET` tanımlıysa
  isteği `Authorization: Bearer <CRON_SECRET>` başlığıyla gönderir.
- Vercel dışında: `.github/workflows/cron.yml` (depo değişkeni `KILER_URL` + gizli `CRON_SECRET` tanımlanınca
  çalışır) ya da sunucuda sistem cron'u ile `pnpm cron:daily`.

Elle tetiklemek için:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/daily
```

## PWA ve çevrimdışı

Service worker (Serwist) yalnızca üretim derlemesinde kaydedilir; geliştirmede `localhost` üzerinde kalıcı bir
service worker bırakmamak için kapalıdır. Kurulabilirliği ve çevrimdışı davranışı denemek için:

```bash
pnpm build && pnpm start
```

Tur modu verisi cihazda IndexedDB'de tutulur; çevrimdışı yapılan değişiklikler kuyruğa alınır ve bağlantı gelince
`/api/sync` ile eşitlenir (alan bazında son yazan kazanır, çakışmalar gösterilir).

## Gizlilik (KVKK)

- `/gizlilik`: herkese açık aydınlatma metni ve çerez listesi (`app/gizlilik/page.tsx`; veri sorumlusu ve iletişim
  `CONTROLLER` / `CONTACT_URL` sabitlerinde). Metin hukukçuya inceletilmelidir.
- Ayarlar → Hesap ve gizlilik: oturum listesi ve oturum kapatma, "Kişisel verilerim (JSON)"
  (`/api/export/personal`, ek bölümler için `lib/export/personal.ts` içindeki genişletme noktası) ve e-posta kodu
  ile onaylanan hesap silme (`lib/services/account.ts`).
- Sağlık bilgileri (hamilelik, emzirme, düzenli ilaç, alerji/beslenme notu) hane başına açık rıza ister
  (`lib/services/consent.ts`); rıza yokken kaydedilmez ve öneri motoruna gitmez, rıza geri alınınca silinir.
- Oturum süresi 30 gün; e-posta gönderim kayıtları 180 gün saklanır.

## Dağıtım (Vercel + Neon)

Üretim dağıtımı bekleyen göçleri ve genel katalog tohumunu otomatik uygular; günlük şifreli yedeğin kurulumu ve
geri yükleme adımları için [docs/yedekleme.md](docs/yedekleme.md).

1. Neon'da bir veritabanı oluşturun; bağlantı dizesini `DATABASE_URL` olarak tanımlayın.
2. Vercel projesinde ortam değişkenlerini girin (bkz. `.env.example`): `DATABASE_URL`, `BETTER_AUTH_SECRET`,
   `BETTER_AUTH_URL` ve `APP_URL` (ör. `https://kiler.example.com`), `RESEND_API_KEY`, `EMAIL_FROM`,
   `CRON_SECRET`, `EMAIL_ACTION_SECRET`, `OFF_USER_AGENT`, `DEFAULT_TZ`.
3. Göçleri ve tohumu üretim veritabanına uygulayın:

   ```bash
   DATABASE_URL="postgres://…neon…" pnpm db:migrate
   DATABASE_URL="postgres://…neon…" pnpm db:seed
   ```

4. Dağıtın. Cron işleri `vercel.json`'dan okunur.

Üretimde `RESEND_API_KEY` ve doğrulanmış bir gönderen alan adı gerekir; aksi halde giriş kodları gönderilemez.

## CI

`.github/workflows/ci.yml`: bağımlılıklar → Drizzle göç kontrolü (şema ile göçler uyumlu mu) → lint → tip kontrolü →
Vitest → derleme → Playwright (Chromium, mobil görünüm). CI, Postgres'i servis konteyneri olarak çalıştırır.

## Kayıt modu ve kötüye kullanım sınırları

- **Kayıt modu (`SIGNUP_MODE`):** `open` (varsayılan) herkesin e-posta koduyla hesap açmasına izin verir.
  `invite` ile giriş kodu yalnızca hesabı ya da bekleyen (süresi dolmamış) daveti olan adreslere gönderilir ve
  davetsiz hesap açılamaz. Diğer adreslere de aynı yanıt döner (adres var mı anlaşılmasın); kod gönderilmez.
- **Kayıt davet kodları:** `SUPERADMIN_EMAILS` (virgülle ayrılmış adresler) yöneticileri belirler; yöneticiler
  Ayarlar → Yönetim → Davet kodları'ndan sınırsız tek kullanımlık kod üretir (7, 30 ya da 90 gün geçerli; yalnızca
  özeti saklanır). `invite` modunda yeni hesap şu üç yoldan biriyle açılır: yönetici adresi, bekleyen hane daveti ya
  da giriş sayfasında girilen kod. Kod, giriş kodu gönderilmeden önce adrese 24 saatliğine ayrılır ve hesap açılınca
  kullanılmış sayılır. Davet bağlantısı: `/giris?kod=XXXX-XXXX-XXXX`.
- **Giriş kodu sınırları:** aynı adrese 60 saniyede bir, saatte en çok 5, 24 saatte en çok 10 kod. Tüm adreslere
  24 saatte gerçekten gönderilen giriş kodu sayısı `OTP_DAILY_CAP`'i (varsayılan 80) aşmaz; Resend'in ücretsiz
  planındaki günlük 100 e-postadan uyarı ve davetlere yer kalır. Sınıra takılan istek sessizce atlanır ve sunucu
  günlüğüne adres yazılmadan nedeniyle not edilir.
- **IP başına sınır:** Better Auth sayaçları veritabanındaki `rate_limit` tablosunda tutulur (sunucusuz kopyalar
  arasında ortak); giriş kodu isteği IP başına 10 dakikada 5, kod doğrulama 10 dakikada 10. Sınır yalnızca üretim
  derlemesinde etkindir.
- **Diğer sınırlar:** barkod araması kullanıcı başına dakikada 60, günde 500 (`app_rate_limit`); davet hane başına
  ve davet eden kişi başına (tüm haneleri) 24 saatte 20; kullanıcı başına en çok 5 sahip olunan hane. İçe aktarılan
  `.xlsx` dosyası açılmadan önce ZIP bombasına karşı denetlenir (en çok 2000 parça, 40 MB açılmış veri, parça başına
  25 MB, 100:1 sıkıştırma oranı) ve en çok 5.000 dolu satır okunur.
- **Davetler:** davet yalnızca davetin gönderildiği e-posta adresiyle giriş yapmış hesapla kabul edilir. Davet
  e-postasının konusu sabittir; hane ve kişi adları yalnızca gövdede görünür.

## Fotoğraftan etiket okuma (Claude)

- Turda **Ürün ekle → Fotoğrafla doldur**: 1–3 fotoğraf cihazda küçültülür (en uzun kenar 1568 px, JPEG, EXIF
  yok) ve `POST /api/urun-oku`'ya gider. Sunucu `claude-haiku-5-5`'i yapılandırılmış çıktıyla çağırır
  (`lib/ai/label.ts`): ad, marka, barkod, paket, kalori, SKT/TETT/STT ve hanenin katalog kalemi. Sonuç doğrulanır
  (barkod kontrol hanesi, takvimde olmayan tarih vb. atılır) ve formu doldurur; kullanıcı kontrol edip kaydeder.
- Model: `AI_LABEL_MODEL` (`claude-haiku-5-5` varsayılan, okuma başına ~0,2 sent; `claude-sonnet-5-5` daha güçlü
  okuma, ~3 sent). Sonnet seçilince sunucu tarafı yedek model açılır (`server-side-fallback-2026-07-01`,
  `fallbacks: "default"`); Haiku 5.5'te yedek yoktur, ret "okunamadı" olarak gösterilir.
- `ANTHROPIC_API_KEY` yoksa düğme görünmez. Maliyet sınırları: hane başına 24 saatte `AI_HOUSEHOLD_DAILY_LIMIT`
  (30), tüm haneler için `AI_DAILY_CAP` (150), kullanıcı başına dakikada 6 istek. Her çağrı `ai_usage`'a belirteç
  sayısıyla yazılır (90 gün). Fotoğraf ve okuma sonucu saklanmaz. Konsolda ayrıca aylık harcama sınırı koyun.
- Gıdaların paket bilgisi (`lib/ai/food.ts`): pano açılınca, stokta bilgisi alınmamış gıda varsa `POST /api/gida-bilgisi`
  bunları 40'arlı gruplarla `claude-sonnet-5-6`'ya sorar (model sabittir, `AI_LABEL_MODEL`'den etkilenmez) ve
  `food_fact`te saklar; her ürün bir kez sorulur. Aynı kotadan düşer, hane başına günde en çok 10 istek.
- Anahtarı Vercel'e ve `.env.local`'a yazmak için: `./scripts/set-anthropic-key.sh` (anahtar ekranda görünmez).

## İşletim

### Günlük iş (`/api/cron/daily`)

- Vercel Cron UTC 05:00, 07:00 ve 15:00'te çağırır (`maxDuration` 300 sn). Her hane **günde bir kez**
  değerlendirilir: hanenin yerel bugünü `last_evaluated_on` ise (cron ya da pano zaten değerlendirdiyse) atlanır;
  07:00 ve 15:00 çalıştırmaları çoğunlukla yalnızca dağıtır.
- Haneler 3'erli eşzamanlılıkla işlenir; 240 sn'den sonra yeni haneye başlanmaz (`deferred`). En uzun süredir
  dağıtılmamış haneler önce gelir, yarım kalan çalıştırma hep aynı haneleri aç bırakmaz.
- **Tekrar gönderim koruması:** dağıtım `(hane, dilim)` kilidiyle tekildir (`dispatch_claim`; dilim = UTC tarih +
  çalıştırma saati, ör. `2026-12-09@05`). Vercel'in iki kez tetiklemesi, GitHub Actions ya da elle çağrı aynı
  dilimde ikinci kez e-posta göndermez. Gönderim kaydı e-postadan önce yazılır; gönderim başarısız olursa geri alınır,
  süreç gönderimden sonra çökerse e-posta yeniden gönderilmez (en fazla bir kez). Resend'e ayrıca
  `Idempotency-Key` gönderilir. Saatleri değiştirirseniz `vercel.json` ile `DISPATCH_WINDOWS_UTC`'yi
  (`lib/services/notify.ts`) birlikte güncelleyin.
- Yanıt ve günlük satırı kişisel veri içermez:
  `[cron] slot=… households=… evaluated=… skipped=… deferred=… dispatched=… emails=… … ms: load=… eval=… dispatch=… purge=… total=…`.
  JSON yanıtı aynı sayıları ve `ms` sürelerini içerir; hata ya da erteleme varsa durum 207'dir.
- `ADMIN_EMAIL` tanımlıysa hata, erteleme ya da gönderilemeyen e-posta olduğunda kısa bir uyarı gider (en fazla 6
  saatte bir).

### Temizlik

Günlük iş günde bir kez, küçük partiler hâlinde (idempotent) siler: süresi 7 günden önce dolmuş e-posta düğmesi
belirteçleri, süresi geçmiş giriş doğrulamaları ve oturumlar, 180 günden eski `email_log` kayıtları, 180 gündür
görülmeyen çözülmüş/onaylanmış uyarılar (gönderim kayıtlarıyla), 30 günden eski "bulunamadı" barkod önbelleği, 30
günden eski dağıtım kilitleri, 14 günden eski hava tahmini önbelleği ve 30 gündür hiç ulaşılamayan (10+ hata) anlık
bildirim abonelikleri. Yeni tablo: `lib/services/purge.ts` → `purgeTargets`.

### E-posta teslimi

- Tüm bildirimlerde `List-Unsubscribe` ve `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058) başlıkları
  vardır: posta istemcisinin "abonelikten çık" düğmesi onay sayfası olmadan çalışır. Abonelikten çıkma bağlantısı
  180 gün geçerlidir ve tekrar kullanılabilir (diğer düğmeler tek kullanımlık, 7 gün).
- `EMAIL_REPLY_TO` tanımlıysa tüm e-postalara Reply-To eklenir (gönderen alan adında MX kaydı yoksa gereklidir).
- **Resend webhook kurulumu (elle):** Resend → Webhooks → *Add endpoint*: `https://<alan-adı>/api/webhooks/resend`,
  olaylar `email.bounced`, `email.complained` (isteğe bağlı `email.suppressed`). İmza anahtarını (`whsec_…`)
  Vercel'de `RESEND_WEBHOOK_SECRET` olarak tanımlayıp yeniden dağıtın. Kalıcı geri dönen adreslere hiç, şikâyet eden
  adreslere yalnızca kullanıcının istediği giriş kodu gönderilir (`email_suppression`; kayıtta durum `suppressed`).

### Ortam, gözlem ve veritabanı

- Sunucu açılışında (`instrumentation.ts`) ortam doğrulanır; eksik/hatalı değişkenlerin yalnızca adları tek satırda
  yazılır (bkz. `.env.example`). `next build` sırasında doğrulama yapılmaz. Üretim dağıtımında geliştirici posta
  kutusu kapalıdır, anahtarsız e-posta başarısız sayılır ve e-posta düğmeleri imza anahtarı olmadan oluşturulmaz.
- Sunucu hataları tek satırlık JSON olarak yazılır (`event: "request_error"`: rota, yöntem, digest, hata adı/mesajı;
  sorgu dizgisi ve yoldaki belirteçler gizlenir).
- `GET /api/health` → `{ ok, db: "up" | "down", ms }` (veritabanına `SELECT 1`, 3 sn sınır; kapalıysa 503,
  önbelleğe alınmaz). Neon uykudaysa her çağrı veritabanını uyandırır: izleme aralığını kısa tutmayın.
- Postgres havuzu: bağlantı 10 sn, boşta 10 sn, sorgu 30 sn (`DATABASE_STATEMENT_TIMEOUT_MS`). Neon'un havuzlu
  (`-pooler`) adresi başlangıç parametresi kabul etmediğinden orada sorgu sınırını bir kez rol düzeyinde ayarlayın:
  `ALTER ROLE <rol> SET statement_timeout = '30s';`

## Acil durum özellikleri

- **Kaç gün dayanırız?** Panonun başlığı su ve gıdanın kaç gün yeteceğini söyler; gaz, pil ve şarj kavanozlarda ve
  notta görünür (`lib/autonomy-view.ts`). Her etkin planın hesabı ve ilk biten kaynak "Daha fazlası" altındadır
  (`lib/engine/autonomy.ts`).
- **Kesinti modu (`/kesinti`)**: kesinti türü seçilir (elektrik, su, doğalgaz, iletişim, deprem); yapılacaklar,
  kişi başı günlük pay, önce tüketilecekler, powerbank bütçesi ve önemli numaralar. Kesinti oturumu yalnızca
  cihazda tutulur. Pano açıldığında `/kesinti` ve `/aile-karti` sayfaları service worker önbelleğine
  (`kiler-acil`) alınır; bağlantı yokken de açılır.
- **Tüket modu (`/tuket`)**: barkod okutulur, ürünün son tarihi en yakın lotundan düşülür (varsayılan 1 paket).
  Çevrimdışı çalışır, değişiklik eşitleme kuyruğuna yazılır; "Geri al" ile geri alınabilir.
- **Döner kiler otomatik pilotu** (Ayarlar → Döner kiler): her ayın ilk açılışında o ayın döner kiler
  miktarları alışveriş listesine eklenir (ayda bir kez).
- **Takvim beslemesi** (Ayarlar → Takvim): kişiye özel, gizli bir ICS bağlantısı (`/api/takvim/<belirteç>.ics`).
  Belirteç yalnızca özetiyle saklanır; yenilenince eski bağlantı çalışmaz.
- **Kağıt yedek** (`/api/yazdir?tur=envanter|canta|aile-karti`): konum konum envanter, 72 saatlik çanta listesi
  ve aile acil durum kartı PDF'leri.
- **Aile acil durum kartı (`/aile-karti`)**: toplanma alanı, il dışı irtibat kişisi, vana ve sigorta yerleri,
  önemli numaralar ve deprem hazırlığı kontrolleri.

Yeni ortam değişkeni yoktur. Bu özellikler yeni tablolar (`calendar_feed`, `family_card`) ve `household`
tablosuna iki sütun ekler; dağıtımdan önce `pnpm db:migrate` çalıştırın. Çevrimdışı açılışı denemek için
`pnpm build && pnpm start` ile panoyu bir kez çevrimiçi açın, sonra ağı kapatıp `/kesinti`'ye gidin.

## Anlık bildirim, hava durumu, tarifler ve bütçe

### Anlık bildirim (Web Push)

- Standart Web Push (RFC 8030 / 8291 / 8292), ek bağımlılık olmadan `node:crypto` ile (`lib/push/`): VAPID ES256
  imzası ve `aes128gcm` şifreleme. Bildirimin içeriği cihaza özel anahtarla şifrelenir; tarayıcının bildirim
  hizmeti (Google FCM, Apple, Mozilla, Microsoft) içeriği göremez.
- **Kurulum:** `pnpm vapid` bir anahtar çifti yazdırır. `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` ve `VAPID_SUBJECT`
  (`mailto:` ya da `https:` adresi) değerlerini Vercel'de (Production + Preview) ve yerelde `.env.local`'da tanımlayın,
  yeniden dağıtın. Özel anahtarı paylaşmayın. Anahtarlar yoksa özellik kapalıdır; Ayarlar → Bildirimler bunu söyler,
  e-posta bildirimleri etkilenmez. Anahtar çiftini değiştirirseniz kayıtlı cihazlar çalışmaz; kullanıcılar anlık
  bildirimi yeniden açmalıdır.
- Kullanıcı Ayarlar → Bildirimler'de "Bu cihaza anlık bildirim gönder"i açar (izin istenir, abonelik
  `push_subscription` tablosuna yazılır) ve deneme bildirimi gönderebilir. iPhone/iPad'de yalnızca ana ekrana
  eklenmiş uygulamada çalışır (iOS 16.4+). Service worker yalnızca üretim derlemesinde olduğundan yerelde
  `pnpm build && pnpm start` ile deneyin.
- Günlük iş, anlık kanaldaki uyarıları e-postaya ek olarak bildirim olarak da gönderir: aynı tekrar ve sessiz saat
  kuralları, üye başına "Kritik uyarıları gönder" ayarı, alıcı başına tek bildirim (aynı etiketle
  öncekinin yerine geçer), TTL 24 saat, yük en çok 3000 bayt. 404/410 dönen abonelik silinir, diğer hatalar sayacı
  artırır ve gönderim bir sonraki dilimde yeniden denenir.

### Hava durumu uyarıları (Open-Meteo)

- Ayarlar → Hane'de il seçilir (81 il, `data/provinces.tr.ts`); hanenin `lat/lon` alanına il merkezinin koordinatı
  yazılır. Coğrafi kodlama hizmeti kullanılmaz; eski serbest metin kayıtlarında il adı tanınırsa o kullanılır.
- Günlük iş, değerlendirmeden önce her farklı 0,1°'ye yuvarlanmış koordinat için günde bir kez
  `api.open-meteo.com` tahminini (7 gün; en düşük/en yüksek sıcaklık, rüzgâr, yağış) çeker ve `weather_cache`
  tablosuna yazar (anahtar gerekmez; en fazla 30 sn, hatalar sonraki çalıştırmada yeniden denenir).
- Kurallar (bugün ve sonraki 2 gün): `FROST_FORECAST` (en düşük ≤ 0 °C), `HEAT_FORECAST` (en yüksek ≥ 33 °C),
  `STORM_FORECAST` (rüzgâr ≥ 60 km/sa ya da yağış ≥ 50 mm). Don ve sıcak uyarısı riskli konumda ürün varsa (ya da
  ≤ −5 °C / ≥ 38 °C ise) anlık, değilse yalnızca haftalık özettedir; fırtına her zaman anlıktır.

### Tarifler ve bütçe

- **Bu hafta ne pişirsek? (`/tarifler`)**: `data/recipes.tr.ts`'teki 26 basit kiler tarifi eldeki stoğa göre
  sıralanır (stoktaki malzeme + 60 gün içinde tarihi dolanları kullananlar önce). Panoda ilk iki tarif, kesinti
  modunda çevrimdışı veriden ocaksız ve az sulu öneriler görünür.
- **Bütçeyle tamamlama (`/plan/butce`)**: aylık hazırlık bütçesiyle eksiklerin ay ay alım planı (önce Kritik, sonra
  bir günlük karşılama maliyeti düşük olan) ve ay sonu hazırlık skoru. Fiyat: son siparişteki tutar, yoksa kullanıcının
  tahmini; katalogda varsayılan fiyat yoktur, fiyatı bilinmeyenler ayrı listelenir. "Bu ayı listeye ekle" alışveriş
  listesine ekler (tekrar basmak çoğaltmaz).

Bu özellikler yeni tablolar (`push_subscription`, `weather_cache`), `household.monthly_budget`,
`catalog_pref.price_estimate` sütunları ve `alert_delivery.channel` için `push` değeri ekler; dağıtımdan önce
`pnpm db:migrate` çalıştırın.
