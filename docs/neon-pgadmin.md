# Neon bazasına qoşulmaq və pgAdmin 4-də baxmaq (addım-addım)

Nəticə: kompüterindəki Market AI məlumatı öz bazası əvəzinə Neon-dakı (internetdəki) bazada saxlayır. Sistemdən əlavə etdiyin hər şey, o cümlədən Import səhifəsindən yüklənən Excel/CSV/SQL faylları, Neon-a yazılır. pgAdmin 4 ilə də həmin bazaya baxa bilirsən.

Təxminən 15 dəqiqə çəkir.

---

## 1. Neon-da layihə açmaq

1. https://neon.com → **Sign up** (GitHub və ya Google hesabı ilə).
2. **Create project**:
   - Project name: `market-ai`
   - Postgres version: **17**
   - Region: **AWS Europe Central 1 (Frankfurt)**
3. Layihə açılandan sonra sol menyuda **SQL Editor** bölməsinə keç. Yuxarıda baza olaraq `neondb` seçili olsun.
4. Aşağıdakı 3 sətri yaz və **Run** bas. `BURAYA_UZUN_SIFRE` əvəzinə öz şifrəni yaz: **ən azı 20 simvol, yalnız hərf və rəqəm** (məsələn `MarketAi2026Baku7xQ93kLp`).

   ```sql
   CREATE ROLE market_ai_app WITH LOGIN PASSWORD 'BURAYA_UZUN_SIFRE' NOBYPASSRLS;
   GRANT market_ai_app TO neondb_owner;
   CREATE DATABASE market_ai OWNER market_ai_app;
   ```

   Proqram bu ayrıca istifadəçi ilə qoşulur. Belə olanda şirkətlərin məlumatı bir-birindən qorunur.

## 2. Qoşulma linkini hazırlamaq

1. Sol menyu → **Dashboard** → **Connect** düyməsi.
2. **Connection pooling** açarını **söndür**, yəni host adında `-pooler` olmasın.
3. Linkdən yalnız **host** hissəsini götür: `@` ilə `/` arasındakı hissədir, məsələn `ep-cool-name-123456.eu-central-1.aws.neon.tech`.
4. Öz linkini yığ:

   ```
   postgresql://market_ai_app:BURAYA_UZUN_SIFRE@HOST/market_ai?sslmode=require
   ```

5. Elə həmin **Connect** pəncərəsində `neondb_owner` istifadəçisinin şifrəsini də gör və qeyd et (göz işarəsi və ya **Show password**). Bu şifrə pgAdmin üçün lazım olacaq.

## 3. Market AI-ı Neon-a qoşmaq

1. `market-ai` qovluğunda `.env` faylını Notepad ilə aç.
2. `DATABASE_URL=` sətrini tap və 2-ci addımdakı linklə əvəz et:

   ```
   DATABASE_URL=postgresql://market_ai_app:BURAYA_UZUN_SIFRE@HOST/market_ai?sslmode=require
   ```

   Faylı saxla. Köhnə sətri silmək istəmirsənsə, əvvəlinə `#` qoy, o zaman həmin sətir oxunmur.
3. Qovluqda boş yerə **Shift + sağ klik** → **Open in Terminal** və bu əmrləri bir-bir işlət:

   ```powershell
   pnpm db:migrate
   pnpm db:seed:demo
   pnpm dev
   ```

   - `db:migrate` cədvəlləri yaradır. Ekranda `Applied 14 migration(s)` görünməlidir.
   - `db:seed:demo` 234 məhsullu real qiymətli bazanı yükləyir, təxminən 1 dəqiqə çəkir. Öz məlumatınla başlayacaqsansa, bu əmri işlətmə.
4. Brauzerdə http://localhost:3000 aç və istənilən email ilə daxil ol.

İndi sistemdə nə dəyişsən (məhsul, qiymət, endirim təsdiqi, import), Neon-da saxlanılır. Neon-da sol menyu → **Tables** bölməsində də görünür.

## 4. pgAdmin 4-ü Neon-a qoşmaq

1. pgAdmin 4-ü aç. Solda **Servers** üzərində sağ klik → **Register → Server…**
2. **General** tabı → Name: `Neon market-ai`
3. **Connection** tabı:
   - Host name/address: 2-ci addımdakı **HOST** (`ep-....neon.tech`)
   - Port: `5432`
   - Maintenance database: `market_ai`
   - Username: `neondb_owner`
   - Password: `neondb_owner`-in şifrəsi (2-ci addım, 5-ci bənd). **Save password** işarələ.
4. **Parameters** tabı → **SSL mode** = `require` (siyahıda yoxdursa, **+** ilə əlavə et).
5. **Save**. Solda `Neon market-ai → Databases → market_ai → Schemas → public → Tables` açılır.

Cədvəli görmək üçün cədvəl üzərində sağ klik → **View/Edit Data → First 100 Rows**. İstənilən sorğunu **Query Tool**-da yaza bilərsən, məsələn:

```sql
SELECT v.full_name, v.selling_price / 100.0 AS qiymet_azn, v.cost_price / 100.0 AS maya_azn
FROM product_variants v ORDER BY v.full_name;
```

pgAdmin-də `neondb_owner` ilə qoşuluruq, çünki `market_ai_app` istifadəçisi qorumaya görə şirkət seçilmədən heç bir sətir görmür. pgAdmin-də məlumatı əl ilə dəyişmək olar, amma məhsul, stok və qiyməti sistemin özündən və ya Import-dan dəyişmək daha təhlükəsizdir, çünki yalnız orada audit jurnalı yazılır.

## 5. Demo məlumatı silib öz məlumatını yükləmək

Bəli, bu mümkündür. İki yol var:

**A. Hər şeyi silib təmiz başlamaq** (öz real məlumatın hazır olanda):

1. Neon → **SQL Editor** → yuxarıda baza olaraq **`neondb`** seç (`market_ai` yox) və işlət:

   ```sql
   DROP DATABASE market_ai WITH (FORCE);
   CREATE DATABASE market_ai OWNER market_ai_app;
   ```

2. Terminalda yalnız `pnpm db:migrate` işlət (`db:seed:demo` yox).
3. Sistemə daxil ol. İlk email avtomatik admin olur.
4. **Məhsullar → Import / Export** səhifəsindən öz fayllarını bu ardıcıllıqla yüklə: **Məhsullar → Partiyalar (stok) → Satış tarixçəsi → Qiymət tarixçəsi**. Hər birinin nümunə faylı (Excel, CSV, SQL) həmin səhifədədir.

**B. Demonu saxlayıb üstünə əlavə etmək:** Import-dan yüklə. Eyni `sku` ilə gələn məhsul yenilənir, yeni `sku` əlavə olunur.

İpucu: silməzdən əvvəl Neon-da sol menyu → **Branches** → **Create branch** ilə bazanın surətini saxlaya bilərsən. Lazım olsa, sonra o surətə qayıtmaq olar.
