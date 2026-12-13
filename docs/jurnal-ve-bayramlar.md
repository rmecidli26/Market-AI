# Endirim jurnalı və bayram qaydaları

## Jurnal (menyu: Endirimlər → Endirim jurnalı)

Jurnal AI-nin endirim təklif etdiyi məhsullardan avtomatik qurulan mağaza kataloqudur.

- **Mənbə:** `Təklif olunmuş` və `Təsdiqlənmiş` endirimlər (vaxtı keçməyənlər). Hər məhsul bir dəfə düşür, birdən çox filialda təklif olunubsa ən dərin endirim götürülür. Filial seçilibsə yalnız o filialın məhsulları.
- **Hədd:** vaxtı yaxınlaşan və endirim təklif olunan məhsulların sayı **30**-a çatanda jurnal özü açılır. Daha az olanda proqres göstərilir, istəsəniz «Yenə də jurnal yarat» ilə yarada bilərsiniz.
- **Səhifə:** köhnə qiymət üstündən xətlə, yeni qiymət böyük şriftlə, endirim faizi dairədə. Hər səhifədə 9 məhsul, ön üz və arxa üz var.
- **Kitab kimi vərəqləmək:** «Əvvəlki / Növbəti» düymələri, səhifəyə klik və ya ← → düymələri.
- **Rənglər:** seçdiyiniz temanın rənglərində (Ayarlar → Tema). Tema dəyişəndə jurnal da dəyişir.
- **PDF:** «PDF kimi endir» düyməsi A4 səhifələrlə çap pəncərəsini açır; printer yerinə «PDF kimi saxla» seçin. Brauzerdə əlavə quraşdırma və ya xarici xidmət lazım deyil.
- Alıcı üçün açıq səhifə (`/deals`) dəyişməyib; jurnal yalnız idarə panelindədir.

## Bayram qaydaları (fuzzy məntiq)

`apps/api/src/ai/holidays.ts` bayram təqvimini saxlayır: Yeni il, Qadınlar günü, Novruz, 9 May, 28 May, 15 İyun və Ramazan / Qurban bayramları. Sabit tarixli bayramlar hər il təkrarlanır. Ramazan və Qurban bayramları ay təqvimi ilə gəldiyi üçün tarixləri il-il yazılıb (təxmini; rəsmi tarix elan olunanda həmin sətri düzəldin).

Bayrama yaxınlıq 0–1 arası yeni fuzzy girişidir (`holiday`: yoxdur / yaxın / davam edir). Bayramdan əvvəlki son 3 gündə və bayram günlərində dəyər 1-dir, əvvəlki günlərdə azalır. Dörd yeni qayda insan kimi düşünür:

| Qayda | Nə zaman | Nəticə |
|---|---|---|
| H1 | Bayram, vaxtına ~1 ay qalıb, stok satışdan çoxdur | kiçik endirim |
| H2 | Bayram, vaxtına 2 həftədən az qalıb, stok çoxdur | orta endirim |
| H3 | Bayram, vaxtına çox az qalıb | güclü endirim |
| H4 | Bayram, amma məhsul özü sürətlə satılır | endirim yox |

Endirim yenə də optimizatordan keçir: satışdan və tullantıdan qənaət etməsə və ya maya dəyərinin altına düşsə təklif edilmir. Bayram təsiri təklifin izahında («AI niyə bunu təklif etdi») görünür. Əvvəl saxlanmış fuzzy ayarları bayram girişi olmadan da işləyir: mühərrik onu özü əlavə edir.

## Çap və PDF

Jurnal səhifəsində iki ayrı düymə var:

- **Çap et** brauzerin çap pəncərəsini açır (printerə göndərmək üçün).
- **PDF kimi endir** A4 səhifələri brauzerdə şəkilə çevirib `Market-AI-jurnal-TARİX.pdf` faylı kimi birbaşa yükləyir (`apps/console/src/lib/pdf.ts`, əlavə kitabxana yoxdur). PDF-də səhifələr şəkil kimidir, mətn seçilmir. Məhsul şəkilləri `image_url` ünvanından gəlirsə, həmin saytın başqa saytlara icazə verməsi (CORS) lazımdır; icazə yoxdursa o məhsul şəkilsiz çıxır. Alınmasa «Çap et» işləyir.

## Üz qabığı dizaynları

Jurnalın üstündə «Üz qabığı» sətri var. Seçim brauzerdə yadda qalır (hər menecer öz brauzerində seçir).

- **Avto (tarixə görə):** Yeni il (1 dekabr – 5 yanvar), 8 Mart (24 fevral – 8 mart), Novruz (9–26 mart); Ramazan və Qurban bayramlarında AI-nin bayram məlumatına görə «Bayram» dizaynı; digər vaxtlarda «Təbiət».
- **Əl ilə:** Klassik (admin teması), Yeni il, Novruz, 8 Mart, Bayram, Təbiət və Portret (ən böyük endirimli məhsul böyük çərçivədə).
- Hər dizaynın arxa üz qabığı da eyni üslubdadır. Rəsmlər `apps/console/src/components/journal-covers.tsx` faylında SVG ilə çəkilib, başqa bayram əlavə etmək üçün `COVER_KEYS`, `autoCover` və `Scene` hissələrinə baxın.

## Xüsusi günlər təqvimi

Jurnal səhifəsindəki «Xüsusi günlər təqvimi» kartında gün seçilir (təqvimdən və ya tarix sahəsindən), adı yazılır («Sevgililər günü» kimi) və təqvimə əlavə olunur (`discount.approve` icazəsi; baxmaq üçün `discount.view`). Hazır düymələr: Sevgililər günü, 8 Mart, Novruz, Analar günü, Uşaqları qoruma günü, Yeni il.

«Jurnal hazırla» basılanda:

1. **Üz qabığını sistem seçir.** Günün adına görə dizayn tapılır (sevgili → ürəklər və qızılgüllər, Yeni il, 8 Mart, Novruz, Ramazan/Qurban, təbiət). Tanınmayan adlara adından rəng çıxarılan şənlik dizaynı (konfeti, balonlar) verilir. Başlıq «{ad} endirimləri» olur. Dizaynı yuxarıdakı «Üz qabığı» sətrindən dəyişmək olar.
2. **Jurnal o tarixə görə qurulur** (`GET /ai/preview?date=YYYY-MM-DD`). Hazırda anbarda olan partiyalardan o tarixdə hələ satıla bilən, amma bitməsinə 30 gündən az qalacaq olanlar götürülür. Mühərrik satış sürətinə görə o günə qədər nə qədər qalacağını hesablayır (köhnə partiyalar əvvəl satılır) və o günün şərtlərinə görə endirim məsləhət görür. Bu yalnız proqnozdur, təklif kimi saxlanmır və təsdiq tələb etmir. O vaxta qədər anbara gələcək yeni mal nəzərə alınmır.
3. Gün təqvimdə `journal_events` cədvəlində saxlanır (şirkət daxilində hamıya görünür), `0019_journal_events.sql` miqrasiyası lazımdır.

Öz şəklinizi üz qabığı etmək üçün «Şəkil yüklə» düyməsi var (şəkil yalnız həmin brauzerdə saxlanır). Real foto üçün bu yol tövsiyə olunur, rəsmlər sxematikdir.

Əlavə dizaynlar: Ramazan/Qurban bayramı (aypara, fənərlər, məscid siluetləri), Neftçilər günü (neft qülləsi, Xəzər, alov), Uşaq günü (göy qurşağı, balonlar), Müəllimlər günü (lövhə, kitablar, qələm), Milli bayram (bayraq rəngləri). Təqvimdəki «Ramazan bayramı» və «Qurban bayramı» düymələri növbəti təxmini tarixi yazır (hər il dəqiqləşdirin; cədvəl `journal/page.tsx` içində `MOVING_DAYS`). Qeyd: 20 yanvar hüzn günüdür, ona görə heç bir şən dizayn ona təyin olunmur.
