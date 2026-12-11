/**
 * Realistic supermarket catalog for the demo company.
 *
 * Shelf prices (AZN) were taken from the public Araz Supermarket and Bravo Supermarket listings on Wolt
 * (Baku, Nov–Dec 2026); each group names its source.
 * `old` is the crossed-out regular price where the shop showed a promotion. Barcodes are NOT the real
 * ones (in-store 2xx range), cost prices are estimates from typical category margins, and all sales,
 * stock and price history are generated. Nothing here is the shop's own business data.
 */
export type Group = {
  code: string;
  name: string;
  category: string;
  /** shelf life in days */
  shelf: number;
  /** average units a mid-size branch sells per day for a typical item of the group */
  demand: number;
  /** gross margin on the regular price */
  margin: number;
  /** shop whose shelf prices were used (default Araz Supermarket) */
  source?: string;
};

export const CATEGORIES: Record<string, number> = {
  // top-level category → maximum discount % the AI may propose (subcategories inherit it)
  'İçkilər': 40,
  'Süd məhsulları və yumurta': 50,
  'Çörək': 60,
  'Ət, toyuq və kolbasa': 45,
  'Meyvə-tərəvəz': 60,
  'Bakaleya': 30,
  'Dondurulmuş məhsullar': 35,
  'Şirniyyat və qəlyanaltı': 40,
};

/** Category tree: subcategory → its top-level category. Products sit in a subcategory, like real shops do. */
export const SUBCATEGORIES: Record<string, string> = {
  'Qazlı içkilər': 'İçkilər',
  'Su və mineral su': 'İçkilər',
  'Şirələr': 'İçkilər',
  'Süd və kefir': 'Süd məhsulları və yumurta',
  'Qatıq və ayran': 'Süd məhsulları və yumurta',
  'Kəsmik və xama': 'Süd məhsulları və yumurta',
  'Pendir': 'Süd məhsulları və yumurta',
  'Kərə yağı': 'Süd məhsulları və yumurta',
  'Yumurta': 'Süd məhsulları və yumurta',
  'Çörək və lavaş': 'Çörək',
  'Toyuq': 'Ət, toyuq və kolbasa',
  'Mal və quzu əti': 'Ət, toyuq və kolbasa',
  'Kolbasa və delikates': 'Ət, toyuq və kolbasa',
  'Meyvə': 'Meyvə-tərəvəz',
  'Tərəvəz': 'Meyvə-tərəvəz',
  'Bitki yağları': 'Bakaleya',
  'Düyü, makaron və taxıl': 'Bakaleya',
  'Çay': 'Bakaleya',
  'Qəhvə': 'Bakaleya',
  'Şəkər və qənd': 'Bakaleya',
  'Konservlər': 'Bakaleya',
  'Dondurulmuş tərəvəz və meyvə': 'Dondurulmuş məhsullar',
  'Yarımfabrikatlar': 'Dondurulmuş məhsullar',
  'Çips və qəlyanaltı': 'Şirniyyat və qəlyanaltı',
  'Şokolad və peçenye': 'Şirniyyat və qəlyanaltı',
};

/** Where each group's shelf prices come from (Wolt listings, Nov–Dec 2026). */
export const SOURCES: Record<string, string> = {
  'Araz Supermarket': 'https://wolt.com/az/aze/baku/venue/araz-supermarket',
  'Bravo Supermarket (Globus Center)': 'https://wolt.com/en/aze/baku/venue/bravo-supermarket-globus-centre',
};

export const GROUPS: Group[] = [
  { code: 'COCA-COLA', name: 'Coca-Cola', category: 'Qazlı içkilər', shelf: 180, demand: 9, margin: 0.28 },
  { code: 'SU', name: 'Su və mineral su', category: 'Su və mineral su', shelf: 365, demand: 10, margin: 0.3 },
  { code: 'SIRE', name: 'Meyvə şirələri', category: 'Şirələr', shelf: 270, demand: 4, margin: 0.3 },
  { code: 'LIMONAD', name: 'Limonad və sərinləşdirici içkilər', category: 'Qazlı içkilər', shelf: 180, demand: 3, margin: 0.3 },
  { code: 'SUD', name: 'Süd', category: 'Süd və kefir', shelf: 10, demand: 9, margin: 0.24 },
  { code: 'QATIQ', name: 'Qatıq və ayran', category: 'Qatıq və ayran', shelf: 14, demand: 6, margin: 0.26 },
  { code: 'KESMIK', name: 'Kəsmik və xama', category: 'Kəsmik və xama', shelf: 20, demand: 3.5, margin: 0.27 },
  { code: 'PENDIR', name: 'Pendir', category: 'Pendir', shelf: 45, demand: 2.5, margin: 0.27 },
  { code: 'KERE-YAGI', name: 'Kərə yağı', category: 'Kərə yağı', shelf: 60, demand: 2.2, margin: 0.22, source: 'Bravo Supermarket (Globus Center)' },
  { code: 'YUMURTA', name: 'Yumurta', category: 'Yumurta', shelf: 25, demand: 7, margin: 0.22 },
  { code: 'CHOREK', name: 'Çörək və lavaş', category: 'Çörək və lavaş', shelf: 3, demand: 16, margin: 0.26 },
  { code: 'TOYUQ', name: 'Toyuq məhsulları', category: 'Toyuq', shelf: 6, demand: 3, margin: 0.25 },
  { code: 'ET', name: 'Ət məhsulları', category: 'Mal və quzu əti', shelf: 5, demand: 1.6, margin: 0.24 },
  { code: 'KOLBASA', name: 'Kolbasa və servelat', category: 'Kolbasa və delikates', shelf: 30, demand: 2.2, margin: 0.28, source: 'Bravo Supermarket (Globus Center)' },
  { code: 'MEYVE', name: 'Meyvələr', category: 'Meyvə', shelf: 12, demand: 6, margin: 0.36 },
  { code: 'TEREVEZ', name: 'Tərəvəzlər', category: 'Tərəvəz', shelf: 10, demand: 7, margin: 0.35, source: 'Bravo Supermarket (Globus Center)' },
  { code: 'YAG', name: 'Bitki yağları', category: 'Bitki yağları', shelf: 365, demand: 2.2, margin: 0.2 },
  { code: 'TAXIL', name: 'Düyü, makaron və taxıl', category: 'Düyü, makaron və taxıl', shelf: 540, demand: 2.6, margin: 0.24 },
  { code: 'CAY', name: 'Çay', category: 'Çay', shelf: 720, demand: 2, margin: 0.28 },
  { code: 'QEHVE', name: 'Qəhvə', category: 'Qəhvə', shelf: 540, demand: 4, margin: 0.3, source: 'Bravo Supermarket (Globus Center)' },
  { code: 'SEKER', name: 'Şəkər və qənd', category: 'Şəkər və qənd', shelf: 720, demand: 2.6, margin: 0.15 },
  { code: 'KONSERV', name: 'Konservlər', category: 'Konservlər', shelf: 720, demand: 1.6, margin: 0.28, source: 'Bravo Supermarket (Globus Center)' },
  { code: 'DONDURULMUS', name: 'Dondurulmuş tərəvəz və meyvə', category: 'Dondurulmuş tərəvəz və meyvə', shelf: 270, demand: 1.4, margin: 0.3, source: 'Bravo Supermarket (Globus Center)' },
  { code: 'YARIMFABRIKAT', name: 'Pelmeni, nugets və yarımfabrikatlar', category: 'Yarımfabrikatlar', shelf: 180, demand: 1.6, margin: 0.3, source: 'Bravo Supermarket (Globus Center)' },
  { code: 'CIPS', name: 'Çips və qəlyanaltı', category: 'Çips və qəlyanaltı', shelf: 180, demand: 2.6, margin: 0.32 },
  { code: 'SIRNIYYAT', name: 'Şirniyyat', category: 'Şokolad və peçenye', shelf: 240, demand: 2.4, margin: 0.33 },
];

/** [group code, brand, product name, size, price AZN, regular price AZN if on promotion, shelf-life override] */
export type Item = [string, string, string, string, number, number?, number?];

export const ITEMS: Item[] = [
  // Coca-Cola
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola', '0.3 l', 0.7],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola banka', '0.33 l', 1.4],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola şüşə', '0.33 l', 1.5],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola', '0.5 l', 1.0],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola', '1 l', 1.4],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola', '1.5 l', 1.8],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola', '2 l', 2.3],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola', '2.5 l', 2.6],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola Zero', '0.5 l', 1.0],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola Zero', '1 l', 1.4],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola Zero', '2 l', 2.3],
  ['COCA-COLA', 'Coca-Cola', 'Coca-Cola Zero banka', '0.33 l', 1.4],
  // Water
  ['SU', 'Sirab', 'Sirab qazsız su', '0.5 l', 0.7],
  ['SU', 'Sirab', 'Sirab qazsız su', '1 l', 1.0],
  ['SU', 'Sirab', 'Sirab qazsız su', '1.5 l', 1.2],
  ['SU', 'Sirab', 'Sirab qazlı su', '0.5 l', 0.8],
  ['SU', 'Sirab', 'Sirab qazlı su', '1.5 l', 1.4],
  ['SU', 'Badamlı', 'Badamlı qazsız su', '0.5 l', 0.7],
  ['SU', 'Badamlı', 'Badamlı qazsız su', '1.5 l', 0.99, 1.2],
  ['SU', 'Badamlı', 'Badamlı qazlı su', '1 l', 1.2],
  ['SU', 'Borjomi', 'Borjomi mineral su', '0.5 l', 1.55],
  ['SU', 'Borjomi', 'Borjomi mineral su', '1 l', 2.35, 2.7],
  ['SU', 'Bonaqua', 'Bonaqua qazsız su', '2 l', 1.1],
  ['SU', 'Slavyanka', 'Slavyanka qazsız su', '5 l', 1.69, 2.7],
  // Juices
  ['SIRE', 'Sandora', 'Sandora multivitamin şirəsi', '1 l', 2.99, 3.79],
  ['SIRE', 'Sandora', 'Sandora şaftalı şirəsi', '1 l', 2.99, 3.79],
  ['SIRE', 'Sandora', 'Sandora albalı şirəsi', '1 l', 4.39],
  ['SIRE', 'Cappy', 'Cappy albalı şirəsi', '200 ml', 0.6],
  ['SIRE', 'Cappy', 'Cappy multimeyvə şirəsi', '200 ml', 0.6],
  ['SIRE', 'Natura', 'Natura alma şirəsi', '1 l', 1.95, 2.4],
  ['SIRE', 'Natura', 'Natura nar şirəsi', '1 l', 1.95, 2.4],
  ['SIRE', 'Natura', 'Natura multivitamin şirəsi', '1 l', 1.95, 2.4],
  ['SIRE', 'Moy', 'Moy portağal nektarı', '0.95 l', 1.49, 1.95],
  ['SIRE', 'Moy', 'Moy tropik meyvələr şirəsi', '1.93 l', 3.19, 4.0],
  ['SIRE', 'Jalə', 'Jalə multivitamin şirəsi', '1 l', 2.8],
  // Lemonades
  ['LIMONAD', 'Slavyanka', 'Slavyanka limonad Düşes', '1.5 l', 2.19],
  ['LIMONAD', 'Slavyanka', 'Slavyanka limonad Tərxun', '1.5 l', 2.19],
  ['LIMONAD', 'Deneb', 'Deneb Tərxun limonad şüşə', '450 ml', 1.95],
  ['LIMONAD', 'Xiliani', 'Xiliani Düşes limonad', '1 l', 2.3],
  ['LIMONAD', 'Schweppes', 'Schweppes tonik banka', '330 ml', 1.5],
  ['LIMONAD', 'Efes', 'Efes alkoqolsuz pivə banka', '0.5 l', 2.8],
  // Milk
  ['SUD', 'Azərsüd', 'Azərsüd süd 3.2%', '1 l', 2.89],
  ['SUD', 'Azərsüd', 'Azərsüd süd 2.4%', '1 l', 2.8],
  ['SUD', 'Azərsüd', 'Azərsüd süd 1.5%', '1 l', 2.19, 2.69],
  ['SUD', 'Azərsüd', 'Azərsüd laktozasız süd 1.5%', '1 l', 3.35],
  ['SUD', 'Milla', 'Milla süd 3.2%', '1 l', 2.89],
  ['SUD', 'Milla', 'Milla süd 2.5%', '1 l', 2.39, 2.79],
  ['SUD', 'Milla', 'Milla süd 1.5%', '1 l', 1.99, 2.69],
  ['SUD', 'Atena', 'Atena süd 3.2%', '1 l', 2.9],
  ['SUD', 'Prostokvashino', 'Prostokvashino süd 3.2%', '1 l', 5.6],
  ['SUD', 'Minskaya Marka', 'Minskaya Marka süd 3.2%', '1 l', 2.65, 3.1],
  ['SUD', 'Çudo', 'Çudo şokoladlı süd kokteyli', '200 ml', 1.19, 1.4],
  // Yoghurt & ayran
  ['QATIQ', 'Azərsüd', 'Azərsüd kənd qatığı 3.2%', '1 kg', 3.19, 3.79],
  ['QATIQ', 'Azərsüd', 'Azərsüd kənd qatığı', '450 g', 2.35],
  ['QATIQ', 'Milla', 'Milla qatıq 1.5%', '500 g', 1.75, 2.0],
  ['QATIQ', 'Milla', 'Milla qatıq 3.5%', '1 kg', 3.29, 3.75],
  ['QATIQ', 'Sab', 'Sab camışlı qatıq', '400 g', 2.4],
  ['QATIQ', 'Qaymaq', 'Qaymaq qatıq', '870 g', 4.3],
  ['QATIQ', 'Azərsüd', 'Azərsüd kefir 1.5%', '1 l', 2.7],
  ['QATIQ', 'Milla', 'Milla ayran', '1 l', 2.59],
  ['QATIQ', 'Milla', 'Milla ayran', '300 ml', 1.0],
  ['QATIQ', 'Azərsüd', 'Azərsüd ayran 1.4%', '1 l', 2.6],
  ['QATIQ', 'Atena', 'Atena ayran', '1 l', 2.59],
  // Kəsmik & xama
  ['KESMIK', 'Azərsüd', 'Azərsüd kəsmik pəhriz 0.5%', '180 g', 2.4],
  ['KESMIK', 'Qaymaq', 'Qaymaq kəsmik yağlı 18%', '200 g', 3.65],
  ['KESMIK', 'Dr. Milk', 'Dr. Milk kəsmik 9%', '180 g', 2.4],
  ['KESMIK', 'Minskaya Marka', 'Minskaya Marka kəsmik 2%', '350 g', 3.25, 3.85],
  ['KESMIK', 'Danissimo', 'Danissimo Bravo kəsmik', '130 g', 2.65],
  ['KESMIK', 'Azərsüd', 'Azərsüd xama 20%', '325 g', 3.1],
  ['KESMIK', 'Azərsüd', 'Azərsüd xama 15%', '325 g', 2.8],
  ['KESMIK', 'Milla', 'Milla xama 20%', '300 g', 2.59, 3.1],
  ['KESMIK', 'Ehrmann', 'Ehrmann Smetanovna xama 20%', '375 g', 4.7],
  ['KESMIK', 'Azərsüd', 'Azərsüd qaymaq', '200 g', 2.9],
  // Cheese
  ['PENDIR', 'Azərsüd', 'Azərsüd bəyaz pendir', '400 g', 5.55],
  ['PENDIR', 'Azərsüd', 'Azərsüd çanaq pendiri', '400 g', 6.1],
  ['PENDIR', 'Milla', 'Milla ağ pendir', '500 g', 5.19, 5.99],
  ['PENDIR', 'Milla', 'Milla ağ pendir', '250 g', 3.5],
  ['PENDIR', 'Göyçay', 'Göyçay çanaq pendiri', '500 g', 5.65, 7.0],
  ['PENDIR', 'Atena', 'Atena İsmayıllı pendir 21%', '400 g', 5.65],
  ['PENDIR', 'Tac', 'Tac Holland pendiri', '250 g', 3.55],
  ['PENDIR', 'Atena', 'Atena Holland pendir 45%', '250 g', 4.05],
  ['PENDIR', 'Azərsüd', 'Azərsüd Mozzarella rendelənmiş', '200 g', 4.4],
  // Eggs
  ['YUMURTA', 'Tac', 'Tac Giləzi ağ yumurta', '10 pcs', 1.89, 2.4],
  ['YUMURTA', 'Tac', 'Tac Giləzi sarı yumurta', '10 pcs', 1.99, 2.6],
  ['YUMURTA', 'Tac', 'Tac ağ yumurta', '10 pcs', 2.85],
  ['YUMURTA', 'Tac', 'Tac kənd yumurtası', '10 pcs', 3.95],
  ['YUMURTA', 'Abad', 'Abad kənd yumurtası', '10 pcs', 4.0],
  // Bread
  ['CHOREK', 'Binə', 'Binə zavod çörəyi böyük', '1 pcs', 0.65],
  ['CHOREK', 'Delta', 'Delta zavod çörəyi', '600 g', 0.8],
  ['CHOREK', 'N1', 'N1 kəpəkli çörək', '400 g', 1.15],
  ['CHOREK', 'N1', 'N1 Borodino çörəyi', '400 g', 1.15],
  ['CHOREK', 'Çörəkçi', 'Çörəkçi baton sadə', '400 g', 1.05],
  ['CHOREK', 'Çörəkçi', 'Çörəkçi tost çörəyi', '600 g', 1.7, undefined, 5],
  ['CHOREK', 'Xonça', 'Xonça təndir çörəyi kiçik', '1 pcs', 0.55],
  ['CHOREK', 'Sac', 'Sac lavaşı', '1 pcs', 0.8],
  ['CHOREK', 'Tac', 'Tac doyumluq lavaş 10 ədəd', '10 pcs', 2.0, undefined, 4],
  ['CHOREK', 'Harry\'s', 'Harry\'s American sendviç çörəyi', '470 g', 2.99, 3.7, 7],
  // Chicken
  ['TOYUQ', 'Mərcan', 'Mərcan təzə toyuq soyudulmuş', '1 kg', 6.59, 7.75],
  ['TOYUQ', 'Tamlı', 'Tamlı toyuq filesi təzə', '1 kg', 8.99, 10.4],
  ['TOYUQ', 'Tamlı', 'Tamlı toyuq bud dibi təzə', '1 kg', 6.49, 7.7],
  ['TOYUQ', 'Tamlı', 'Tamlı bütöv toyuq təzə', '1 kg', 5.99, 7.35],
  ['TOYUQ', 'İslami Kəsim', 'İslami Kəsim toyuq qanadı', '1 kg', 6.59, 7.3],
  ['TOYUQ', 'Mərcan', 'Mərcan toyuq qanadı donmuş', '1 kg', 8.05, undefined, 180],
  ['TOYUQ', 'Ləzzət', 'Ləzzət donmuş toyuq', '1 kg', 6.95, undefined, 180],
  // Meat
  ['ET', 'Ət', 'Dana əti sümüksüz', '1 kg', 21.99, 22.99],
  ['ET', 'Ət', 'Mal əti qiyməsi (farş)', '1 kg', 15.99, undefined, 3],
  ['ET', 'Ət', 'Quzu əti bütöv', '1 kg', 21.99],
  ['ET', 'Ət', 'Dana ciyəri', '1 kg', 15.99, undefined, 3],
  // Fruit & veg
  ['MEYVE', 'Yerli', 'Alma Gala', '1 kg', 1.69, 2.49, 30],
  ['MEYVE', 'Yerli', 'Alma Qızıl Əhməd', '1 kg', 4.99, undefined, 30],
  ['MEYVE', 'İdxal', 'Banan', '1 kg', 2.99, undefined, 7],
  ['MEYVE', 'İdxal', 'Portağal', '1 kg', 1.99, 2.99, 21],
  ['MEYVE', 'Yerli', 'Mandarin', '1 kg', 1.89, 2.29, 18],
  ['MEYVE', 'Yerli', 'Nar', '1 kg', 2.99, 3.49, 30],
  ['MEYVE', 'Yerli', 'Kivi', '1 kg', 2.49, 2.99, 21],
  ['MEYVE', 'Yerli', 'Feyxoa', '1 kg', 4.99, undefined, 10],
  ['MEYVE', 'Yerli', 'Armud Santa Mariya', '1 kg', 1.99, 2.69, 14],
  ['MEYVE', 'Yerli', 'Limon Astara', '1 pcs', 0.25, 0.39, 30],
  // Oil
  ['YAG', 'Final', 'Final günəbaxan yağı', '1 l', 4.65, 5.3],
  ['YAG', 'Final', 'Final qarğıdalı yağı', '1 l', 5.65, 6.75],
  ['YAG', 'Final', 'Final günəbaxan yağı', '2 l', 8.65, 10.15],
  ['YAG', 'Zolotoe Solnışko', 'Zolotoe Solnışko günəbaxan yağı', '1 l', 5.05],
  ['YAG', 'Tac', 'Tac günəbaxan yağı', '1 l', 3.99, 4.95],
  ['YAG', 'Komili', 'Komili günəbaxan yağı', '1 l', 7.0],
  ['YAG', 'Borges', 'Borges zeytun yağı Extra Virgin', '500 ml', 14.79, 17.0],
  // Grains
  ['TAXIL', 'Ankara', 'Ankara makaron Burgu', '500 g', 1.55, 1.9],
  ['TAXIL', 'Ankara', 'Ankara spagetti', '500 g', 1.55, 1.9],
  ['TAXIL', 'Barilla', 'Barilla Fusilli', '450 g', 2.85],
  ['TAXIL', 'Doymak', 'Doymak makaron Burgu', '500 g', 1.05, 1.39],
  ['TAXIL', 'Sultan', 'Sultan Basmati düyü', '1 kg', 4.95, 5.95],
  ['TAXIL', 'Tamaşa', 'Tamaşa düyü', '1 kg', 4.5],
  ['TAXIL', 'Tac', 'Tac Basmati düyü', '1 kg', 3.89, 4.35],
  ['TAXIL', 'Yerli', 'Qırmızı mərcimək', '1 kg', 1.99],
  ['TAXIL', 'Yerli', 'Qarabaşaq', '1 kg', 1.9],
  ['TAXIL', 'Makfa', 'Makfa un', '1 kg', 2.0],
  // Tea & coffee
  ['CAY', 'Azərçay', 'Azərçay Buket qara çay', '450 g', 11.19, 13.75],
  ['CAY', 'Azərçay', 'Azərçay Buket 25 paket', '50 g', 1.99, 2.45],
  ['CAY', 'Beta', 'Beta Earl Grey çay', '250 g', 8.09],
  ['CAY', 'Ahmad', 'Ahmad Earl Grey çay', '100 g', 3.95],
  ['CAY', 'Final', 'Final Çay Super', '225 g', 6.05],
  ['CAY', 'Tess', 'Tess Pleasure qara çay', '100 g', 2.39, 3.2],
  // Sugar
  ['SEKER', 'İmişli', 'İmişli şəkər tozu', '1 kg', 1.49],
  ['SEKER', 'Azərşəkər', 'Azərşəkər şəkər tozu', '5 kg', 10.0],
  ['SEKER', 'Tac', 'Tac şəkər tozu', '1.5 kg', 3.0],
  ['SEKER', 'Azərşəkər', 'Azərşəkər kəllə qənd', '800 g', 2.95],
  ['SEKER', 'Tac', 'Tac kəllə qənd', '500 g', 1.79, 2.15],
  ['SEKER', 'Bolluq', 'Bolluq kəllə qənd', '700 g', 2.39, 2.8],
  // Chips
  ['CIPS', 'Lay\'s', 'Lay\'s xama-soğan', '70 g', 1.59, 1.99],
  ['CIPS', 'Lay\'s', 'Lay\'s pendirli', '140 g', 3.89],
  ['CIPS', 'Lay\'s', 'Lay\'s paprika', '70 g', 1.59, 1.99],
  ['CIPS', 'Doritos', 'Doritos Naço', '130 g', 3.49, 3.9],
  ['CIPS', 'Chipsim', 'Chipsim pendir', '140 g', 2.49, 2.9],
  ['CIPS', 'Pringles', 'Pringles Sour Cream & Onion', '165 g', 4.79, 6.99],
  ['CIPS', 'Cheetos', 'Cheetos pendir', '85 g', 1.49, 1.8],
  ['CIPS', 'Tac', 'Tac çips kabab', '65 g', 0.99, 1.25],
  // Sweets
  ['SIRNIYYAT', 'Alpen Gold', 'Alpen Gold südlü şokolad', '85 g', 2.59, 3.49],
  ['SIRNIYYAT', 'Alpen Gold', 'Alpen Gold fındıqlı şokolad', '90 g', 2.59, 3.49],
  ['SIRNIYYAT', 'Kinder', 'Kinder Bueno', '43 g', 2.3],
  ['SIRNIYYAT', 'Nutella', 'Nutella', '350 g', 11.6],
  ['SIRNIYYAT', 'Raffaello', 'Raffaello', '150 g', 8.8],
  ['SIRNIYYAT', 'Eti', 'Eti Crax pendirli kreker', '136 g', 1.4],
  ['SIRNIYYAT', 'Eti', 'Eti Hoşbeş fındıq kremli', '142 g', 2.3],
  ['SIRNIYYAT', '7 Days', '7 Days mini kruassan kakao', '200 g', 3.19, 4.59, 120],
  ['SIRNIYYAT', 'Bismak', 'Bismak Waflim çiyələk', '200 g', 1.5],
  // ---- Bravo Supermarket (Globus Center), Wolt, Dec 2026 ----
  // Butter
  ['KERE-YAGI', 'Anchor', 'Anchor kərə yağı', '180 g', 5.45],
  ['KERE-YAGI', 'Anchor', 'Anchor kərə yağı', '380 g', 11.0],
  ['KERE-YAGI', 'Valio', 'Valio kərə yağı', '200 g', 4.99, 5.85],
  ['KERE-YAGI', 'President', 'President kərə yağı 82%', '200 g', 8.3],
  ['KERE-YAGI', 'Gerda', 'Gerda kərə yağı', '200 g', 4.29, 5.69],
  ['KERE-YAGI', 'Kalinka', 'Kalinka kərə yağı', '500 g', 5.2],
  ['KERE-YAGI', 'Brest-Litovsk', 'Brest-Litovsk kərə yağı 82.5%', '400 g', 8.65],
  ['KERE-YAGI', 'Westgold', 'Westgold kərə yağı', '1 kg', 21.95, 25.9],
  ['KERE-YAGI', 'Golden Crown', 'Golden Crown kərə yağı', '400 g', 11.0],
  ['KERE-YAGI', 'Naş Moloçnik', 'Naş Moloçnik kərə yağı', '200 g', 3.49, 5.25],
  // Sausage & deli
  ['KOLBASA', 'Kam', 'Kam kolbasa toyuq və hinduşka', '500 g', 6.99, 10.95],
  ['KOLBASA', 'Kam', 'Kam Salam hinduşka dilim', '200 g', 9.99, 12.5],
  ['KOLBASA', 'Ostankino', 'Ostankino servelat Karelskiy', '280 g', 6.95, undefined, 60],
  ['KOLBASA', 'Ostankino', 'Ostankino kolbasa Myasnaya', '400 g', 6.99],
  ['KOLBASA', 'Ostankino', 'Ostankino servelat Finskiy', '350 g', 5.99, 7.99, 60],
  ['KOLBASA', 'Sevimli Dad', 'Sevimli Dad Doktorskaya bişmiş kolbasa', '1 kg', 11.49, 15.79],
  ['KOLBASA', 'Sab', 'Sab Doktorskaya bişmiş kolbasa', '1 kg', 16.5],
  ['KOLBASA', 'Best Beef', 'Best Beef Premium Doktor kolbasa', '1 kg', 10.89, 15.25],
  ['KOLBASA', 'Çerkizovo', 'Çerkizovo servelat Klassik', '400 g', 9.99, 12.95, 60],
  ['KOLBASA', 'Milli', 'Milli Doktorskaya kolbasa', '430 g', 7.35],
  ['KOLBASA', 'Milli', 'Milli Ovçu kolbasa', '230 g', 5.89, undefined, 60],
  ['KOLBASA', 'Halal Nemət', 'Halal Nemət toyuq kolbasa', '1 kg', 13.55, 17.8],
  // Vegetables (price per kg)
  ['TEREVEZ', 'Yerli', 'Pomidor Muço', '1 kg', 3.69, 4.79, 8],
  ['TEREVEZ', 'Yerli', 'Pomidor çəhrayı', '1 kg', 3.65, 4.8, 8],
  ['TEREVEZ', 'Yerli', 'Xiyar Melit', '1 kg', 3.59, 4.4, 7],
  ['TEREVEZ', 'Yerli', 'Kartof Gədəbəy', '1 kg', 1.89, undefined, 45],
  ['TEREVEZ', 'Yerli', 'Kartof yerli', '1 kg', 1.35, 1.6, 45],
  ['TEREVEZ', 'Yerli', 'Kartof setka', '3 kg', 4.17, 5.25, 45],
  ['TEREVEZ', 'Yerli', 'Soğan ağ', '1 kg', 2.05, undefined, 45],
  ['TEREVEZ', 'Yerli', 'Soğan qırmızı', '1 kg', 1.85, undefined, 45],
  ['TEREVEZ', 'Yerli', 'Kök', '1 kg', 1.39, undefined, 30],
  ['TEREVEZ', 'Yerli', 'Kələm ağ', '1 kg', 0.65, 0.85, 30],
  ['TEREVEZ', 'Yerli', 'Badımcan', '1 kg', 1.79],
  ['TEREVEZ', 'Yerli', 'Bibər rəngli', '1 kg', 3.15],
  ['TEREVEZ', 'Yerli', 'Kabak', '1 kg', 4.49],
  ['TEREVEZ', 'İdxal', 'Brokoli', '1 kg', 5.99, undefined, 7],
  ['TEREVEZ', 'Yerli', 'Göbələk', '1 kg', 6.09, undefined, 6],
  ['TEREVEZ', 'Yerli', 'Pomidor çeri kokteyl', '300 g', 2.79],
  ['TEREVEZ', 'Yerli', 'Kahı', '1 pcs', 0.65, undefined, 5],
  ['TEREVEZ', 'İdxal', 'Zəncəfil', '1 kg', 8.19, undefined, 30],
  // Coffee
  ['QEHVE', 'Nescafe', 'Nescafe 3in1 Classic', '14.5 g', 0.25, 0.3],
  ['QEHVE', 'Nescafe', 'Nescafe Gold', '2 g', 0.4],
  ['QEHVE', 'Nescafe', 'Nescafe Cappuccino Klassik', '18 g', 0.49, 0.6],
  ['QEHVE', 'Jacobs', 'Jacobs Cappuccino 3in1', '13 g', 0.25, 0.35],
  ['QEHVE', 'Jacobs', 'Jacobs Monarch', '1.8 g', 0.39],
  ['QEHVE', 'MacCoffee', 'MacCoffee 3in1', '20 g', 0.3],
  ['QEHVE', 'MacCoffee', 'MacCoffee 3in1 8+2', '10 pcs', 2.49, 3.15],
  ['QEHVE', 'Carte Noire', 'Carte Noire arabika', '1.8 g', 0.55],
  // Canned food
  ['KONSERV', 'Masado', 'Masado yaşıl noxud şüşə', '430 ml', 1.99, 2.99],
  ['KONSERV', 'Bonduelle', 'Bonduelle qarğıdalı', '212 ml', 2.09, 2.69],
  ['KONSERV', 'Bonduelle', 'Bonduelle qırmızı lobya', '425 ml', 4.29],
  ['KONSERV', 'Bonduelle', 'Bonduelle yaşıl noxud', '425 ml', 4.29],
  ['KONSERV', 'Globus', 'Globus qarğıdalı dənələri', '425 ml', 2.39, 2.85],
  ['KONSERV', 'Frau Marta', 'Frau Marta ağ lobya', '310 g', 1.99, 2.55],
  ['KONSERV', 'Bizim Tarla', 'Bizim Tarla hazır noxud', '660 g', 4.45],
  ['KONSERV', 'Burcu', 'Burcu közlənmiş badımcan', '540 g', 3.85],
  ['KONSERV', 'Saville', 'Saville zeytun tumsuz', '350 g', 5.09],
  // Frozen vegetables & fruit
  ['DONDURULMUS', 'Poltino', 'Poltino kartof fri klassik', '750 g', 6.59, 8.6],
  ['DONDURULMUS', 'Baisad', 'Baisad kartof fri', '1 kg', 7.15],
  ['DONDURULMUS', 'Bonduelle', 'Bonduelle Royal Mix tərəvəz', '400 g', 4.39],
  ['DONDURULMUS', 'Bonduelle', 'Bonduelle ispanaq', '400 g', 5.2],
  ['DONDURULMUS', 'Poltino', 'Poltino çiyələk', '400 g', 7.35],
  ['DONDURULMUS', 'Poltino', 'Poltino albalı çəyirdəksiz', '400 g', 10.49],
  ['DONDURULMUS', 'Super Sun', 'Super Sun şabalıd', '250 g', 4.29, 5.35],
  // Ready-to-cook
  ['YARIMFABRIKAT', 'Soçnie', 'Pelmeni südlü qiymə ilə', '430 g', 4.89],
  ['YARIMFABRIKAT', 'Superfresh', 'Superfresh Kayseri mantı', '400 g', 5.55],
  ['YARIMFABRIKAT', 'Banvit', 'Banvit toyuq nugets', '1 kg', 17.45],
  ['YARIMFABRIKAT', 'Gurmama', 'Gurmama toyuq çubuqları', '300 g', 4.85],
  ['YARIMFABRIKAT', 'Miratorq', 'Miratorq toyuq strips rozmarin', '340 g', 7.89],
  ['YARIMFABRIKAT', 'Blinçiki', 'Blinçiki ət ilə', '400 g', 11.75],
];

/** '0.5 l' → [0.5, 'l']; '10 pcs' → [10, 'pcs'] */
export function parseSize(s: string): [number, 'ml' | 'l' | 'g' | 'kg' | 'pcs'] {
  const [n, u] = s.split(' ');
  return [Number(n), u as any];
}

export function sizeLabel(s: string): string {
  const [n, u] = parseSize(s);
  if (u === 'pcs') return n === 1 ? '' : `${n} əd.`;
  const unit = { ml: 'ml', l: 'L', g: 'q', kg: 'kq' }[u];
  return `${n} ${unit}`;
}
