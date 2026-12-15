# Yedekleme ve geri yükleme

Neon Free planında zamanlanmış yedek yoktur; zamanda geri dönme penceresi yalnızca 6 saattir.
Bu yüzden `.github/workflows/backup.yml` her gece 04:30'da (Türkiye) uygulamanın şemalarının (`public`, `drizzle`) tam dökümünü alır,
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

   Komut `Public key: age1…` satırını yazar. Bu **açık** anahtardır; gizli değildir. age 1.4 varsayılan
   olarak kuantum sonrası (`age1pq1…`) anahtar üretir; bu anahtarla şifrelenmiş yedeği açmak için de
   age 1.4 veya üstü gerekir.

2. GitHub deposunda **Settings → Secrets and variables → Actions**:
   - **Variables** sekmesi → `BACKUP_AGE_RECIPIENT` = `age1…` (açık anahtar)
   - **Secrets** sekmesi → `BACKUP_DATABASE_URL` = aşağıdaki salt okunur `kiler_yedek` rolünün **havuzsuz**
     bağlantı dizesi. Bunu elle girmeyin; aşağıdaki `pnpm db:yedek-baglantisi` betiği yazar.

3. **Actions → Yedek → Run workflow** ile bir kez elle çalıştırıp dosyanın oluştuğunu görün.

### Salt okunur yedek rolü (Neon)

Yedek, uygulamanın kullandığı sahip rolüyle değil, yalnızca okuyabilen ayrı bir rolle alınır. Böylece
bu dize sızsa bile veritabanına yazılamaz ve Vercel'deki parola döndürüldüğünde yedek bozulmaz.

1. Neon konsolu → **SQL Editor** (üretim dalı, uygulamanın veritabanı) → aşağıdakini çalıştırın. Rol,
   kimsenin bilmediği rastgele bir parolayla açılır; SQL'de parola yoktur, sorgu geçmişine de girmez.

   ```sql
   DO $$
   DECLARE
     sahip text := (SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'household');
     s text;
   BEGIN
     EXECUTE format('CREATE ROLE kiler_yedek LOGIN PASSWORD %L', replace(gen_random_uuid()::text, '-', '') || 'Kx!9');
     EXECUTE format('GRANT CONNECT ON DATABASE %I TO kiler_yedek', current_database());
     FOREACH s IN ARRAY ARRAY['public', 'drizzle'] LOOP
       EXECUTE format('GRANT USAGE ON SCHEMA %I TO kiler_yedek', s);
       EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO kiler_yedek', s);
       EXECUTE format('GRANT SELECT ON ALL SEQUENCES IN SCHEMA %I TO kiler_yedek', s);
       -- Göçlerin ileride açacağı tablolar da okunabilsin
       EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT SELECT ON TABLES TO kiler_yedek', sahip, s);
       EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT SELECT ON SEQUENCES TO kiler_yedek', sahip, s);
     END LOOP;
   END $$;

   -- Kontrol: iki sayı da 0 olmalı
   SELECT
     (SELECT count(*) FROM pg_tables WHERE schemaname IN ('public', 'drizzle')
        AND NOT has_table_privilege('kiler_yedek', format('%I.%I', schemaname, tablename), 'SELECT')) AS okunamayan_tablo,
     (SELECT count(*) FROM pg_sequences WHERE schemaname IN ('public', 'drizzle')
        AND NOT has_sequence_privilege('kiler_yedek', format('%I.%I', schemaname, sequencename), 'SELECT')) AS okunamayan_sira;
   ```

2. Parolayı üretip GitHub'a kaydedin. Konsol, SQL ile açılan rolleri listelemediği için parola konsoldan değil
   betikle verilir. Betik parolayı veritabanının içinde üretir, rolle bağlanıp okuyabildiğini ve yazamadığını
   dener, sonra dizeyi `gh secret set` ile kaydeder; parola ekrana ya da sorgu geçmişine yazılmaz. Üretim
   değişkenleriyle, `.env.local` içermeyen bir klasörden (yalnızca `.vercel/project.json` olan) çalıştırın:

   ```bash
   vercel env run -e production -- sh -c 'cd /proje/klasörü && pnpm db:yedek-baglantisi'
   ```

   Parolayı yenilemek için de aynı komut kullanılır. `DATABASE_URL` Vercel'de "Secret" türündeyse
   `vercel env run` onu çekemez; o durumda komutu `DATABASE_URL` değerini kendiniz vererek çalıştırın.
   Bu rolün parolası uygulamanın sahip rolünden ayrıdır; sahip rolünün parolasını döndürmek yedeği etkilemez.

Rolü kaldırmak için: `DROP OWNED BY kiler_yedek; DROP ROLE kiler_yedek;`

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
