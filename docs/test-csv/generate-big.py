#!/usr/bin/env python3
"""Generates a large test data set for the import page (400 products, ~700 batches, 90 days of sales in 6 files).
   python3 generate-big.py [YYYY-MM-DD]   (the date = "today", default: today's date)
Upload order on the Import page: 1 products, 2 batches, 3a-3f sales. For batches and sales pick the branch in the
"Filial" selector (the files have no branch_code). Re-running with the same date gives the same files."""
import csv, random, sys, datetime as dt, os

today = dt.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else dt.date.today()
rnd = random.Random(2026)
out = os.path.dirname(os.path.abspath(__file__))

# group code, group name, category, shelf days, daily demand, margin, items: (name, size_value, size_unit, base price AZN)
G = [
 ("SUD","Süd məhsulları","Süd məhsulları",10,9,.28,[("Süd 3.2%",1,"l",2.2),("Süd 1.5%",1,"l",2.0),("Süd 2.5%",500,"ml",1.3),("Qatıq",500,"g",1.6),("Kefir",1,"l",2.3),("Ayran",500,"ml",1.4),("Xama 20%",400,"g",2.9),("Süzmə",350,"g",3.1),("Kərə yağı",200,"g",4.6),("Qaymaq",200,"ml",2.7)]),
 ("PENDIR","Pendir","Süd məhsulları",45,4,.30,[("Ağ pendir",300,"g",5.4),("Kaşar pendiri",250,"g",6.2),("Motal pendiri",400,"g",8.9),("Mozzarella",200,"g",5.1),("Ərinmiş pendir",140,"g",2.8),("Çeçil pendiri",300,"g",6.8),("Suluqun",300,"g",6.0),("Brinza",300,"g",5.9)]),
 ("YUMURTA","Yumurta","Süd məhsulları",25,10,.18,[("Yumurta 10 ədəd",10,"pcs",3.4),("Yumurta 20 ədəd",20,"pcs",6.5),("Bildirçin yumurtası",20,"pcs",3.9)]),
 ("CORAK","Çörək və unlu məmulatlar","Çörək",3,18,.35,[("Tikə çörək",450,"g",0.8),("Baton",400,"g",0.9),("Lavaş",300,"g",0.7),("Tandır çörəyi",500,"g",1.0),("Tost çörəyi",500,"g",1.9),("Kruasan",80,"g",1.2),("Bulka",100,"g",0.6),("Şəkərbura",100,"g",0.9),("Pakhlava",300,"g",6.5),("Qoğal",250,"g",3.2)]),
 ("ET","Ət məhsulları","Ət, toyuq və kolbasa",5,6,.22,[("Mal əti qiyməsi",500,"g",7.9),("Quzu əti",1,"kg",14.5),("Mal əti bud",1,"kg",13.9),("Toyuq budu",1,"kg",6.2),("Toyuq filesi",1,"kg",8.9),("Bütöv toyuq",1,"kg",5.9),("Toyuq qanadı",1,"kg",5.4),("Hinduşka filesi",1,"kg",12.5),("Dana əti",1,"kg",15.9)]),
 ("KOLBASA","Kolbasa məhsulları","Ət, toyuq və kolbasa",30,5,.30,[("Doktor kolbasası",400,"g",5.8),("Sosis",400,"g",4.9),("Sucuq",300,"g",7.9),("Vetçina",300,"g",6.4),("Salami",150,"g",4.6),("Hot-dog sosiski",500,"g",5.2),("Kabab kolbasası",350,"g",5.5),("Pastırma",200,"g",9.9)]),
 ("BALIQ","Balıq və dəniz məhsulları","Balıq",4,3,.25,[("Qızılbalıq filesi",500,"g",19.9),("Çipura",1,"kg",12.9),("Sazan",1,"kg",7.5),("Krevet",500,"g",14.5),("Siyənək duzlu",400,"g",4.2),("Tunes konservi",185,"g",3.6),("Kürü qırmızı",100,"g",16.5)]),
 ("MEYVE","Meyvə","Meyvə-tərəvəz",6,12,.30,[("Alma qırmızı",1,"kg",2.2),("Alma yaşıl",1,"kg",2.4),("Banan",1,"kg",2.6),("Portağal",1,"kg",2.9),("Mandarin",1,"kg",2.7),("Limon",1,"kg",4.5),("Üzüm",1,"kg",4.8),("Armud",1,"kg",3.4),("Nar",1,"kg",4.2),("Qarpız",1,"kg",1.2),("Çiyələk",500,"g",5.9),("Ananas",1,"pcs",6.5),("Avokado",1,"pcs",3.2),("Kivi",1,"kg",4.9)]),
 ("TEREVEZ","Tərəvəz","Meyvə-tərəvəz",7,14,.30,[("Pomidor",1,"kg",2.9),("Xiyar",1,"kg",1.9),("Kartof",1,"kg",1.1),("Soğan",1,"kg",0.9),("Sarımsaq",100,"g",1.2),("Yerkökü",1,"kg",1.2),("Bibər dolma",1,"kg",3.6),("Badımcan",1,"kg",2.4),("Kələm",1,"kg",0.9),("Kök",1,"kg",1.0),("Göyərti dəstə",1,"pcs",0.6),("Ispanaq",200,"g",1.4),("Brokoli",500,"g",3.2),("Gül kələm",1,"kg",3.9),("Qarğıdalı",1,"pcs",1.0)]),
 ("ICKI","Su və sərinləşdirici içkilər","İçkilər",180,16,.25,[("Su qazsız",1.5,"l",0.7),("Su qazlı",1.5,"l",0.8),("Limonad",1,"l",1.6),("Kola",1,"l",1.9),("Kola banka",330,"ml",1.2),("Fanta",1,"l",1.9),("Sprite",1,"l",1.9),("Şirə alma",1,"l",2.8),("Şirə portağal",1,"l",3.1),("Şirə şaftalı",1,"l",2.9),("Enerji içkisi",250,"ml",2.1),("Buzlu çay",500,"ml",1.5),("Mineral su",500,"ml",0.9),("Kvas",1.5,"l",1.8)]),
 ("CAY","Çay və qəhvə","İçkilər",365,5,.28,[("Qara çay",100,"g",3.2),("Qara çay paketli",25,"pcs",2.9),("Yaşıl çay",100,"g",3.6),("Meyvə çayı",20,"pcs",3.4),("Nescafe 3in1",20,"pcs",4.9),("Təbii qəhvə",250,"g",9.9),("Kakao",200,"g",4.4),("Əriyən qəhvə",100,"g",8.5)]),
 ("BAKALEYA","Bakaleya","Quru ərzaq",270,8,.22,[("Düyü",1,"kg",2.8),("Qarabaşaq",800,"g",3.1),("Makaron",500,"g",1.4),("Spagetti",500,"g",1.5),("Un",2,"kg",2.7),("Şəkər",1,"kg",1.7),("Duz",1,"kg",0.5),("Noxud",800,"g",2.4),("Lobya",800,"g",2.9),("Mərci",800,"g",2.6),("Bulqur",800,"g",2.3),("Manka",700,"g",1.6),("Yulaf",500,"g",2.0),("Pambıq yağı",1,"l",3.3),("Günəbaxan yağı",1,"l",3.6),("Zeytun yağı",500,"ml",9.9),("Sirkə",500,"ml",0.9),("Pomidor pastası",380,"g",1.9)]),
 ("KONSERV","Konservlər","Quru ərzaq",540,4,.27,[("Yaşıl noxud konserv",400,"g",1.9),("Qarğıdalı konserv",340,"g",2.2),("Turşu xiyar",720,"ml",3.1),("Zeytun",300,"g",3.9),("Ət konservi",338,"g",4.1),("Lobya konservi",400,"g",2.0),("Mürəbbə gilas",400,"g",3.5),("Bal",500,"g",9.5),("Fındıq pastası",350,"g",6.9),("Tomat sousu",500,"g",2.6)]),
 ("QURU","Quru meyvə və qoz-fındıq","Quru ərzaq",300,3,.30,[("Qoz",200,"g",4.9),("Fındıq",200,"g",5.4),("Badam",200,"g",6.2),("Fıstıq",250,"g",3.8),("Kişmiş",200,"g",2.9),("Quru ərik",200,"g",3.4),("Qaysı qurusu",200,"g",3.3),("Xurma",400,"g",4.6),("Çiyid",250,"g",1.8)]),
 ("SIRNIYYAT","Şirniyyat","Şirniyyat",200,9,.32,[("Şokolad südlü",90,"g",2.4),("Şokolad tünd",90,"g",2.7),("Konfet qarışıq",500,"g",6.9),("Peçenye",300,"g",2.1),("Vafli",200,"g",1.9),("Biskvit",350,"g",3.2),("Tort hazır",600,"g",9.9),("Jele",200,"g",1.6),("Dondurma",400,"ml",3.4),("Sakız",1,"pcs",0.7),("Marmelad",300,"g",2.8),("Halva",350,"g",3.6)]),
 ("CIPS","Ərzaq qəlyanaltıları","Qəlyanaltı",120,11,.30,[("Çips kartof",150,"g",2.9),("Çips paprika",150,"g",2.9),("Krekər",100,"g",1.2),("Popkorn",100,"g",1.5),("Qurudulmuş çubuq",80,"g",1.3),("Fıstıq duzlu",150,"g",2.2)]),
 ("DONDURULMUS","Dondurulmuş məhsullar","Dondurulmuş",180,5,.25,[("Pelmen",800,"g",6.9),("Dondurulmuş tərəvəz",400,"g",3.4),("Kartof fri",750,"g",3.9),("Nugget",300,"g",5.6),("Pizza dondurulmuş",400,"g",5.9),("Manti",500,"g",5.2),("Dondurulmuş giləmeyvə",300,"g",5.5)]),
 ("EV","Ev təsərrüfatı","Məişət",900,4,.30,[("Yuyucu toz",3,"kg",11.9),("Qabyuyan maye",500,"ml",3.4),("Sabun",100,"g",0.9),("Şampun",400,"ml",5.5),("Diş pastası",100,"ml",3.2),("Tualet kağızı",8,"pcs",4.9),("Salfet",100,"pcs",1.2),("Zibil torbası",30,"pcs",1.8),("Təmizləyici gel",750,"ml",3.9),("Kağız dəsmal",2,"pcs",2.4)]),
]
BRANDS = {"SUD":["Dairy Plus","Sütçü","Ana Süd"],"PENDIR":["Peyniroğlu","Dağ"],"CORAK":["Təndir","Bakı Çörəyi"],"ICKI":["Aqua","Fresh","Sərin"],"CAY":["Azər Çay","Lipton Style"]}
def brand(code, i): return rnd.choice(BRANDS.get(code, ["Market AI","Bakı","Seçim","Premium","Ənənə"]))

products, rows_p = [], []
sku_n = 0
target = 400
# repeat the item lists with different brands/sizes until 400 products exist
rounds = 0
while len(products) < target and rounds < 6:
    for code, gname, cat, shelf, demand, margin, items in G:
        for it in items:
            if len(products) >= target: break
            name, sv, su, price = it
            br = brand(code, rounds)
            sk = f"BIG-{code}-{len(products)+1:03d}"
            if rounds: price = round(price * rnd.uniform(.9, 1.25), 2)
            cost = round(price * (1 - margin) * rnd.uniform(.97, 1.03), 2)
            purchase = round(cost * .97, 2)
            full = f"{br} {name} {sv:g} {su}" if su != "pcs" else f"{br} {name}"
            products.append(dict(code=code, gname=gname, cat=cat, shelf=shelf, demand=demand, price=price, cost=cost, purchase=purchase, sku=sk, full=full))
            rows_p.append([code, gname, br, cat, name, full, br, sk, "", f"{sv:g}", su, f"{purchase:.2f}", f"{cost:.2f}", f"{price:.2f}", shelf, ""])
    rounds += 1

def write(fn, header, rows):
    with open(os.path.join(out, fn), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f); w.writerow(header); w.writerows(rows)

write("big1-mehsullar.csv", "group_code,group_name,brand,category,product_name,full_name,variant,sku,barcode,size_value,size_unit,purchase_price,cost_price,selling_price,shelf_life_days,image_url".split(","), rows_p)

# batches: every product gets 1-3 lots; days left are spread so all urgency columns are filled
bands = [(1, 2, .22), (3, 5, .20), (6, 10, .18), (11, 21, .15), (22, 60, .25)]
def days_for(shelf):
    r = rnd.random(); acc = 0
    for lo, hi, p in bands:
        acc += p
        if r <= acc: return rnd.randint(lo, min(hi, max(lo, shelf)) if shelf < hi else hi)
    return rnd.randint(22, 60)
rows_b = []
n = 0
for p in products:
    for k in range(rnd.choice([1, 1, 2, 2, 3])):
        n += 1
        dl = days_for(p["shelf"]) if k == 0 else rnd.randint(8, max(9, min(90, p["shelf"])))
        exp = today + dt.timedelta(days=dl)
        mfg = exp - dt.timedelta(days=p["shelf"])
        if mfg > today: mfg = today
        qty = max(6, int(p["demand"] * rnd.uniform(4, 14) * (3 if dl <= 5 else 1)))
        rows_b.append(["", p["sku"], "", f"BIG-{n:04d}", "", mfg.isoformat(), exp.isoformat(), qty, f"{p['purchase']:.2f}"])
write("big2-partiyalar.csv", "branch_code,sku,barcode,lot_number,serial_number,manufactured_on,expires_on,quantity,purchase_price".split(","), rows_b)

# sales: 90 days up to yesterday in six files of 15 days. Built to look like a real shop:
#  - weekly rhythm (Fri-Sun busy), pay-day bumps (1st-5th, 15th-20th), a slow upward trend,
#  - one shared "weather/traffic" factor per day (so the whole shop has good and bad days),
#  - products differ a lot (a few best-sellers, a long tail), some are seasonal (cold drinks fall, tea rises in winter),
#  - short promotions (a product sells more for a week at a lower price), rare sold-out days.
srnd = random.Random(777)
WEEK = [.86, .84, .9, .97, 1.15, 1.32, 1.12]
DAYS = 90
daily = {}
for d in range(DAYS, 0, -1):
    day = today - dt.timedelta(days=d)
    f = WEEK[day.weekday()] * (1 + (DAYS - d) * 0.0012)
    if day.day <= 5 or 15 <= day.day <= 20: f *= 1.10
    daily[day] = f * srnd.gauss(1, .07)
SEASON = {"ICKI": lambda t: 1.15 - .4 * t, "CAY": lambda t: .85 + .45 * t, "SIRNIYYAT": lambda t: .9 + .25 * t, "DONDURULMUS": lambda t: 1.1 - .3 * t, "MEYVE": lambda t: 1.1 - .2 * t}
chunks = [[] for _ in range(DAYS // 15)]
for p in products:
    base = max(.8, p["demand"] * srnd.lognormvariate(-.1, .55))
    drift = srnd.uniform(-.0015, .004)
    promo_start = srnd.randint(1, DAYS - 8) if srnd.random() < .35 else None
    for d in range(DAYS, 0, -1):
        day = today - dt.timedelta(days=d)
        t = (DAYS - d) / DAYS
        mean = base * daily[day] * (1 + drift * (DAYS - d)) * SEASON.get(p["code"], lambda t: 1)(t)
        price = p["price"]
        if promo_start and promo_start <= DAYS - d < promo_start + 7:
            mean *= 1.55
            price = round(price * .85, 2)
        q = int(round(max(0, srnd.gauss(mean, mean ** .5 * .9))))
        if srnd.random() < .015: q = 0
        if q > 0: chunks[(DAYS - d) // 15].append(["", p["sku"], "", day.isoformat(), q, f"{price:.2f}", 0, f"{p['cost']:.2f}"])
for i, ch in enumerate(chunks):
    write(f"big3{'abcdef'[i]}-satislar.csv", "branch_code,sku,barcode,sold_on,quantity,unit_price,discount,unit_cost".split(","), ch)
rows_s = [r for ch in chunks for r in ch]
print(len(products), "products,", len(rows_b), "batches,", len(rows_s), "sales rows")
