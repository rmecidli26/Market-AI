# Real market məlumatları (demo baza)

`pnpm db:seed:demo` bazaya real supermarket kimi görünən nümunə məlumat yükləyir.

## Bazada nə var

| | |
|---|---|
| Filiallar | 5: Nərimanov, Yasamal, Sumqayıt, Xətai, Gənclik |
| Məhsullar | 234 məhsul, 26 qrup. Kateqoriyalar ağac kimidir: 8 əsas kateqoriya və 25 alt kateqoriya (məsələn Bakaleya → Bitki yağları, Düyü-makaron, Çay, Qəhvə, Şəkər, Konservlər; Süd məhsulları və yumurta → Süd və kefir, Qatıq və ayran, Kəsmik və xama, Pendir, Kərə yağı, Yumurta). Məhsul alt kateqoriyaya bağlanır |
| SKU | Oxunaqlı kod: marka + ad + ölçü, məsələn `FINAL-GUNEBAXAN-YAGI-1L`, `COCA-COLA-ZERO-2L` |
| Qiymətlər | Rəf qiymətləri iki marketin Wolt-dakı kataloqundan götürülüb (Bakı, noyabr–dekabr 2026): **Araz Supermarket** (süd, çörək, içkilər, ət, meyvə, bakaleya, şirniyyat) və **Bravo Supermarket, Globus Center** (kərə yağı, kolbasa, tərəvəz, qəhvə, konserv, dondurulmuş məhsullar, yarımfabrikatlar). Aksiyada olan məhsullarda köhnə (üstündən xətt çəkilmiş) qiymət də istifadə olunub. Hər qrupun mənbəyi `apps/api/src/database/market-catalog.ts` faylında yazılıb |
| Qiymət tarixçəsi | 3 ay (90 gün): bəzi məhsullarda qiymət artımı (4–11%), keçmiş endirim dövrləri (10–20%, 4–8 gün) və bugünkü aksiyalar |
| Satışlar | 90 günlük gün-gün satış, təxminən 105 000 sətir: həftə sonu artımı, endirim günlərində satış artımı, dekabrda bayram artımı. Hər satışda həmin günün maya dəyəri saxlanılır (qiymət artımından əvvəlki satışlarda maya da aşağı idi) |
| Maya tarixçəsi | `cost_history` cədvəli: məhsulun mayası hər dəyişəndə köhnəsi tarixi ilə qalır (trigger yazır, ona görə import, ekran və SQL dəyişiklikləri hamısı düşür) |
| Stok | Hər filialda hər məhsul üçün 2 partiya. Tez xarab olan məhsullarda biri son tarixə yaxındır, AI endirim təklifləri buradan çıxır |
| Son istifadə tarixi | Tez xarab olan məhsulların partiyası 1–14 gün, uzun müddətli məhsulların bir hissəsi isə **15–30 gün** qalmış olur. Bəzi partiyalarda ehtiyat satışdan xeyli çoxdur (artıq yığılma). AI belələri üçün **1 ay qalmış** erkən təklif verir, tarixi yaxınlaşdıqca endirim artır. Eyni məhsulu başqa filial daha sürətli satırsa, transfer variantı da çıxır. |

**Nəyi bilmək lazımdır:** qiymətlər realdır, amma maya dəyəri kateqoriyanın adi marjasına görə təxmini hesablanıb (məsələn süd ~24%, içkilər ~28–30%, meyvə ~36%). Barkodlar real deyil (mağazadaxili 2xx kodları). Satış, stok və tarixçə yaradılmış nümunədir, marketlərin öz biznes məlumatı deyil. Şirkət adı "DEMO Market (demo data)" olaraq qalır.

## Lokal bazaya yükləmək

Boş bazaya:

```powershell
pnpm db:migrate
pnpm db:seed:demo
```

Bazada artıq köhnə 12 məhsullu demo varsa, yeni kataloq onun üstünə yazılmır. Ən sadə yol bazanı yenidən yaratmaqdır. pgAdmin-də `postgres` bazasında Query Tool açıb işlədin:

```sql
DROP DATABASE market_ai WITH (FORCE);
CREATE DATABASE market_ai OWNER market_ai_app;
```

Sonra yuxarıdakı iki əmri işlədin.

## Neon-a yükləmək

Eyni əmrlər, sadəcə `DATABASE_URL` Neon-u göstərir (PowerShell):

```powershell
$env:DATABASE_URL="postgresql://market_ai_app:SIFRE@HOST/market_ai?sslmode=require"
pnpm db:migrate
pnpm db:seed:demo
```

Yükləmə toplu (bulk) yazır, ona görə Neon-a da təxminən bir dəqiqəyə gedir. Neon-a qoşulmaq və pgAdmin 4 üçün addım-addım: `docs/neon-pgadmin.md`.

## Yeni məlumat əlavə etmək (Excel, CSV, SQL)

**Məhsullar → Import / Export** səhifəsində 4 növ var. Hər birinin nümunə faylını (xlsx, csv, sql) həmin səhifədən endirmək olar:

- **Məhsullar (kataloq):** yeni məhsul və ya qiymət/məlumat dəyişikliyi.
- **Partiyalar (stok):** yeni gələn mal, son tarix, say.
- **Satış tarixçəsi:** gün-gün satış. Bunun üçün ayrıca, daha sadə səhifə də var: **Məhsullar → Satış yüklə** (aşağıda).
- **Qiymət tarixçəsi (yeni):** `sku`, `price`, `valid_from` (və istəyə görə `branch_code`). Keçmiş tarixlər tarixçəni doldurur, ən yeni tarix rəf qiyməti olur.

Fayl əvvəlcə yoxlanılır (səhv sətirlər göstərilir), "Təsdiqlə" düyməsindən sonra bazaya yazılır. Sistem Neon-a qoşulubsa, məlumat birbaşa Neon-a düşür, ayrıca bir şey etmək lazım deyil. SQL faylı icra olunmur: yalnız `INSERT INTO products|batches|sales|prices (...) VALUES (...)` sətirləri məlumat kimi oxunur.

## Demo məlumatı silmək, öz məlumatını yükləmək

**Məhsullar → Import / Export** səhifəsində (yalnız `company.manage` icazəsi olan admin üçün) **Məlumatları sil** kartı var. İki seçim: *hamısını sil* (məhsul, stok və stok jurnalı, satış, qiymət, AI təklifləri, kampaniya, transfer, təsdiq sorğuları) və ya *yalnız satış tarixçəsi*. İstifadəçilər, filiallar, parollar, parametrlər və audit jurnalı qalır. Təsdiq üçün `SIL` yazmaq lazımdır, əməliyyat bir tranzaksiyadadır və audit jurnalına `data.cleared` yazılır. Geri qaytarmaq olmur. Baza boş olanda Dashboard boş vəziyyət göstərir (uydurma rəqəm yoxdur) və «Məlumat yüklə» düyməsi çıxır.

**Yüklə və bazaya yaz** düyməsi faylı yoxlayır və bütün sətirlər düzgündürsə dərhal bazaya yazır. Xətalı sətir varsa heç nə yazılmır, xətalar göstərilir və düzgün sətirləri «Təsdiqlə və yüklə» ilə yazmaq olar. «Yoxla» düyməsi əvvəlki kimi heç nəyi dəyişmir.

## Satış yüklə (kassa sistemi olmadan)

Kassa (POS) qoşulmayıbsa, satışlar **Məhsullar → Satış yüklə** səhifəsindən CSV və ya Excel ilə gəlir:

1. Şablonu endirin (`.csv` və ya `.xlsx`). Sütunlar: `branch_code`, `sku` və ya `barcode`, `sold_on`, `quantity`, `unit_price`, istəyə görə `discount` və `unit_cost`.
2. Faylı seçib **Yoxla** basın. Səhv sətirlər (tapılmayan SKU, səhv tarix) göstərilir, bazaya heç nə yazılmır. Eyni zamanda həmin dövr üçün bazada indi olan rəqəmlər görünür.
3. **Satışları yüklə** basın. Səhifə həmin dövr üçün satış, gəlir, mənfəət və marjanın necə dəyişdiyini (əvvəl → sonra) və hansı məhsulların dəyişdiyini göstərir.

Eyni filial, məhsul və gün yenidən yüklənsə, köhnə sətir əvəz olunur, iki dəfə sayılmır. Yeni satışlar Dashboard və Ətraflı analizdə dərhal görünür; proqnoz və endirim təklifləri növbəti AI analizində yenilənir.

## AI transfer təklifini test etmək

Transfer təklifi o zaman çıxır ki, bir filialda vaxtı yaxınlaşan mal satışdan çox olsun, başqa filial isə eyni malı sürətlə satsın və stoku az qalsın. Bunu bir əmrlə qurmaq olar (yalnız DEMO şirkətə toxunur, stok dəyişiklikləri jurnala "DEMO transfer scenario" qeydi ilə yazılır):

```powershell
$env:DATABASE_URL="TAM_LİNK"
pnpm db:scenario:transfer
```

Əmr uyğun məhsulu özü seçir (`--sku=KOD` ilə öz məhsulunuzu da verə bilərsiniz), göndərən filiala vaxtına 10 gün qalmış böyük partiya əlavə edir, qəbul edən filialın stokunu isə təxminən 1 günlük satışa endirir və nəticəni ekrana yazır. Sonra: **Endirimlər → AI endirimlər → AI analizini işə sal** → həmin məhsulun təklifində "Transfer option" sətri görünməlidir → transferi yaradın, təsdiqləyin, göndərin və qəbul edin.

## Qrafik son günlərdə sıfıra düşürsə

Demo məlumat yüklənəndən bir neçə gün sonra qrafikin sağ ucu sıfıra enir: yüklənmə günündən sonrakı günlər üçün satış yoxdur. Bu xəta deyil, yazılmamış günlərin düzgün göstərilməsidir. Demo satışları dünənə qədər uzatmaq üçün:

```powershell
$env:DATABASE_URL="…"; pnpm db:demo:topup
```

Hər filial və məhsul öz son 28 gününün orta gündəlik satışı ilə (±25%) davam edir. Əmr istənilən vaxt təkrar işlədilə bilər, yalnız çatışmayan günləri doldurur.

## Məhsul şəkilləri

Məhsul importunda (`products`) `image_url` sütunu var: məhsulun şəklinə https ünvanı yazın (məsələn öz saytınızdan, təchizatçıdan və ya öz yüklədiyiniz şəkil). Şəkil məhsul siyahılarında, AI təkliflərində və endirim jurnalında göstərilir. Boş buraxsanız mövcud şəkil dəyişmir, şəkil yoxdursa məhsul növünə uyğun sxematik rəsm çıxır. Şəkli məhsul səhifəsindən də yükləyə bilərsiniz.

## Test CSV-ləri (`docs/test-csv`)

`test1-*` 10 məhsul (6-sının vaxtı yaxındır), `test2-*` əlavə 6 yaxın vaxtlı məhsul. Hamısı `TST` filialı üçündür: Filiallar səhifəsində `TST` kodu ilə «Test filialı» yaradın. İdxal sırası: məhsullar → partiyalar → satışlar, sonra `AI analizini işə sal`.

## Giriş səhifəsinin şəkli

Giriş səhifəsinin sol tərəfi şəkilsizdir (loqo + şüar), ona görə dərhal açılır. Loqo `apps/console/src/components/icons.tsx` faylındadır, favicon `apps/console/src/app/icon.svg`.

## Məhsul şəkilləri (linklə, yaddaş işlətmədən)

Şəkil bazada fayl kimi yox, **https linki** kimi saxlanır, buna görə yaddaş işlənmir. Üç yol var:
1. CSV-də `image_url` sütunu (idxal).
2. Məhsul formasında "Şəkil linki" xanası (yükləmə düyməsi yaddaş işlədir, link işlətmir).
3. Hazır migrasiya `0021_product_photo_links.sql`: adı dəqiq uyğun gələn və şəkli olmayan məhsullara Open Food Facts-dakı real qablaşdırma şəklini link kimi yazır (Coca-Cola Zero, Coca-Cola banka, Barilla Fusilli, Lay's paprika, Cheetos). Şəkillər openfoodfacts.org saytının istifadəçilərinindir (CC BY-SA 3.0).

Linki olmayan məhsullarda çəkilmiş ikon göstərilir. Başqa brendin şəklini qoymuruq ki, vərəqədə səhv qablaşdırma görünməsin.

## Şəkli olmayan məhsullar üçün real foto (avtomatik)

Məhsulun öz şəkli (`image_url`) yoxdursa, konsol adından növünü tanıyır (süd, yumurta, çörək, lavaş, pendir, yağ, çay, makaron, meyvə-tərəvəz, ət, toyuq və s.) və həmin növün real fotosunu göstərir. Foto Vikipediyanın əsas şəklidir, API linki bir dəfə tapıb gündəlik yaddaşında saxlayır (`GET /catalog/photo-links`). Heç bir şəkil fayl kimi saxlanmır. Bu şəkil növü göstərir, dəqiq brend qabını yox. Dəqiq qab üçün məhsula öz linkini qoyun. Brend qablı içkilər, konservlər və yarımfabrikatlar üçün foto tapılmır, çəkilmiş ikon qalır. Server internetə çıxa bilmirsə, ikonlar qalır. Qaydalar `apps/console/src/lib/product-photos.ts` faylındadır.

## Endirim limitləri və qiymət artımı (ayrı səhifələr)

Yan menyuda iki ayrı bölmə var (altbaşlıq yoxdur):

- **Endirim limitləri:** hər kateqoriya üçün AI-nin təklif edə biləcəyi ən yüksək endirim faizi (əvvəl Parametrlərdə idi). «AI-nin təklifləri» düyməsi faizləri kateqoriyanın orta saxlanma müddətinə və marjasına görə xanalara yazır (heç nə saxlanmır), «Geri» son dəyişikliyi qaytarır, «Ləğv et» hamısını saxlanmış vəziyyətə qaytarır. «Saxla» əvvəl bütün dəyişikliyi siyahı ilə təsdiq soruşur, sonra yazır. Limitdən yuxarı olan **açıq** AI təklifləri yeni limitə endirilir (qiymət yenidən hesablanır). Artıq təsdiqlənib işləyən endirimlərə toxunulmur, sayı göstərilir.
- **Qiymət artımı:** son 30 gündə gələn məhsulların satış qiyməti maya + faiz olur. Faiz və «minimum qalan gün» (standart 60) yazılıb saxlanır (miqrasiya 0022). Qiymət məhsula aiddir, ona görə məhsulun bir partiyasının belə vaxtına 60 gün və ya az qalıbsa qiyməti artırılmır. AI hər məhsul üçün qərar verir: yeni qiymətlə ehtiyat son tarixə qədər satılacaqmı (tələb elastikliyi -2 ilə). «Artır» olanlar əvvəldən seçilir, siz dəyişə bilərsiniz. «Tətbiq et» təsdiq soruşur, qiyməti və qiymət tarixçəsini (`manual`) yazır, audit jurnalına düşür.

Bütün silmə əməliyyatlarında (məhsul, təqvim günü, vaxtı keçmiş partiyalar, vaxtı keçmişləri stokdan çıxarmaq, məlumatları silmək) Bəli / Xeyr dialoqu çıxır. Parametrləri saxlayanda da təsdiq soruşulur.

## Əmrlə silmək (`pnpm db:clear`)

Konsoldakı «Məlumatları sil» düyməsi işləmirsə və ya yeni versiya hələ deploy olunmayıbsa, eyni silmə əmrlə də edilir (PowerShell, `DATABASE_URL` seçilmiş bazanı göstərir):

```powershell
$env:DATABASE_URL="TAM_LİNK"
pnpm db:clear               # yalnız göstərir: nə silinəcək (heç nə dəyişmir)
pnpm db:clear --yes         # hamısını silir: məhsul, stok, satış, qiymət, AI təklifləri
pnpm db:clear --yes --sales-only   # yalnız satış tarixçəsi
```

Əmr əvvəl hansı bazaya və hansı şirkətə toxunacağını, sətir saylarını yazır (`Now: …`), `--yes` ilə silir və `After: …` sətirləri ilə nəticəni göstərir. Standart olaraq DEMO şirkəti seçir, başqası üçün `--company=KOD`. İstifadəçilər, filiallar və audit jurnalı qalır. Geri qaytarmaq olmur.

## Hansı filiala yazılır

Partiyalar, satışlar və qiymətlər filiala aiddir. Import və Satış yüklə səhifələrində **Filial** seçimi var: konkret filial seçsəniz, faylın bütün sətirləri həmin filiala yazılır və `branch_code` sütunu boş qala bilər. Faylda başqa filialın kodu yazılıbsa, o sətir xəta sayılır. Seçim «Faylda yazılan filial» olarsa, hər sətir öz `branch_code` sütununa görə gedir (kod yoxdursa sətir xəta olur; yalnız qiymət importunda boş kod bütün filiallar üçün qiymət deməkdir). Məhsul kataloqu bütün filiallar üçün ortaqdır, ona görə orada filial seçimi yoxdur. Filial hesabı ilə girən istifadəçi yalnız öz filialına yükləyə bilər.

## Jurnal: seçim, say, çap icazəsi

- **Seçim:** bugünkü jurnal təxminən **80% kritik** (≤2 gün qalıb), **15% yüksək** (3–5 gün), **5% orta/aşağı** (6–21 gün) məhsuldan qurulur (`GET /ai/journal`). Hər qrupda əvvəl AI-nin təklif etdiyi məhsullar gəlir. Təklifi olmayan orta/aşağı məhsula qiymətdən aşağı düşməyən, kateqoriya limitini aşmayan standart endirim yazılır; bu qiymət sistemdə **tətbiq olunmayıb**, çapdan əvvəl AI analizini işlədib təsdiqləyin.
- **Say:** jurnalın üstündə yazılmır. Admin üçün jurnalın altında «Jurnalın tərkibi» qutusu var (cəmi, qruplar üzrə seçilən/mövcud, hədəf say).
- **Filial jurnalı:** hər filial öz məlumatı ilə jurnal hazırlaya bilir. Çap və PDF üçün `journal.export` icazəsi lazımdır (şirkət adminində var). İcazəsi olmayan istifadəçi sol menyuda «İcazələr və istəklər» səhifəsindən (və ya jurnaldakı düymədən) istək göndərir, admin təsdiq edir və ya sonra geri alır (`access_requests`, miqrasiya 0023). Hər çap/PDF audit jurnalına yazılır (`journal.exported`). Qeyd: PDF brauzerdə düzəldildiyi üçün icazə düyməni və çap səhifəsini bağlayır, ekranda görünən jurnalın şəklini çəkməyi isə texniki olaraq əngəlləmir.

## Silinmiş məhsullar hər yerdən yox olur

Miqrasiya 0023 `sellable_batches` görünüşünü dəyişir: silinmiş (kataloqdan çıxarılmış) məhsulun partiyaları stokda, dashboard-da, AI-da və jurnalda görünmür. Məhsul silinəndə onun açıq endirim təklifləri də bağlanır, köhnələr miqrasiya ilə bir dəfə bağlanır. Bütün məlumatı silmək üçün İdxal səhifəsindəki «Məlumatları sil» və ya `pnpm db:clear` işlədilir.

### Silinmişlər səhifəsi (sol menyu → Məhsullar → «Silinmişlər», miqrasiya 0025)

- Məhsulu silən kimi o, **bütün oxu sorğularından bazanın özündə gizlənir**: məhsul siyahısı, stok, vaxtı bitənlər, AI təklifləri, jurnal, dashboard, analitika (satış rəqəmləri daxil), transfer və kampaniyalar. Bu, boykot filtrinin işlədiyi eyni mexanizmdir (`boycott_hidden_variants`, `reason = 'deleted'`), buna görə yeni yazılan sorğu da avtomatik əhatə olunur, hər sorğuya ayrıca filtr yazmaq lazım deyil. Bazadan heç nə silinmir.
- **Silinmişlər** səhifəsi (icazə: `catalog.delete`) silinmiş məhsulları göstərir: ad, SKU, qiymət, **kim silib, nə vaxt**, satış tarixçəsi. Axtarış, tək-tək və ya seçilmişləri / hamısını **bərpa et**. Bərpa edilən məhsul və onun satış tarixçəsi hər yerdə yenidən görünür. Stok və AI təklifləri öz-özünə qayıtmır: stok yeni partiya ilə, təkliflər növbəti AI analizi ilə yaranır. Hər bərpa audit jurnalına yazılır (`catalog.variant_restored`).
- Silinmiş məhsulun satış tarixçəsi silinmə müddətində dashboard və analitika **cəmlərinə daxil olmur**; bərpa edəndə cəmlərə qayıdır.
- İdxal: silinmiş məhsulun SKU-su ilə **məhsullar faylı** yüklənərsə, məhsul avtomatik bərpa olunur. Satış/partiya/qiymət faylında isə silinmiş SKU üçün sətir aydın xəta verir («Product … was deleted. Restore it…»), çünki məlumat gizli məhsula yazılardı.
- 0025-dən əvvəl silinmiş məhsullar miqrasiya ilə gizlədilir və «kim silib» audit jurnalından bərpa olunur.
- Kataloq məhsulunu silmək üçün stok qalmamalıdır. Bütün məlumatı silmək üçün İdxal səhifəsindəki «Məlumatları sil» və ya `pnpm db:clear` işlədilir.

## İdxal: «Gözləyir»

Yoxlanıb amma təsdiqlənməyən yükləmələr tarixçədə «Gözləyir» görünür. Orada **Təsdiqlə** (bazaya yazır) və **Ləğv et** (silir) düymələri var. Yazılandan sonra AI analizi avtomatik işləyir. «Yalnız yoxla» heç nə yazmır.

## Real məhsul şəkilləri (`pnpm db:photos`)

Öz kompüterinizdə (internet lazımdır) işlədin: `pnpm db:photos` hər şəkilsiz məhsul üçün Open Food Facts-də axtarır, tapılan **ad və linki göstərir**, heç nə yazmır. Siyahını oxuyun, düzgündürsə `pnpm db:photos --yes`. Ad 60%-dən az uyğun gələndə şəkil qoyulmur (yanlış məhsuldan şəkil olmasın). Şəkil kopyalanmır, yalnız link saxlanır. Bütün məhsulların şəkli tapılmayacaq: yerli/DEMO məhsulların çoxu Open Food Facts-də yoxdur, onlar çəkilmiş şəkillə qalır.

## Boykot filtri (Parametrlər düyməsi və sol menyu → «Boykot filtri»)

- **Parametrlər → «Boykot məhsulları» düyməsi:** bir basışla hazır siyahılar (Coca-Cola və digərləri) əlavə olunur və filtr açılır, yəni bütün boykot məhsulları kənara qoyulur (stok, endirimlər, rəqəmlər və **jurnal**). Yenidən basanda hamısı qayıdır. Burada sətirlərin saxlandığı yer yenə həmin siyahıdır; tək-tək marka əlavə etmək/söndürmək üçün «Siyahını dəyiş» düyməsi tam səhifəyə aparır.

- **Siyahı:** marka və ya söz yazırsınız (məs. `Fanta`); məhsulun markasında və ya adında həmin söz keçirsə (böyük/kiçik hərf fərqi yoxdur) o məhsul uyğun sayılır. İki hazır siyahı var (internetdən araşdırılıb, mənbələri kartda yazılıb): *Azərbaycan sosial şəbəkə çağırışı* (McDonald's, Burger King, Papa John's, Johnson & Johnson) və *BDS çağırış etdiyi ərzaq/məişət markaları* (Coca-Cola, Fanta, Sprite, Schweppes, SodaStream, Sabra, Osem, Ahava, Carrefour). Bunlar yalnız açıq çağırışların olduğunu göstərir, doğruluğunu sistem qiymətləndirmir; hər sözü söndürmək və ya silmək olar.
- **Filtr açıq olanda:** uyğun məhsullar məhsul siyahısından, stokdan, vaxtı bitənlərdən, AI təkliflərindən, dashboard və analitika rəqəmlərindən (satış daxil), köçürmələrdən və **jurnaldan** çıxır. **Bazadan heç nə silinmir.** Filtri bağlayanda hamısı dərhal qayıdır.
- **Necə işləyir (0024):** `boycott_hidden_variants` cədvəli uyğun məhsulları saxlayır (yalnız filtr açıq olanda); məhsul daşıyan 10 cədvəldə «yalnız oxu» sorğularında (GET) bu sətirləri gizlədən məhdudlaşdırıcı RLS qaydası var. Yazma əməliyyatları (idxal, AI analizi, stok qəbulu) hər şeyi görür, ona görə yüklənən fayllar və AI məlumat itirmir. Yeni/adı dəyişən məhsul trigger ilə dərhal yoxlanır.
- **Qeyd:** gizlədilən məhsula AI analizi yenə təklif yaradır, amma o təkliflər ekranda və jurnalda görünmür.
