import { hexToRgb } from './images';
import type { Frame, Project, Pt, Rect, SlotKey } from './types';

/** Standard attachment points, in the order the hitbox editor lists them. */
export const POINTS: { key: string; label: string; color: string; tip: string }[] = [
  { key: 'pivot', label: 'Pivot', color: '#f2b134', tip: 'Origin the game positions the sprite by (between the feet)' },
  { key: 'ground', label: 'Ground contact', color: '#4fc98a', tip: 'Where the feet touch the ground' },
  { key: 'head', label: 'Head centre', color: '#e8a0ff', tip: 'Hairstyles and headbands are centred here' },
  { key: 'number', label: 'Number', color: '#ffffff', tip: 'Centre of the shirt number' },
  { key: 'shoulder', label: 'Shoulder line', color: '#7fb2ff', tip: 'Top of the torso (used by proportions)' },
  { key: 'waist', label: 'Waist line', color: '#5fd0d0', tip: 'Body height changes are made at this row' },
  { key: 'flagL', label: 'Flag left', color: '#ff7a59', tip: 'Where the left flag hangs' },
  { key: 'flagR', label: 'Flag right', color: '#ff7a59', tip: 'Where the right flag hangs' },
  { key: 'handL', label: 'Hand left', color: '#ffd9a8', tip: 'Back hand' },
  { key: 'handR', label: 'Hand right', color: '#ffd9a8', tip: 'Front hand' },
  { key: 'ball', label: 'Ball attach', color: '#c47a3f', tip: 'Where a carried or thrown ball sits' },
];

export const pointColor = (key: string) => POINTS.find((p) => p.key === key)?.color ?? '#9fe870';

/** Guesses attachment points and the collision box from a rendered frame in key colours. */
export function autoPoints(p: Project, img: ImageData): { points: Record<string, Pt>; box: Rect | null } {
  const W = img.width;
  const H = img.height;
  const d = img.data;
  const keyOf = new Map<number, SlotKey>();
  for (const [slot, k] of Object.entries(p.settings.keyColors) as [SlotKey, { base: string; shade: string }][])
    for (const hex of [k.base, k.shade]) {
      const [r, g, b] = hexToRgb(hex);
      keyOf.set((r << 16) | (g << 8) | b, slot);
    }
  const at = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return d[i + 3] ? (keyOf.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) ?? 'other') : null;
  };
  let minX = W, minY = H, maxX = -1, maxY = -1;
  const slotPts: Record<string, Pt[]> = {};
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = at(x, y);
      if (!s) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      (slotPts[s] ??= []).push({ x, y });
    }
  if (maxX < 0) return { points: {}, box: null };
  const mean = (pts: Pt[]) => ({
    x: Math.round(pts.reduce((s, q) => s + q.x, 0) / pts.length),
    y: Math.round(pts.reduce((s, q) => s + q.y, 0) / pts.length),
  });
  const points: Record<string, Pt> = {};
  const feet: Pt[] = [];
  for (let x = 0; x < W; x++) if (at(x, maxY)) feet.push({ x, y: maxY });
  const footX = mean(feet).x;
  points.ground = { x: footX, y: maxY };
  points.pivot = { x: Math.round(W / 2), y: H - 1 };
  const headPx = [...(slotPts.skin ?? []), ...(slotPts.hair ?? [])].filter((q) => q.y <= minY + 6);
  if (headPx.length) points.head = { x: mean(headPx.filter((q) => q.y <= minY + 3)).x, y: minY + 3 };
  const jersey = [...(slotPts.jersey ?? []), ...(slotPts.jersey2 ?? [])];
  if (jersey.length) {
    const top = Math.min(...jersey.map((q) => q.y));
    points.shoulder = { x: mean(jersey).x, y: top };
    if (jersey.length >= 12) points.number = mean((slotPts.jersey ?? jersey).filter((q) => q.y > top));
  }
  const pants = slotPts.pants ?? [];
  if (pants.length) {
    const top = Math.min(...pants.map((q) => q.y));
    points.waist = { x: mean(pants).x, y: top };
    const row = pants.filter((q) => q.y === top + 1);
    if (row.length) {
      points.flagL = { x: Math.min(...row.map((q) => q.x)) - 1, y: top + 1 };
      points.flagR = { x: Math.max(...row.map((q) => q.x)) + 1, y: top + 1 };
    }
  }
  const sh = points.shoulder?.y ?? minY + 7;
  const pantsBottom = pants.length ? Math.max(...pants.map((q) => q.y)) : maxY - 6;
  const head = headPx.length ? { x0: Math.min(...headPx.map((q) => q.x)), x1: Math.max(...headPx.map((q) => q.x)) } : null;
  // Arm pixels: skin from the shoulders down to the bottom of the pants, plus raised arms beside the head.
  const arm = (slotPts.skin ?? []).filter((q) => q.y <= pantsBottom && (q.y > sh || (head && q.y > minY && (q.x < head.x0 - 1 || q.x > head.x1 + 1))));
  const palms = (slotPts.other ?? []).filter((q) => q.y > minY + 4 && q.y <= pantsBottom);
  if (arm.length || palms.length) {
    // A hand is the arm end farthest from the shoulder joint; palm pixels win where the art has them.
    const joint = { x: points.shoulder?.x ?? Math.round(W / 2), y: sh + 1 };
    const dist = (q: Pt) => (q.x - joint.x) ** 2 + (q.y - joint.y) ** 2;
    const pick = (pts: Pt[]) => (pts.length ? pts.reduce((a, b) => (dist(b) > dist(a) ? b : a)) : null);
    const pool = palms.length ? palms : arm;
    const front = pool.filter((q) => q.x >= joint.x);
    const back = pool.filter((q) => q.x < joint.x);
    const r = pick(front) ?? pick(pool)!;
    const l = pick(back) ?? r;
    points.handR = { x: r.x, y: r.y };
    points.handL = { x: l.x, y: l.y };
    points.ball = { x: Math.min(W - 1, r.x + 1), y: r.y };
  }
  return { points, box: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } };
}

/** Copy of a frame with fresh auto points where none are set yet (or all, if `replace`). */
export function withAutoPoints(p: Project, frame: Frame, img: ImageData, replace: boolean): Frame {
  const g = autoPoints(p, img);
  return {
    ...frame,
    points: replace ? g.points : { ...g.points, ...frame.points },
    box: replace || !frame.box ? (g.box ?? undefined) : frame.box,
  };
}
