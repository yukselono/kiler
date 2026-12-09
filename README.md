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

- `/gizlilik`: herkese açık aydınlatma metni ve çerez listesi (`app/gizlilik/page.tsx`). Yayından önce
  `[VERİ SORUMLUSU ADI]` ve `[İLETİŞİM E-POSTASI]` doldurulmalı ve metin hukukçuya inceletilmelidir.
- Ayarlar → Hesap ve gizlilik: oturum listesi ve oturum kapatma, "Kişisel verilerim (JSON)"
  (`/api/export/personal`, ek bölümler için `lib/export/personal.ts` içindeki genişletme noktası) ve e-posta kodu
  ile onaylanan hesap silme (`lib/services/account.ts`).
- Sağlık bilgileri (hamilelik, emzirme, düzenli ilaç, alerji/beslenme notu) hane başına açık rıza ister
  (`lib/services/consent.ts`); rıza yokken kaydedilmez ve öneri motoruna gitmez, rıza geri alınınca silinir.
- Oturum süresi 30 gün; e-posta gönderim kayıtları 180 gün saklanır.

## Dağıtım (Vercel + Neon)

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
