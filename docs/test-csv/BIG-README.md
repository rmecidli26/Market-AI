# Böyük test məlumatı (400 məhsul)

Yükləmə sırası (İdxal səhifəsi), hər fayl üçün **Filial** seçin (faylda filial kodu yoxdur):

1. `big1-mehsullar.csv` — 400 məhsul (Məhsullar, filial seçilmir)
2. `big2-partiyalar.csv` — 723 partiya (87 kritik, 91 yüksək, 197 orta, 96 aşağı, 252 uzaq)
3. `big3a` … `big3f-satislar.csv` — 90 günlük satış, 6 fayl (hər biri 15 gün, təxminən 5800 sətir). Həftəsonu artımı, maaş günləri, trend, mövsümi məhsullar və kampaniya həftələri var, qrafik təbii görünür.

"Yüklə və bazaya yaz" düyməsi yoxlayır, səhv yoxdursa yazır, sonra AI analizini özü işlədir.
Başqa filiala da eyni faylları yükləmək olar (hər filialın öz datası olur).

Tarixlər 2026-12-14-ə görədir. Başqa gün üçün: `python3 generate-big.py YYYY-MM-DD`.
