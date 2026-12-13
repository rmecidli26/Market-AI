/**
 * Makes a PDF file in the browser, without a library: every page element is drawn to a picture (SVG
 * foreignObject, then canvas) and the JPEGs are written into a small PDF by hand. Used for the discount journal.
 */

const PDF_W = 595.28; // A4 in points
const PDF_H = 841.89;

/** Copies the computed style of every element, so the picture looks like the page (theme colors, cqw sizes). */
function inlineStyles(src: Element, dst: Element) {
  const cs = getComputedStyle(src);
  let css = '';
  for (let i = 0; i < cs.length; i++) {
    const p = cs[i]!;
    css += `${p}:${cs.getPropertyValue(p)};`;
  }
  dst.setAttribute('style', css);
  // ::before / ::after are not part of the element's own style: add them as real elements.
  for (const pseudo of ['::before', '::after'] as const) {
    const ps = getComputedStyle(src, pseudo);
    if (!ps.content || ps.content === 'none' || ps.content === 'normal') continue;
    const span = document.createElement('span');
    span.setAttribute('data-pseudo', '1');
    let pcss = '';
    for (let i = 0; i < ps.length; i++) pcss += `${ps[i]}:${ps.getPropertyValue(ps[i]!)};`;
    span.setAttribute('style', pcss);
    const text = ps.content.replace(/^["']|["']$/g, '');
    if (text) span.textContent = text;
    if (pseudo === '::before') dst.insertBefore(span, dst.firstChild);
    else dst.appendChild(span);
  }
  // Pair the original's children with the clone's own children (the pseudo spans added above are skipped).
  const sKids = Array.from(src.children);
  const dKids = Array.from(dst.children).filter((k) => !k.hasAttribute('data-pseudo'));
  for (let i = 0; i < sKids.length; i++) if (dKids[i]) inlineStyles(sKids[i]!, dKids[i]!);
}

/** Remote pictures cannot load inside an SVG picture: turn them into data URLs (if the server allows it). */
async function embedImages(root: HTMLElement) {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src || src.startsWith('data:')) return;
      try {
        const res = await fetch(src, { mode: 'cors' });
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const url = await new Promise<string>((ok, bad) => {
          const fr = new FileReader();
          fr.onload = () => ok(String(fr.result));
          fr.onerror = () => bad(fr.error);
          fr.readAsDataURL(blob);
        });
        img.setAttribute('src', url);
      } catch {
        img.remove(); // this picture's server does not allow it; the page shows no photo for the product
      }
    }),
  );
}

async function pageToJpeg(el: HTMLElement, w: number, h: number, scale: number): Promise<Uint8Array> {
  const clone = el.cloneNode(true) as HTMLElement;
  inlineStyles(el, clone);
  await embedImages(clone);
  const xml = new XMLSerializer().serializeToString(clone);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${xml}</foreignObject></svg>`;
  const img = new Image();
  await new Promise<void>((ok, bad) => {
    img.onload = () => ok();
    img.onerror = () => bad(new Error('Page picture could not be made'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Page picture could not be saved');
  return new Uint8Array(await blob.arrayBuffer());
}

export interface PdfPage {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

/** One A4 page per JPEG, picture stretched over the whole page. */
export function jpegsToPdf(pages: PdfPage[]): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let off = 0;
  const push = (u: Uint8Array) => {
    chunks.push(u);
    off += u.length;
  };
  const str = (s: string) => push(enc.encode(s));
  const obj = (n: number, body: () => void) => {
    offsets[n] = off;
    str(`${n} 0 obj\n`);
    body();
    str('endobj\n');
  };
  const n = pages.length;
  str('%PDF-1.4\n');
  obj(1, () => str('<< /Type /Catalog /Pages 2 0 R >>\n'));
  obj(2, () => str(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>\n`));
  pages.forEach((p, i) => {
    const page = 3 + i * 3;
    const content = page + 1;
    const image = page + 2;
    obj(page, () =>
      str(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_W} ${PDF_H}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>\n`),
    );
    const draw = `q ${PDF_W} 0 0 ${PDF_H} 0 0 cm /Im0 Do Q`;
    obj(content, () => str(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\n`));
    obj(image, () => {
      str(
        `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      );
      push(p.jpeg);
      str('\nendstream\n');
    });
  });
  const count = 3 + n * 3;
  const xref = off;
  str(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) str(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  str(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

/** Draws each element (an A4 sheet of `width` × `height` CSS pixels) and downloads them as one PDF file. */
export async function downloadElementsAsPdf(els: HTMLElement[], filename: string, width = 794, height = 1123, scale = 2) {
  if (els.length === 0) throw new Error('No pages');
  const pages: PdfPage[] = [];
  for (const el of els) {
    const jpeg = await pageToJpeg(el, width, height, scale);
    pages.push({ jpeg, width: Math.round(width * scale), height: Math.round(height * scale) });
  }
  const blob = jpegsToPdf(pages);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
