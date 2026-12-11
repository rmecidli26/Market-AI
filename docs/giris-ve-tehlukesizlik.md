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

**OTP sonra:** `OPEN_LOGIN=false` edib SMTP (Brevo) qoşanda eyni icazəli emaillərə giriş kodu göndəriləcək. Siyahılar dəyişmir.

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
