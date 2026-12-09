# Yedekleme ve geri yükleme

Neon Free planında zamanlanmış yedek yoktur; zamanda geri dönme penceresi yalnızca 6 saattir.
Bu yüzden `.github/workflows/backup.yml` her gece 04:30'da (Türkiye) veritabanının tam dökümünü alır,
[age](https://age-encryption.org) ile **sizin açık anahtarınıza** şifreler ve GitHub Actions'a 30 gün
saklanacak bir yedek dosyası (artifact) olarak yükler. Depo herkese açık olduğu için dosyalar şifresiz
hiçbir yere yazılmaz; şifreyi yalnızca sizdeki özel anahtar çözer.

## Bir kez kurulum

1. Anahtar çifti oluşturun (özel anahtar yalnızca sizin bilgisayarınızda, parola yöneticinizde
   ve tercihen çevrimdışı bir kopyada durmalı):

   ```bash
   brew install age
   age-keygen -o ~/kiler-yedek-anahtari.txt
   ```

   Komut `Public key: age1…` satırını yazar. Bu **açık** anahtardır; gizli değildir.

2. GitHub deposunda **Settings → Secrets and variables → Actions**:
   - **Variables** sekmesi → `BACKUP_AGE_RECIPIENT` = `age1…` (açık anahtar)
   - **Secrets** sekmesi → `BACKUP_DATABASE_URL` = Neon'un **havuzsuz** bağlantı dizesi
     (Vercel'deki `DATABASE_URL_UNPOOLED` ile aynı biçim). Mümkünse Neon'da yalnızca okuma yetkili
     ayrı bir rol açıp onun dizesini kullanın.

3. **Actions → Yedek → Run workflow** ile bir kez elle çalıştırıp dosyanın oluştuğunu görün.

## Geri yükleme

```bash
# 1) Actions → Yedek → ilgili çalıştırma → Artifacts'tan kiler-….dump.age dosyasını indirin (zip içinde gelir)
unzip kiler-*.zip
# 2) Şifreyi çözüp boş bir veritabanına (ör. yeni bir Neon dalı) yükleyin
age --decrypt --identity ~/kiler-yedek-anahtari.txt kiler-….dump.age > kiler.dump
pg_restore --no-owner --no-privileges --clean --if-exists --dbname "$HEDEF_DATABASE_URL" kiler.dump
rm kiler.dump
```

Üretim veritabanının üzerine yazmadan önce yedeği bir Neon dalına (branch) yükleyip uygulamayı o dala
bağlayarak deneyin. Yılda bir kez geri yükleme provası yapmanız önerilir.

## Göçler

Üretim dağıtımında `pnpm build:vercel` önce `scripts/deploy-migrate.ts` ile bekleyen göçleri uygular
ve genel katalog tohumunu yazar (yalnızca `VERCEL_ENV=production`; önizleme dağıtımları veritabanına dokunmaz). Göçler yalnızca
ekleyici yazılmalıdır (yeni tablo/sütun; sütun silme veya yeniden adlandırma iki ayrı sürümde yapılır).
