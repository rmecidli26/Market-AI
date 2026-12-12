# Giriş (icazəli emaillər) və təhlükəsizlik

## Kim girə bilər

`.env` faylında `OPEN_LOGIN=true` olanda şifrə və kod soruşulmur, amma **yalnız icazəli emaillər** girə bilir. İcazə iki yerdən gəlir:

1. **Bazada (əsas yol):** sistemdə **İşçilər** bölməsindən əlavə olunan hər kəs. Yeni adam gələndə orada ad, email, rol və filial yazırsınız, o dərhal girə bilir. Bağlamaq üçün statusu "deaktiv" edin.
2. **`access-emails.txt` faylı** (layihənin kök qovluğunda, `.env`-in yanında). Hər sətirdə bir email:

   ```
   men@gmail.com
   dostum@gmail.com manager NRM
   isci@gmail.com employee YSL
   ```

   Rol yazılmasa şirkət admini olur. Faylda olan adam ilk dəfə girəndə sistem onun hesabını özü yaradır (İşçilər siyahısında görünür). Faylı saxlayan kimi qüvvəyə minir, sistemi yenidən başlatmaq lazım deyil. Fayl `.gitignore`-dadır, GitHub-a getmir. Render kimi serverdə fayl yoxdursa, eyni siyahını `ACCESS_EMAILS` dəyişəninə vergüllə yazmaq olar: `ACCESS_EMAILS=men@gmail.com,dostum@gmail.com manager NRM`.

Siyahıda olmayan email "Bu email üçün giriş icazəsi yoxdur" cavabı alır və bu cəhd Təhlükəsizlik jurnalına düşür.

## Email + şifrə + emailə gələn kod (`LOGIN_MODE=password_otp`, tövsiyə olunan)

Giriş iki addımdır: əvvəl **email (və ya `MA-…` hesab kodu) + şifrə**, sonra həmin emailə gələn **6 rəqəmli kod**. Emailə kimsə girsə belə, şifrəni bilmədən daxil ola bilməz; şifrəni oğurlayan da emailə girə bilmədən daxil ola bilməz.

- Yalnız icazəli emaillər (İşçilər bölməsi + `access-emails.txt` / `ACCESS_EMAILS`). Başqası `unknown_account` kimi jurnala düşür.
- 5 səhv şifrədən sonra hesab müvəqqəti bloklanır və Təhlükəsizlik bölməsində xəbərdarlıq yaranır.
- **İlk şifrə:**
  - İşçilər bölməsindən əlavə olunan işçiyə sistem **müvəqqəti şifrə** verir (adminə bir dəfə göstərilir). İşçi email + müvəqqəti şifrə + kodla girir və dərhal öz şifrəsini təyin edir.
  - `access-emails.txt` / `ACCESS_EMAILS` siyahısındakı, hələ şifrəsi olmayan adam girişdə "Emailə kod göndər və şifrə yarat" düyməsini görür: emailə gələn kodu təsdiqləyir və şifrəsini yaradır. Bu **yalnız bir dəfə** mümkündür; şifrə yarandıqdan sonra kod tək başına heç vaxt hesabı açmır. Ona görə siyahıya əlavə etdiyiniz adam hesabını tez aktivləşdirsin.
- Şifrəni unudan işçinin şifrəsini admin İşçilər → "Şifrəni sıfırla" ilə sıfırlayır (yeni müvəqqəti şifrə).

## Email + birdəfəlik kod ilə giriş (`LOGIN_MODE=email_otp`)

Şifrə yoxdur: adam emailini (və ya `MA-…` hesab kodunu) yazır, sistem həmin emailə 6 rəqəmli kod göndərir, kodu yazan daxil olur.

- Kod **yalnız icazəli emaillərə** göndərilir: İşçilər bölməsindəki aktiv işçilər və `access-emails.txt` / `ACCESS_EMAILS` siyahısı. Başqa email yazılanda kod göndərilmir, "Bu email üçün giriş icazəsi yoxdur" cavabı verilir və cəhd Təhlükəsizlik → Girişlər jurnalına `unknown_account` kimi düşür.
- Kod həmişə **bazada saxlanan emailə** gedir, ziyarətçinin yazdığı ünvana yox. Hesab kodu yazılsa da kod işçinin öz emailinə gedir.
- Deaktiv işçi kod ala bilmir.
- Kod 5 dəqiqə etibarlıdır və bir dəfə işləyir. 5 səhv cəhddən sonra kod ləğv olunur. Bir emailə 15 dəqiqədə ən çox 3 kod, bir IP-dən saatda 20 kod göndərilir.
- Email göndərilə bilməyəndə (SMTP xətası, prod-da SMTP yoxdursa) sistem "kod göndərildi" demir: `503` cavabı verir və `otp_send_failed` jurnala yazılır.
- Bu rejimdə şifrə istifadə olunmur: İşçilər bölməsindən yeni işçi əlavə edəndə ona müvəqqəti şifrə yox, "bu emaillə daxil olun" məktubu gedir; "Şifrəni sıfırla" düyməsi görünmür.

Necə qoşmaq olar:

1. `.env`-də SMTP-ni doldurun (məsələn Brevo):

   ```
   SMTP_HOST=smtp-relay.brevo.com
   SMTP_PORT=587
   SMTP_SECURE=false
   SMTP_USER=<Brevo SMTP login>
   SMTP_PASS=<Brevo SMTP key>
   SMTP_FROM=Market AI <sizin-tesdiqli-emailiniz@domen.az>
   ```

2. Giriş rejimini seçin:

   ```
   LOGIN_MODE=email_otp
   ```

3. İcazəli emailləri yazın: İşçilər bölməsindən əlavə edin və ya `access-emails.txt` faylına (`email rol filial` formatında).
4. API-ni yenidən başladın (`pnpm dev`). Giriş səhifəsində artıq yalnız email sahəsi və "Kod göndər" düyməsi olacaq.

SMTP qurulmayıbsa, development rejimində kod API konsoluna yazılır (yoxlamaq üçün). Prod-da SMTP olmadan kod göndərilmir və giriş mümkün olmur; bunu bilərəkdən yoxlamaq üçün yalnız demo serverdə `DEMO_SHOW_OTP_IN_LOGS=true` edin (real məlumatla heç vaxt).

## Kiberhücumlara qarşı nə edilib

| Təhlükə | Qoruma |
|---|---|
| Şifrə/email sınama (brute force) | Giriş: bir IP-dən 15 dəqiqədə 30, bir emailə 15 dəqiqədə 8 cəhd. OTP: 15 dəqiqədə 20. Bütün API: dəqiqədə 1200 sorğu. Artığı `429` alır |
| Başqa saytdan sizin adınızdan əməliyyat (CSRF) | Sessiya cookie-si `SameSite=Lax`, `HttpOnly`, prod-da `Secure`. Məlumat dəyişən sorğular yalnız JSON qəbul edir, başqa saytın formu işləmir |
| XSS, saytı başqa sayta yerləşdirmək (clickjacking) | Content-Security-Policy (skriptlər yalnız öz saytdan), `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff` |
| Şifrələnməmiş əlaqə | Prod-da `Strict-Transport-Security` (yalnız HTTPS), Neon-a `sslmode=require` |
| Böyük fayl ilə serveri yormaq | Sorğu ölçüsü 1 MB; yalnız import 30 MB, məhsul şəkli 8 MB |
| Bir şirkətin başqasının məlumatını görməsi | PostgreSQL Row Level Security: hər sorğu bazada şirkətə görə süzülür, proqram səhvi olsa belə |
| İzləri silmək | Audit jurnalı zəncirvari hash ilə yazılır, dəyişdirmək mümkün deyil (Təhlükəsizlik bölməsi) |
| SQL injection | Bütün sorğular parametrlidir; import-da SQL faylı icra olunmur, yalnız məlumat kimi oxunur |

## Sizin etməli olduğunuz

1. **Söhbətdə yazılmış şifrələri dəyişin.** `market_ai_app` şifrəsi və `APP_SECRET` söhbətdə göründü. Real məlumatdan əvvəl:
   - Neon SQL Editor-da: `ALTER ROLE market_ai_app WITH PASSWORD 'yeni-uzun-sifre';` və `.env`-də `DATABASE_URL`-i yeniləyin.
   - `APP_SECRET` üçün yeni uzun təsadüfi dəyər yazın (PowerShell: `[Convert]::ToBase64String((1..48 | % { Get-Random -Max 256 }))`). Hamı bir dəfə yenidən daxil olacaq.
2. `.env` və `access-emails.txt` fayllarını heç kimə göndərməyin, GitHub-a yükləməyin (ikisi də `.gitignore`-dadır).
3. İnternetə çıxanda `NODE_ENV=production` olsun (HTTPS qorumaları onda işə düşür).
