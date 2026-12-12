# Market AI-ı internetə çıxarmaq (addım-addım, Windows üçün)

Nəticədə sistem belə işləyəcək:

| Hissə | Harada | Pulsuz plan |
| --- | --- | --- |
| Verilənlər bazası (PostgreSQL) | **Neon** (neon.com) | 0.5 GB |
| API (backend, `apps/api`) | **Render** (render.com) | 15 dəqiqə istifadə olunmayanda "yatır", ilk açılış ~1 dəqiqə çəkir |
| Sayt (konsol, `apps/console`) | **Render** (render.com), ayrıca xidmət | API kimi: istifadə olunmayanda yatır |
| Giriş kodu məktubları | **Brevo** (brevo.com) | gündə 300 məktub |
| Kodun saxlanması | **GitHub** (private repo) | pulsuz |

Render kodu birbaşa GitHub-dan götürür. Ona görə əvvəlcə kodu GitHub-a yükləyirik.

Bütün addımlar təxminən 45–60 dəqiqə çəkir. Şifrələri bir yerdə (məsələn Notepad-da) yazıb saxlayın, çünki onlar bir neçə yerdə lazım olacaq.

---

## Addım 1. Kodu GitHub-a yükləmək

1. https://github.com saytında hesab açın (varsa, daxil olun).
2. **GitHub Desktop** proqramını yükləyib quraşdırın: https://desktop.github.com və GitHub hesabınızla daxil olun.
3. `market-ai-...zip` faylını açın (Extract). İçindəki `market-ai` qovluğunu rahat bir yerə qoyun, məsələn `C:\Projects\market-ai`.
   - Qovluqda `.env` faylı varsa, problem deyil: o, `.gitignore` faylına görə GitHub-a **yüklənmir**.
   - `node_modules` qovluğu varsa, onu da yükləmir.
4. GitHub Desktop-da: **File → Add local repository…** → `C:\Projects\market-ai` seçin.
   Proqram "this directory does not appear to be a Git repository" desə, **create a repository** linkinə basın → **Create repository**.
5. Yuxarıda **Publish repository** düyməsinə basın. **Keep this code private** işarəsi qalsın → **Publish repository**.

Sonra kodu dəyişəndə: GitHub Desktop-da aşağı solda qısa qeyd yazın → **Commit to main** → **Push origin**. Render yeni versiyanı özü yükləyəcək.

---

## Addım 2. Verilənlər bazası: Neon

1. https://neon.com → **Sign up** (GitHub hesabı ilə daxil olmaq ən asanıdır).
2. **Create project**:
   - Project name: `market-ai`
   - Postgres version: 17
   - Region: **AWS Europe Central 1 (Frankfurt)**. Render də Frankfurtda olacaq, bu da sistemi sürətli edir.
3. Sol menyuda **SQL Editor** bölməsini açın. Yuxarıda verilənlər bazası `neondb` seçili olsun. Aşağıdakı 3 sətri yazın və **Run** basın.
   `BURAYA_UZUN_SIFRE` yerinə öz şifrənizi yazın: **ən azı 20 simvol, yalnız hərf və rəqəm** (məsələn `MarketAi2026Baku7xQ93kLp`). Neon zəif şifrəni qəbul etmir. `@ : / ? #` kimi işarələr isə linki pozur.

   ```sql
   CREATE ROLE market_ai_app WITH LOGIN PASSWORD 'BURAYA_UZUN_SIFRE' NOBYPASSRLS;
   GRANT market_ai_app TO neondb_owner;
   CREATE DATABASE market_ai OWNER market_ai_app;
   ```

   Bu niyə lazımdır: proqram ayrıca, "adi" istifadəçi ilə qoşulur. Belə olanda şirkətlər bir-birinin məlumatını görə bilmir (row-level security). Neon-un əsas istifadəçisi bu qorumanı keçə bilir, ona görə proqram onunla qoşulmamalıdır.

4. Qoşulma linkini (connection string) hazırlayın:
   - Sol menyu → **Dashboard** → **Connect** düyməsi.
   - **Connection pooling** düyməsini **söndürün** (host adında `-pooler` olmasın).
   - Göstərilən linkdən yalnız **host** hissəsini götürün, yəni `@` ilə `/` arasındakı hissəni. Məsələn: `ep-cool-name-123456.eu-central-1.aws.neon.tech`
   - Öz linkinizi bu şəkildə yığın:

   ```
   postgresql://market_ai_app:BURAYA_UZUN_SIFRE@HOST/market_ai?sslmode=require
   ```

   Bu linkə aşağıda **DATABASE_URL** deyəcəyik.

---

## Addım 3. Cədvəlləri yaratmaq və demo məlumatı yükləmək (öz kompüterinizdən)

1. `C:\Projects\market-ai` qovluğunda boş yerə **Shift + sağ klik** → **Open in Terminal** (və ya PowerShell).
2. Əgər bu qovluqda əvvəl `pnpm install` işlətməmisinizsə:

   ```powershell
   pnpm install
   ```

3. Bu iki sətri işlədin (linki öz DATABASE_URL-inizlə əvəz edin, dırnaqlar qalsın):

   ```powershell
   $env:DATABASE_URL="postgresql://market_ai_app:BURAYA_UZUN_SIFRE@HOST/market_ai?sslmode=require"
   pnpm db:migrate
   ```

   Ekranda `Applied 15 migration(s)` yazılmalıdır.
4. Demo məlumat lazımdırsa (5 filial, 234 real qiymətli məhsul, 6 istifadəçi, 90 günlük satış və qiymət tarixçəsi; ətraflı: `docs/real-data.md`):

   ```powershell
   pnpm db:seed:demo
   ```

   Real şirkət məlumatı ilə işləyəcəksinizsə, bu addımı **etməyin**.
5. PowerShell pəncərəsini bağlayın. Bununla `$env:DATABASE_URL` da silinir, kompüterinizdəki lokal sistem isə əvvəlki kimi öz `.env` faylı ilə işləyir.

### Öz e-poçtunuzla daxil olmaq üçün

Demo istifadəçilərin e-poçtları saxtadır (`@demo.market-ai.test`), ona görə giriş kodu onlara gəlməz. Bir admini öz e-poçtunuza keçirin: Neon → **SQL Editor** → yuxarıda verilənlər bazası olaraq **market_ai** seçin → işlədin:

```sql
UPDATE users SET email = 'sizin.email@gmail.com' WHERE email = 'leyla.hasanova@demo.market-ai.test';
```

Bundan sonra bu e-poçt və `MarketDemo2026` şifrəsi ilə daxil olacaqsınız. Kod sizin poçtunuza gələcək. İlk girişdən sonra şifrəni **Parametrlər → Şifrə** bölməsində dəyişin.

---

## Addım 4. Giriş kodu məktubları: Brevo

Render-in pulsuz planı adi poçt portlarını (25, 465, 587) bağlayır. Ona görə Gmail SMTP orada işləmir, Brevo isə 2525 portu ilə işləyir.

1. https://www.brevo.com → pulsuz hesab açın.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: adı `Market AI`, e-poçt olaraq öz e-poçtunuzu yazın. Gələn məktubdakı linklə təsdiqləyin.
3. **SMTP & API → SMTP** bölməsini açın:
   - **Login** (`xxxx@smtp-brevo.com` kimi görünür): bu sizin **SMTP_USER** dəyərinizdir.
   - **Generate a new SMTP key** basın və açarı kopyalayın: bu sizin **SMTP_PASS** dəyərinizdir (bir dəfə göstərilir).

---

## Addım 5. API və sayt: Render (hər ikisi bir dəfəyə)

1. https://render.com → GitHub ilə daxil olun və Render-ə repo-ya baxmaq icazəsi verin.
2. **New + → Blueprint** → `market-ai` repo-nu seçin. Render `render.yaml` faylını oxuyub **iki xidmət** göstərəcək:
   - `market-ai-api` (API)
   - `market-ai-console` (sayt)
3. Soruşulan dəyərləri doldurun:
   - `DATABASE_URL`: Addım 2-dəki link
   - `SMTP_USER`, `SMTP_PASS`: Brevo-dan
   - `SMTP_FROM`: `Market AI <sizin.email@gmail.com>` (Brevo-da təsdiqlədiyiniz ünvan)
   - `ACCESS_EMAILS`: sistemə girə biləcək emaillər, məsələn `sizin.email@gmail.com`
   - Saytın və API-nin ünvanlarını (`CONSOLE_ORIGIN`, `API_INTERNAL_URL`) Render özü bir-birinə yazır, onları soruşmur.
4. **Apply** basın. İlk quraşdırma 5–10 dəqiqə çəkir.
5. Yoxlama:
   - `market-ai-api` → ünvanın sonuna `/health` yazıb açın, `"database":"up"` görünməlidir.
   - `market-ai-api` → ünvanın sonuna `/api/v1/auth/config` yazın, `"mode":"password_otp"` görünməlidir.

**Artıq API xidmətiniz varsa** (əvvəl yalnız API-ni qurmusunuzsa), Blueprint əvəzinə saytı əl ilə əlavə edin: **New + → Web Service** → eyni repo:

| Sahə | Dəyər |
| --- | --- |
| Name | `market-ai-console` |
| Region | API ilə eyni (Frankfurt) |
| Root Directory | boş saxlayın |
| Runtime | Node |
| Build Command | `npx pnpm@10.28.0 install --frozen-lockfile --prod=false && npx pnpm@10.28.0 --filter @market-ai/console run build` |
| Start Command | `cd apps/console && node_modules/.bin/next start -p $PORT -H 0.0.0.0` |
| Instance Type | Free |
| Environment | `NODE_VERSION` = `22`, `NODE_ENV` = `production`, `API_INTERNAL_URL` = API ünvanı (məsələn `https://market-ai-api.onrender.com`, sonunda `/` olmadan), `NEXT_PUBLIC_DEFAULT_STORE` = `DEMO` |

Sonra API xidmətinin **Environment** bölməsində `CONSOLE_ORIGIN` = saytın yeni ünvanı (`https://market-ai-console.onrender.com` kimi), `LOGIN_MODE` = `password_otp` yazın və saxlayın.

---

## Addım 6. Yoxlama

1. `market-ai-console` xidmətinin ünvanını açın. Giriş səhifəsi (`/az/login`) görünməlidir.
2. Addım 3-də yazdığınız e-poçtu və `MarketDemo2026` şifrəsini daxil edin. Poçtunuza 6 rəqəmli kod gələcək (spam qovluğuna da baxın).
3. Dashboard açılmalıdır. **Endirimlər → AI endirimlər → AI analizini işə sal** basın: tövsiyələr və simulyator dolacaq.
4. Müştəri səhifəsi: `https://SAYTINIZ.onrender.com/az/deals`

**Qeyd:** Render-in pulsuz planında API 15 dəqiqə istifadə olunmayanda yatır. Ondan sonra ilk açılış 1 dəqiqəyə qədər çəkə bilər, bu normaldır. Daimi işləməsi üçün Render-in ödənişli planı lazımdır (Starter).

---

## Kodu yeniləmək

1. Yeni zip gələndə köhnə qovluqdakı faylları yenisi ilə əvəz edin (`.env` faylınızı saxlayın).
2. GitHub Desktop → qısa qeyd yazın → **Commit to main** → **Push origin**.
3. Render hər iki xidməti özü yenidən quraşdırır (Auto-Deploy bağlıdırsa: hər xidmətdə **Manual Deploy → Deploy latest commit**). Bazadakı yeni dəyişikliklər (migrasiyalar) API hər başlayanda avtomatik tətbiq olunur.

---

## Problem olarsa

| Nə görürsünüz | Səbəb və həll |
| --- | --- |
| Giriş kodu gəlmir | Render → Logs bölməsində `Email to ... failed` axtarın. Brevo login/açarı və SMTP_FROM ünvanının Brevo-da təsdiqləndiyini yoxlayın. Spam qovluğuna baxın. **Yalnız demo üçün, müvəqqəti:** Render → Environment → `DEMO_SHOW_OTP_IN_LOGS` = `true` edin, kod Logs-da görünəcək. Sonra mütləq `false` edin. |
| Render Logs-da `Invalid environment configuration` | Göstərilən dəyişən boşdur və ya səhvdir (məsələn DATABASE_URL). Environment bölməsində düzəldin. |
| Render Logs-da `password authentication failed` | DATABASE_URL-də şifrə və ya istifadəçi adı səhvdir. |
| Sayt açılır, amma giriş zamanı xəta verir | `market-ai-console` → Environment → `API_INTERNAL_URL` API ünvanı olmalıdır (sonunda `/` olmadan). Düzəldib saxlayın. |
| Səhifə çox gec açılır | Render yatıb. 1 dəqiqə gözləyin. |
| `pnpm db:migrate` "SSL" xətası verir | Linkin sonunda `?sslmode=require` olduğunu yoxlayın. |

## Hansı ayar nə edir (API, Render)

| Dəyişən | Mənası |
| --- | --- |
| `NODE_ENV=production` | İstehsal rejimi: təhlükəsiz cookie, demo endpoint-lər bağlı |
| `DATABASE_URL` | Neon bazası (`market_ai_app` istifadəçisi) |
| `APP_SECRET` | Giriş kodlarının şifrələnməsi üçün gizli açar. Render özü yaradır. |
| `CONSOLE_ORIGIN` | Saytın ünvanı (`market-ai-console`) |
| `TRUST_PROXY=2` | İstifadəçinin real IP-si sayt → API keçidindən sonra düzgün oxunsun (giriş limitləri üçün) |
| `SMTP_*` | Brevo ilə məktub göndərmə (port 2525) |
| `DEMO_SHOW_OTP_IN_LOGS` | `true` olanda giriş kodları loglarda da yazılır. Yalnız demo üçündür. |
| `PORT` | Render özü verir, API ona qulaq asır |
