/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        navy: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map(k => [k, `rgb(var(--brand-${k}) / <alpha-value>)`])),
        paper: 'rgb(var(--paper) / <alpha-value>)',
        // Market AI brand palette (fixed values, used by the design system)
        cream: '#F4F1EA',
        sand: '#DAD7CD',
        matcha: '#A3B18A',
        leaf: '#588157',
        forest: { DEFAULT: '#344E41', 600: '#3A5A40', 700: '#2D4438', 800: '#263A30', 900: '#1D2B23' },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(52,78,65,.05), 0 8px 24px -12px rgba(52,78,65,.18)',
        lift: '0 2px 4px rgba(52,78,65,.06), 0 18px 40px -18px rgba(52,78,65,.35)',
      },
      borderRadius: { xl2: '1.125rem' },
      keyframes: { fadeUp: { '0%': { opacity: '0', transform: 'translateY(6px)' }, '100%': { opacity: '1', transform: 'none' } } },
      animation: { 'fade-up': 'fadeUp .35s ease-out both' },
    },
  },
  plugins: [],
};
