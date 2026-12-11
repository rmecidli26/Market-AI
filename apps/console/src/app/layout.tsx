import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { OfflineDemoBadge } from '@/components/offline-demo';

export const metadata: Metadata = {
  title: 'Market AI',
  description: 'Market AI: smart supermarket management',
};

// Applies the saved theme before first paint, so the page never flashes another color.
const themeBoot = `try{var r=document.documentElement,t=localStorage.getItem('ma-theme'),v=JSON.parse(localStorage.getItem('ma-theme-vars')||'null');if(t)r.dataset.theme=t;if(v){r.dataset.mode=v.mode;r.style.colorScheme=v.mode;for(var k in v.vars)r.style.setProperty(k,v.vars[k]);}}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="az" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        {children}
        <OfflineDemoBadge />
      </body>
    </html>
  );
}
