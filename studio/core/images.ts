import type { ImageAsset, Project } from './types';

/** Image storage helpers. Images are raw RGBA so the renderer can work synchronously. */

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

function toB64(bytes: Uint8ClampedArray): string {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(s);
}

function fromB64(b64: string): Uint8ClampedArray {
  const s = atob(b64);
  const out = new Uint8ClampedArray(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const decoded = new Map<string, ImageData>();

/** Decoded pixels for an image id (cached; images never change once stored). */
export function pixels(p: Project, id: string | undefined | null): ImageData | null {
  if (!id) return null;
  const hit = decoded.get(id);
  if (hit) return hit;
  const a = p.images[id];
  if (!a) return null;
  const data = new ImageData(fromB64(a.rgba) as Uint8ClampedArray<ArrayBuffer>, a.w, a.h);
  decoded.set(id, data);
  return data;
}

export function encode(img: ImageData): ImageAsset {
  return { w: img.width, h: img.height, rgba: toB64(img.data) };
}

/** Stores pixels as a new image in the project (mutates the draft) and returns its id. */
export function addImage(p: Project, img: ImageData): string {
  const id = uid('img_');
  p.images[id] = encode(img);
  decoded.set(id, img);
  return id;
}

export function blank(w: number, h: number): ImageData {
  return new ImageData(w, h);
}

export function cloneImage(img: ImageData): ImageData {
  return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
}

export function isEmpty(img: ImageData | null): boolean {
  if (!img) return true;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== 0) return false;
  return true;
}

export function canvasOf(img: ImageData): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

export function drawToImage(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): ImageData {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  draw(ctx);
  return ctx.getImageData(0, 0, w, h);
}

/** Loads a PNG file as pixels (alpha kept, no smoothing). */
export function readPng(file: File): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(drawToImage(img.naturalWidth, img.naturalHeight, (ctx) => ctx.drawImage(img, 0, 0)));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`${file.name} is not a readable PNG`));
    };
    img.src = url;
  });
}

/** Cuts a horizontal sprite strip into frames. */
export function sliceStrip(strip: ImageData, frameW: number, frameH: number): ImageData[] {
  const n = Math.max(1, Math.floor(strip.width / frameW));
  const c = canvasOf(strip);
  return Array.from({ length: n }, (_, i) =>
    drawToImage(frameW, frameH, (ctx) => ctx.drawImage(c, i * frameW, 0, frameW, frameH, 0, 0, frameW, frameH)),
  );
}

export function joinStrip(frames: ImageData[], frameW: number, frameH: number): ImageData {
  return drawToImage(frameW * Math.max(1, frames.length), frameH, (ctx) =>
    frames.forEach((f, i) => ctx.drawImage(canvasOf(f), i * frameW, 0)),
  );
}

export function pngBase64(img: ImageData): string {
  return canvasOf(img).toDataURL('image/png').split(',')[1];
}

export function pngUrl(img: ImageData): string {
  return canvasOf(img).toDataURL('image/png');
}

export function download(name: string, data: string | Blob, type = 'application/octet-stream'): void {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function downloadPng(name: string, img: ImageData): void {
  canvasOf(img).toBlob((b) => b && download(name, b));
}

/* ---------- colour helpers ---------- */

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

export function darken(hex: string, f = 0.75): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * f, g * f, b * f);
}

export function isHex(s: string): boolean {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s);
}

/** Removes images no longer referenced anywhere in the project. */
export function pruneImages(p: Project): number {
  const used = new Set<string>();
  const json = JSON.stringify({ ...p, images: {} });
  for (const m of json.matchAll(/"(img_[a-z0-9]+)"/g)) used.add(m[1]);
  let n = 0;
  for (const id of Object.keys(p.images)) if (!used.has(id)) {
    delete p.images[id];
    n++;
  }
  return n;
}
