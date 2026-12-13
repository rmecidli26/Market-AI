'use client';
import { useLayoutEffect } from 'react';

/**
 * Entrance motion for every screen, without touching the pages themselves: cards, KPI tiles, banners and
 * other rectangles fade, rise and settle in one after another when they first scroll into view, and
 * also when they are added later (for example after data loads or when you move to another page).
 * Nothing reacts to the mouse. Turned off for "reduce motion" (operating system setting).
 */
const ENTER = '.card, .ktile, .hero, .theme-tile, .auth-panel .card, .auth-hero .feature, .promo, .airec';

export function Motion() {
  // Before the first paint, so rectangles never flash visible and then vanish to animate.
  useLayoutEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const root = document.documentElement;
    root.classList.add('motion-ready');

    // ---------- entrance ----------
    let order = 0;
    let orderReset = 0;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          io.unobserve(el);
          el.style.setProperty('--m-delay', `${Math.min(order++, 12) * 70}ms`);
          el.classList.add('m-in');
          window.clearTimeout(orderReset);
          orderReset = window.setTimeout(() => (order = 0), 150);
        }
      },
      { threshold: 0.06 },
    );
    const seen = new WeakSet<Element>();
    const consider = (el: Element) => {
      if (seen.has(el)) return;
      seen.add(el);
      if (reduce.matches) return;
      el.classList.add('m-wait');
      io.observe(el);
    };
    const scan = (node: Element | Document) => {
      if (node instanceof Element && node.matches(ENTER)) consider(node);
      node.querySelectorAll(ENTER).forEach(consider);
    };
    // When the entrance has finished the element goes back to its normal styles.
    const done = (e: AnimationEvent) => {
      if (e.animationName !== 'm-rise') return;
      (e.target as HTMLElement).classList.remove('m-wait', 'm-in');
    };
    scan(document);
    const mo = new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach((n) => n instanceof Element && scan(n));
    });
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('animationend', done);

    return () => {
      io.disconnect();
      mo.disconnect();
      document.removeEventListener('animationend', done);
      root.classList.remove('motion-ready');
    };
  }, []);
  return null;
}
