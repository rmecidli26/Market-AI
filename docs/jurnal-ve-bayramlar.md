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
