'use client';
import { useEffect } from 'react';

/**
 * Page motion for every screen, without touching the pages themselves:
 *
 * 1. Entrance: cards, KPI tiles and banners fade and rise in, one after another, when they first scroll
 *    into view (also when they are added later, for example after data loads).
 * 2. Tilt: on a mouse, a card leans under the pointer. The half where the pointer is moves (it is pressed
 *    back slightly) while the opposite edge acts as a hinge and stays in place; on leaving, it settles back.
 *    Tiles and banners also get a soft light that follows the pointer.
 *
 * Turned off completely for "reduce motion" (operating system setting), on touch screens (no hover), and
 * for elements marked data-notilt. Cards holding tables or form fields do not tilt (that would get in the
 * way of reading and typing); data-tilt forces it on.
 */
const ENTER = '.card, .ktile, .hero, .theme-tile, .auth-panel .card, .auth-hero .feature';
const TILT = '.ktile, .hero, .card, .theme-tile';
const BUSY = 'table, input, select, textarea, form, .table-wrap';

export function Motion() {
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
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
          el.style.setProperty('--m-delay', `${Math.min(order++, 10) * 55}ms`);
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
    // The animation must not keep its transform afterwards, or it would block the tilt.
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

    // ---------- tilt ----------
    let active: HTMLElement | null = null;
    let raf = 0;
    const eligible = (el: HTMLElement) =>
      !el.closest('[data-notilt]') &&
      (el.hasAttribute('data-tilt') || (!el.querySelector(BUSY) && el.offsetWidth <= 760));
    const settle = (el: HTMLElement) => {
      el.classList.remove('m-tilt');
      el.classList.add('m-settle');
      for (const v of ['--m-rx', '--m-ry', '--m-gx', '--m-gy']) el.style.removeProperty(v);
      window.setTimeout(() => el.classList.remove('m-settle'), 450);
    };
    const onMove = (e: PointerEvent) => {
      if (reduce.matches || !finePointer.matches || e.pointerType !== 'mouse') return;
      const hit = (e.target as Element | null)?.closest?.(TILT) as HTMLElement | null;
      const target = hit && !hit.classList.contains('m-wait') && eligible(hit) ? hit : null;
      if (active && active !== target) settle(active);
      active = target;
      if (!target) return;
      const { clientX, clientY } = e;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = target.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const dx = (clientX - r.left) / r.width - 0.5; // -0.5 (left edge) … 0.5 (right edge)
        const dy = (clientY - r.top) / r.height - 0.5;
        // Smaller cards may lean more; wide ones only a little, so their far edge does not swing.
        const maxY = Math.max(1.5, Math.min(7, 1500 / r.width));
        const maxX = Math.max(1, Math.min(5, 900 / r.height));
        // The hinge is the edge opposite the pointer: pointer on the right → left edge stays put.
        target.style.setProperty('--m-ox', dx >= 0 ? '0%' : '100%');
        target.style.setProperty('--m-oy', dy >= 0 ? '0%' : '100%');
        target.style.setProperty('--m-ry', `${(dx * 2 * maxY).toFixed(2)}deg`);
        target.style.setProperty('--m-rx', `${(-dy * 2 * maxX).toFixed(2)}deg`);
        target.style.setProperty('--m-gx', `${((dx + 0.5) * 100).toFixed(1)}%`);
        target.style.setProperty('--m-gy', `${((dy + 0.5) * 100).toFixed(1)}%`);
        target.classList.remove('m-settle');
        target.classList.add('m-tilt');
      });
    };
    const onLeave = () => {
      cancelAnimationFrame(raf);
      if (active) settle(active);
      active = null;
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);

    return () => {
      io.disconnect();
      mo.disconnect();
      cancelAnimationFrame(raf);
      document.removeEventListener('animationend', done);
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      root.classList.remove('motion-ready');
    };
  }, []);
  return null;
}
