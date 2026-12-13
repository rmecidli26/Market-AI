'use client';
/**
 * Real photos for products that have no photo of their own: the kind of product (milk, eggs, bread...) is read
 * from the name and mapped to a Wikipedia article whose lead picture is a real photo. Only web links are used
 * (resolved by the API once and cached), so nothing is stored. A product's own photo (image_url) always wins.
 * `null` in a rule means "no photo for this": the drawn icon stays (drinks with brand packs, ready meals...).
 */
import { useEffect, useState } from 'react';
import { api } from './api';

const RULES: [RegExp, string | null][] = [
  [/kokteyl|limonad|tonik|pivə|pelmeni|nuget|dondurulmuş|konserv/i, null],
  [/şirə|sire\b|nektar|juice/i, 'Juice'],
  [/yumurta/i, 'Egg_as_food'],
  [/çips|cips|chips|pringles/i, 'Potato_chip'],
  [/şokolad|sokolad|chocolate/i, 'Chocolate'],
  [/qəhvə|kofe|coffee|nescafe|jacobs/i, 'Coffee'],
  [/(^|\s)çay(\s|$)|(^|\s)cay(\s|$)|\btea\b/i, 'Tea'],
  [/şəkər|qənd/i, 'Sugar'],
  [/makaron|pasta|spagetti|fusilli|penne/i, 'Pasta'],
  [/düyü/i, 'Rice'],
  [/qarabaşaq/i, 'Buckwheat'],
  [/(^|\s)un(\s|$)/i, 'Flour'],
  [/mərcimək/i, 'Lentil'],
  [/pomidor/i, 'Tomato'],
  [/(^|\s)alma(\s|$)/i, 'Apple'],
  [/banan/i, 'Banana'],
  [/portağal/i, 'Orange_(fruit)'],
  [/kartof/i, 'Potato'],
  [/xiyar/i, 'Cucumber'],
  [/soğan/i, 'Onion'],
  [/(^|\s)limon(\s|$)/i, 'Lemon'],
  [/üzüm/i, 'Grape'],
  [/kələm/i, 'Cabbage'],
  [/(^|\s)kök(\s|$)/i, 'Carrot'],
  [/badamlı|sirab|borjomi|bonaqua|mineral|(^|\s)su(\s|$)/i, 'Bottled_water'],
  [/ayran/i, 'Ayran'],
  [/kefir/i, 'Kefir'],
  [/qatıq/i, 'Yogurt'],
  [/xama|smetana/i, 'Sour_cream'],
  [/kəsmik/i, 'Quark_(dairy_product)'],
  [/qaymaq/i, 'Cream'],
  [/kərə yağı|kere yagi|butter/i, 'Butter'],
  [/pendir|mozzarella|cheese/i, 'Cheese'],
  [/(^|\s)süd(\s|$)/i, 'Milk'],
  [/lavaş/i, 'Lavash'],
  [/çörə|corek|yuxa|bulka|baton|tost|sendviç/i, 'Bread'],
  [/toyuq|chicken/i, 'Chicken_as_food'],
  [/kolbasa|sosis|servelat/i, 'Sausage'],
  [/quzu/i, 'Lamb_and_mutton'],
  [/dana|mal əti|qiymə|(^|\s)ət(\s|$)/i, 'Beef'],
  [/günəbaxan/i, 'Sunflower_oil'],
  [/zeytun/i, 'Olive_oil'],
  [/(^|\s)yağ(ı)?(\s|$)/i, 'Vegetable_oil'],
];

export function photoTitle(name: string): string | null {
  for (const [re, title] of RULES) if (re.test(name)) return title;
  return null;
}

const ALL_TITLES = [...new Set(RULES.map((r) => r[1]).filter((t): t is string => !!t))];
let links: Record<string, string | null> = {};
let pending: Promise<void> | null = null;

function loadLinks(): Promise<void> {
  if (!pending) {
    pending = api<Record<string, string | null>>(`/catalog/photo-links?titles=${encodeURIComponent(ALL_TITLES.join(','))}`)
      .then((r) => {
        links = r ?? {};
      })
      .catch(() => {
        pending = null; // retry the next time a product picture is shown
      });
  }
  return pending;
}

/** The photo to show: the product's own, otherwise a real photo of its kind, otherwise null (drawn icon). */
export function useProductPhoto(name: string, own?: string | null): string | null {
  const [, bump] = useState(0);
  useEffect(() => {
    if (own) return;
    let on = true;
    void loadLinks().then(() => on && bump((n) => n + 1));
    return () => {
      on = false;
    };
  }, [own]);
  if (own) return own;
  const t = photoTitle(name);
  return t ? (links[t] ?? null) : null;
}
