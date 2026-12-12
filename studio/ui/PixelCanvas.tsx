import { useEffect, useMemo, useRef, useState } from 'react';
import { canvasOf, cloneImage, hexToRgb, rgbToHex } from '../core/images';
import { pointColor } from '../core/points';
import type { Backdrop, Tool } from '../core/store';
import type { Pt, Rect } from '../core/types';

export interface EditTarget {
  /** Pixels being edited (one layer of one frame). */
  layer: ImageData;
  /** Builds the full display image from a working copy of the layer. */
  compose: (layer: ImageData) => ImageData;
  tool: Tool;
  color: string;
  onCommit: (layer: ImageData) => void;
  onPick: (hex: string) => void;
}

export interface Overlays {
  points?: Record<string, Pt>;
  box?: Rect | null;
  selectedPoint?: string;
  flags?: { left: Pt; right: Pt; img: ImageData } | null;
}

interface Props {
  image: ImageData | null;
  w: number;
  h: number;
  zoom: number;
  grid?: boolean;
  backdrop?: Backdrop;
  teamColor?: string;
  onion?: ImageData | null;
  overlays?: Overlays;
  edit?: EditTarget | null;
  /** Hitbox editing: 'point' places/drags the selected point, 'box' draws the collision box. */
  pointMode?: 'point' | 'box' | null;
  onPointChange?: (key: string, pt: Pt) => void;
  onBoxChange?: (r: Rect) => void;
  onSelectPoint?: (key: string) => void;
  label?: string;
}

function drawBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number, z: number, b: Backdrop, team?: string) {
  if (b === 'checker') {
    const s = Math.max(4, z);
    for (let y = 0; y < H; y += s)
      for (let x = 0; x < W; x += s) {
        ctx.fillStyle = (Math.floor(x / s) + Math.floor(y / s)) % 2 ? '#2a313d' : '#323a48';
        ctx.fillRect(x, y, s, s);
      }
    return;
  }
  if (b === 'turf') {
    const band = 8 * z;
    for (let y = 0; y < H; y += band) {
      ctx.fillStyle = Math.floor(y / band) % 2 ? '#3d8c38' : '#43963d';
      ctx.fillRect(0, y, W, band);
    }
    return;
  }
  ctx.fillStyle = b === 'dark' ? '#141820' : b === 'light' ? '#d9dde4' : (team ?? '#2c4a6e');
  ctx.fillRect(0, 0, W, H);
}

function flood(img: ImageData, sx: number, sy: number, rgba: [number, number, number, number]) {
  const { width: W, height: H, data: d } = img;
  const i0 = (sy * W + sx) * 4;
  const target = [d[i0], d[i0 + 1], d[i0 + 2], d[i0 + 3]];
  if (target.every((v, k) => v === rgba[k])) return;
  const same = (i: number) => d[i] === target[0] && d[i + 1] === target[1] && d[i + 2] === target[2] && d[i + 3] === target[3];
  const stack = [[sx, sy]];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const i = (y * W + x) * 4;
    if (!same(i)) continue;
    for (let k = 0; k < 4; k++) d[i + k] = rgba[k];
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
}

/** Pixel-perfect editing / preview surface. */
export function PixelCanvas(props: Props) {
  const { image, w, h, zoom, grid, backdrop = 'checker', teamColor, onion, overlays, edit, pointMode } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [working, setWorking] = useState<ImageData | null>(null);
  const [sel, setSel] = useState<Rect | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const drag = useRef<{ kind: 'paint' | 'select' | 'point' | 'box'; start: Pt; key?: string; last?: Pt } | null>(null);
  const clip = useRef<ImageData | null>(null);

  // Drop the working copy and selection whenever the target layer changes.
  useEffect(() => {
    setWorking(null);
  }, [edit?.layer]);
  useEffect(() => {
    if (edit?.tool !== 'select') setSel(null);
  }, [edit?.tool]);

  const shown = useMemo(() => (working && edit ? edit.compose(working) : image), [working, edit, image]);
  const W = w * zoom;
  const H = h * zoom;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    drawBackdrop(ctx, W, H, zoom, backdrop, teamColor);
    if (onion) {
      ctx.globalAlpha = 0.28;
      ctx.drawImage(canvasOf(onion), 0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (shown) ctx.drawImage(canvasOf(shown), 0, 0, W, H);
    if (overlays?.flags) {
      const f = overlays.flags;
      const fc = canvasOf(f.img);
      for (const p of [f.left, f.right]) ctx.drawImage(fc, (p.x - 1) * zoom, p.y * zoom, f.img.width * zoom, f.img.height * zoom);
    }
    if (grid && zoom >= 6) {
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x++) {
        ctx.moveTo(x * zoom + 0.5, 0);
        ctx.lineTo(x * zoom + 0.5, H);
      }
      for (let y = 0; y <= h; y++) {
        ctx.moveTo(0, y * zoom + 0.5);
        ctx.lineTo(W, y * zoom + 0.5);
      }
      ctx.stroke();
    }
    if (overlays?.box) {
      const b = overlays.box;
      ctx.strokeStyle = '#ff5d6c';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(b.x * zoom + 0.5, b.y * zoom + 0.5, b.w * zoom - 1, b.h * zoom - 1);
      ctx.setLineDash([]);
    }
    if (overlays?.points)
      for (const [k, p] of Object.entries(overlays.points)) {
        const cx = (p.x + 0.5) * zoom;
        const cy = (p.y + 0.5) * zoom;
        const r = Math.max(3, zoom * 0.42);
        ctx.fillStyle = pointColor(k);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = k === overlays.selectedPoint ? 3 : 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (k === overlays.selectedPoint) {
          ctx.strokeStyle = '#f2b134';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (zoom >= 8) {
          ctx.fillStyle = 'rgba(0,0,0,0.65)';
          ctx.font = '11px "Segoe UI Variable", "Segoe UI", sans-serif';
          const tw = ctx.measureText(k).width;
          ctx.fillRect(cx + r + 3, cy - 7, tw + 6, 14);
          ctx.fillStyle = '#e4e8ef';
          ctx.fillText(k, cx + r + 6, cy + 4);
        }
      }
    if (sel) {
      ctx.strokeStyle = '#f2b134';
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(sel.x * zoom + 0.5, sel.y * zoom + 0.5, sel.w * zoom - 1, sel.h * zoom - 1);
      ctx.setLineDash([]);
    }
    if (hover && edit && edit.tool !== 'select') {
      ctx.strokeStyle = 'rgba(242,177,52,0.9)';
      ctx.strokeRect(hover.x * zoom + 0.5, hover.y * zoom + 0.5, zoom - 1, zoom - 1);
    }
  }, [shown, W, H, zoom, grid, backdrop, teamColor, onion, overlays, sel, hover, edit, w, h]);

  const toPx = (e: React.PointerEvent): Pt => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.floor(((e.clientX - r.left) / r.width) * w), y: Math.floor(((e.clientY - r.top) / r.height) * h) };
  };
  const inside = (p: Pt) => p.x >= 0 && p.y >= 0 && p.x < w && p.y < h;

  const paintAt = (img: ImageData, p: Pt, from?: Pt) => {
    const rgba: [number, number, number, number] = edit!.tool === 'eraser' ? [0, 0, 0, 0] : [...hexToRgb(edit!.color), 255];
    const pts: Pt[] = [];
    if (from) {
      // Bresenham so fast strokes stay continuous.
      let { x: x0, y: y0 } = from;
      const dx = Math.abs(p.x - x0), dy = -Math.abs(p.y - y0);
      const sx = x0 < p.x ? 1 : -1, sy = y0 < p.y ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        pts.push({ x: x0, y: y0 });
        if (x0 === p.x && y0 === p.y) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    } else pts.push(p);
    for (const q of pts) {
      if (!inside(q)) continue;
      const i = (q.y * w + q.x) * 4;
      for (let k = 0; k < 4; k++) img.data[i + k] = rgba[k];
    }
  };

  const nearestPoint = (p: Pt): string | null => {
    let best: string | null = null;
    let bd = 2.5;
    for (const [k, q] of Object.entries(overlays?.points ?? {})) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= bd) {
        bd = d;
        best = k;
      }
    }
    return best;
  };

  const onDown = (e: React.PointerEvent) => {
    const p = toPx(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    if (pointMode === 'point') {
      const hit = nearestPoint(p);
      const key = hit ?? overlays?.selectedPoint;
      if (!key) return;
      if (hit && hit !== overlays?.selectedPoint) props.onSelectPoint?.(hit);
      drag.current = { kind: 'point', start: p, key };
      if (!hit) props.onPointChange?.(key, p);
      return;
    }
    if (pointMode === 'box') {
      drag.current = { kind: 'box', start: p };
      return;
    }
    if (!edit || !inside(p)) return;
    if (edit.tool === 'picker') {
      const src = shown ?? edit.layer;
      const i = (p.y * w + p.x) * 4;
      if (src.data[i + 3]) edit.onPick(rgbToHex(src.data[i], src.data[i + 1], src.data[i + 2]));
      return;
    }
    if (edit.tool === 'fill') {
      const img = cloneImage(edit.layer);
      flood(img, p.x, p.y, [...hexToRgb(edit.color), 255]);
      edit.onCommit(img);
      return;
    }
    if (edit.tool === 'select') {
      drag.current = { kind: 'select', start: p };
      setSel({ x: p.x, y: p.y, w: 1, h: 1 });
      return;
    }
    const img = cloneImage(edit.layer);
    paintAt(img, p);
    setWorking(img);
    drag.current = { kind: 'paint', start: p, last: p };
  };

  const onMove = (e: React.PointerEvent) => {
    const p = toPx(e);
    setHover(inside(p) ? p : null);
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'paint' && working) {
      const img = cloneImage(working);
      paintAt(img, p, d.last);
      d.last = p;
      setWorking(img);
    } else if (d.kind === 'select') {
      const x = Math.max(0, Math.min(d.start.x, p.x));
      const y = Math.max(0, Math.min(d.start.y, p.y));
      setSel({ x, y, w: Math.min(w, Math.max(d.start.x, p.x) + 1) - x, h: Math.min(h, Math.max(d.start.y, p.y) + 1) - y });
    } else if (d.kind === 'point' && d.key && inside(p)) {
      props.onPointChange?.(d.key, p);
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'paint' && working && edit) {
      edit.onCommit(working);
    } else if (d.kind === 'box') {
      const p = toPx(e);
      const x = Math.max(0, Math.min(d.start.x, p.x));
      const y = Math.max(0, Math.min(d.start.y, p.y));
      props.onBoxChange?.({ x, y, w: Math.min(w, Math.max(d.start.x, p.x) + 1) - x, h: Math.min(h, Math.max(d.start.y, p.y) + 1) - y });
    }
  };

  // Selection: Delete clears, arrows move, Ctrl+C / Ctrl+V copy and paste, Escape deselects.
  useEffect(() => {
    if (!edit || edit.tool !== 'select') return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      const src = edit.layer;
      const cut = (r: Rect) => {
        const piece = new ImageData(r.w, r.h);
        const rest = cloneImage(src);
        for (let y = 0; y < r.h; y++)
          for (let x = 0; x < r.w; x++) {
            const si = ((r.y + y) * w + r.x + x) * 4;
            const di = (y * r.w + x) * 4;
            for (let k = 0; k < 4; k++) {
              piece.data[di + k] = src.data[si + k];
              rest.data[si + k] = 0;
            }
          }
        return { piece, rest };
      };
      const paste = (base: ImageData, piece: ImageData, at: Pt) => {
        const out = cloneImage(base);
        for (let y = 0; y < piece.height; y++)
          for (let x = 0; x < piece.width; x++) {
            const tx = at.x + x, ty = at.y + y;
            if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
            const si = (y * piece.width + x) * 4;
            if (!piece.data[si + 3]) continue;
            const di = (ty * w + tx) * 4;
            for (let k = 0; k < 4; k++) out.data[di + k] = piece.data[si + k];
          }
        return out;
      };
      if (e.key === 'Escape') setSel(null);
      if (!sel) {
        if (e.ctrlKey && e.key.toLowerCase() === 'v' && clip.current) {
          edit.onCommit(paste(src, clip.current, { x: 0, y: 0 }));
          setSel({ x: 0, y: 0, w: clip.current.width, h: clip.current.height });
          e.preventDefault();
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        edit.onCommit(cut(sel).rest);
        e.preventDefault();
      } else if (e.ctrlKey && e.key.toLowerCase() === 'c') {
        clip.current = cut(sel).piece;
        e.preventDefault();
      } else if (e.ctrlKey && e.key.toLowerCase() === 'v' && clip.current) {
        edit.onCommit(paste(src, clip.current, { x: sel.x, y: sel.y }));
        e.preventDefault();
      } else if (e.key.startsWith('Arrow')) {
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        const { piece, rest } = cut(sel);
        edit.onCommit(paste(rest, piece, { x: sel.x + dx, y: sel.y + dy }));
        setSel({ ...sel, x: sel.x + dx, y: sel.y + dy });
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [edit, sel, w, h]);

  const cursor = pointMode ? 'crosshair' : edit ? (edit.tool === 'picker' ? 'copy' : edit.tool === 'select' ? 'crosshair' : 'cell') : 'default';

  return (
    <div className="pcanvas">
      <canvas
        ref={ref}
        width={W}
        height={H}
        style={{ width: W, height: H, cursor }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => setHover(null)}
        aria-label={props.label ?? 'Sprite canvas'}
      />
      {hover && (
        <div className="pcanvas-coords">
          {hover.x}, {hover.y}
          {sel ? `, selection ${sel.w} x ${sel.h}` : ''}
        </div>
      )}
    </div>
  );
}

/** Small crisp thumbnail. */
export function Sprite({ img, scale = 2, className = '', title }: { img: ImageData | null; scale?: number; className?: string; title?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    if (img) ctx.putImageData(img, 0, 0);
  }, [img]);
  const w = img?.width ?? 24;
  const hh = img?.height ?? 32;
  return <canvas ref={ref} className={`sprite ${className}`} width={w} height={hh} style={{ width: w * scale, height: hh * scale }} title={title} />;
}

/** Frame index that advances at `fps` while `playing`. */
export function usePlayback(count: number, fps: number, playing: boolean, initial = 0): number {
  const [i, setI] = useState(initial);
  useEffect(() => {
    if (!playing || count <= 1) return;
    const id = window.setInterval(() => setI((v) => (v + 1) % count), 1000 / Math.max(1, fps));
    return () => window.clearInterval(id);
  }, [playing, count, fps]);
  return count ? i % count : 0;
}
