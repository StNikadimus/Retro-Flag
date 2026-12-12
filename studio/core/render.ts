import { DIGITS } from '../../src/game/render/figure';
import { darken, hexToRgb, pixels } from './images';
import type {
  Accessory,
  Animation,
  ColorMap,
  Frame,
  LayerKind,
  Player,
  Project,
  Proportions,
  Pt,
  SlotKey,
  Team,
  Template,
  Uniform,
} from './types';

/**
 * The character renderer. Every player sprite is produced from the shared
 * template frames on demand: key colours are mapped to the player's colours,
 * the hairstyle / accessories / number are drawn at the frame's attachment
 * points, then proportions are applied. The source artwork is never modified.
 */

export interface RenderOptions {
  template: Template;
  anim: string;
  frame: number;
  player?: Player | null;
  uniform?: Uniform | null;
  /** Extra colours on top of everything (Uniform Studio / palette previews). */
  colors?: ColorMap;
  /** Layers to skip (editor visibility toggles). */
  hidden?: LayerKind[];
  /** Skip recolouring: show the artist's key colours. */
  raw?: boolean;
  noProportions?: boolean;
}

export const NO_PROPORTIONS: Proportions = { height: 0, width: 0, shoulders: 0, head: 0 };

/* ---------- resolving animations ---------- */

/** The animation a player actually uses: their override, or the shared template animation. */
export function resolveAnim(template: Template, anim: string, player?: Player | null): Animation | null {
  return player?.overrides[anim] ?? template.animations[anim] ?? null;
}

/** Frames of an animation, following variantOf (e.g. a mirrored copy of another animation). */
export function resolveFrames(template: Template, a: Animation, player?: Player | null, depth = 0): { frames: Frame[]; flipX: boolean } {
  if (a.variantOf && depth < 4) {
    const src = resolveAnim(template, a.variantOf.anim, player);
    if (src && src !== a) {
      const r = resolveFrames(template, src, player, depth + 1);
      return { frames: r.frames, flipX: r.flipX !== a.variantOf.flipX };
    }
  }
  return { frames: a.frames, flipX: false };
}

export function frameCount(template: Template, anim: string, player?: Player | null): number {
  const a = resolveAnim(template, anim, player);
  return a ? resolveFrames(template, a, player).frames.length : 0;
}

/* ---------- colours ---------- */

/** A kit built from the team's own colours, for teams that have no uniform yet. */
export function teamColorsUniform(team: Team): Uniform {
  const { primary, secondary } = team.colors;
  return {
    id: `auto_${team.id}`,
    name: `${team.name} colours`,
    kind: 'home',
    colors: { jersey: primary, jersey2: secondary, pants: secondary, number: secondary, numberOutline: darken(primary, 0.55) },
    number: { show: true, style: 'small', offset: { x: 0, y: 0 } },
    flags: { left: secondary, right: secondary, secondary: primary, style: 'solid', offset: { x: 0, y: 0 } },
  };
}

export function teamUniform(p: Project, team: Team | null | undefined): Uniform | null {
  if (!team) return null;
  return p.uniforms.find((u) => u.id === team.activeUniformId) ?? p.uniforms.find((u) => team.uniformIds.includes(u.id)) ?? teamColorsUniform(team);
}

/**
 * The kit a player is shown in: the one chosen for their look (any team's kit,
 * or a standalone uniform). Players belong to no team, so without a choice they
 * wear their personal colours over neutral defaults. Roster contexts (export,
 * roster previews) pass the roster team's kit instead.
 */
export function playerUniform(p: Project, player: Player | null | undefined): Uniform | null {
  return (player?.appearance.uniformId && p.uniforms.find((u) => u.id === player.appearance.uniformId)) || null;
}

/**
 * The kit to draw a player in. With a team (a roster playing as that team) it is
 * the team's kit, or the player's chosen kit if it is one of that team's kits.
 * Without a team it is the player's own look.
 */
export function rosterKit(p: Project, player: Player, team: Team | null | undefined): Uniform | null {
  if (!team) return playerUniform(p, player);
  const own = player.appearance.uniformId;
  return (own && team.uniformIds.includes(own) && p.uniforms.find((u) => u.id === own)) || teamUniform(p, team);
}

/** The team whose kit a player wears for their look. This is appearance only, not membership. */
export function kitTeamOf(p: Project, player: Player | null | undefined): Team | null {
  const id = player?.appearance.uniformId;
  return (id && p.teams.find((t) => t.uniformIds.includes(id))) || null;
}

/**
 * A kit colour left empty follows a related one, so art painted with every key
 * colour still looks finished (e.g. pants stripes follow the jersey).
 */
export const SLOT_FALLBACK: Partial<Record<SlotKey, SlotKey>> = {
  pants2: 'jersey',
  socks: 'jersey2',
  accessory: 'jersey2',
  numberOutline: 'jersey',
};

/** Final colour choices: uniform, then the player's skin / hair, then player and extra overrides. */
export function colorChoices(player?: Player | null, uniform?: Uniform | null, extra?: ColorMap): ColorMap {
  const c: ColorMap = {
    ...(uniform?.colors ?? {}),
    ...(player ? { skin: player.appearance.skin, hair: player.appearance.hair } : {}),
    ...(player?.appearance.colors ?? {}),
    ...(extra ?? {}),
  };
  if (uniform) {
    for (const [slot, from] of Object.entries(SLOT_FALLBACK) as [SlotKey, SlotKey][]) if (!c[slot] && from !== slot && c[from]) c[slot] = c[from];
    if (!c.flag) c.flag = uniform.flags.left;
  }
  return c;
}

/** The colour a uniform slot ends up with (its own, or the one it follows). */
export function effectiveSlotColor(u: Uniform, slot: SlotKey): string | undefined {
  return colorChoices(null, u)[slot];
}

const rgbKey = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;

/** Key colour -> replacement colour lookup (base and derived shade per slot). */
export function buildColorLookup(p: Project, choices: ColorMap): Map<number, [number, number, number]> {
  const map = new Map<number, [number, number, number]>();
  for (const [slot, key] of Object.entries(p.settings.keyColors) as [SlotKey, { base: string; shade: string }][]) {
    const want = choices[slot];
    if (!want) continue;
    const [br, bg, bb] = hexToRgb(key.base);
    const [sr, sg, sb] = hexToRgb(key.shade);
    map.set(rgbKey(br, bg, bb), hexToRgb(want));
    // Keep the artist's light/shade ratio for the derived shade.
    const ratio = (sr + sg + sb) / Math.max(1, br + bg + bb);
    map.set(rgbKey(sr, sg, sb), hexToRgb(darken(want, Math.min(1, Math.max(0.35, ratio)))));
  }
  return map;
}

function recolor(src: ImageData, lookup: Map<number, [number, number, number]>): ImageData {
  if (lookup.size === 0) return src;
  const out = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const to = lookup.get(rgbKey(d[i], d[i + 1], d[i + 2]));
    if (to) {
      d[i] = to[0];
      d[i + 1] = to[1];
      d[i + 2] = to[2];
    }
  }
  return out;
}

/* ---------- compositing ---------- */

function blit(dst: ImageData, src: ImageData, ox: number, oy: number): void {
  const D = dst.data;
  const S = src.data;
  for (let y = 0; y < src.height; y++) {
    const ty = y + oy;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = x + ox;
      if (tx < 0 || tx >= dst.width) continue;
      const si = (y * src.width + x) * 4;
      const a = S[si + 3];
      if (a === 0) continue;
      const di = (ty * dst.width + tx) * 4;
      if (a === 255 || D[di + 3] === 0) {
        D[di] = S[si];
        D[di + 1] = S[si + 1];
        D[di + 2] = S[si + 2];
        D[di + 3] = a;
      } else {
        const f = a / 255;
        D[di] = S[si] * f + D[di] * (1 - f);
        D[di + 1] = S[si + 1] * f + D[di + 1] * (1 - f);
        D[di + 2] = S[si + 2] * f + D[di + 2] * (1 - f);
        D[di + 3] = Math.max(D[di + 3], a);
      }
    }
  }
}

function setPx(img: ImageData, x: number, y: number, rgb: [number, number, number]): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = rgb[0];
  img.data[i + 1] = rgb[1];
  img.data[i + 2] = rgb[2];
  img.data[i + 3] = 255;
}

/** Shirt number in the code font, centred on `c`. */
export function drawNumber(img: ImageData, n: number, c: Pt, style: Uniform['number']['style'], fill: string, outline: string): void {
  const text = String(Math.max(0, Math.min(99, Math.round(n))));
  const s = style === 'large' ? 2 : 1;
  const gap = s;
  const w = text.length * 3 * s + (text.length - 1) * gap;
  const x0 = Math.round(c.x - w / 2);
  const y0 = Math.round(c.y - (5 * s) / 2);
  const F = hexToRgb(fill);
  const O = hexToRgb(outline);
  const on: [number, number][] = [];
  text.split('').forEach((ch, i) => {
    DIGITS[ch].forEach((row, ry) =>
      row.split('').forEach((bit, rx) => {
        if (bit !== '1') return;
        for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) on.push([x0 + i * (3 * s + gap) + rx * s + dx, y0 + ry * s + dy]);
      }),
    );
  });
  if (style === 'outlined') {
    const set = new Set(on.map(([x, y]) => `${x},${y}`));
    for (const [x, y] of on)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        if (!set.has(`${x + dx},${y + dy}`)) setPx(img, x + dx, y + dy, O);
  }
  for (const [x, y] of on) setPx(img, x, y, F);
}

function drawAccessory(p: Project, out: ImageData, acc: Accessory, frame: Frame, lookup: Map<number, [number, number, number]>, raw: boolean): void {
  const at = frame.points[acc.anchor];
  const src = pixels(p, acc.images[frame.view] ?? acc.images.side);
  if (!at || !src) return;
  const img = raw ? src : recolor(src, lookup);
  blit(out, img, Math.round(at.x + acc.offset.x - img.width / 2), Math.round(at.y + acc.offset.y - img.height / 2));
}

/* ---------- proportions ---------- */

/** Inserts (n > 0) or removes (n < 0) rows at y, shifting the part above it. Columns x0..x1 only. */
function shiftRows(img: ImageData, y: number, n: number, x0 = 0, x1 = img.width - 1): void {
  if (!n) return;
  const W = img.width;
  const d = img.data;
  const copy = new Uint8ClampedArray(d);
  const get = (x: number, yy: number) => (yy < 0 || yy >= img.height ? -1 : (yy * W + x) * 4);
  for (let x = x0; x <= x1; x++) {
    for (let ty = 0; ty <= y; ty++) {
      // Destination row ty takes source row ty + n (n > 0 stretches upward by duplicating row y).
      let sy = ty + n;
      if (n > 0 && sy > y) sy = y;
      const di = (ty * W + x) * 4;
      const si = get(x, sy);
      for (let k = 0; k < 4; k++) d[di + k] = si < 0 ? 0 : copy[si + k];
    }
  }
}

/** Inserts (n > 0) or removes (n < 0) columns at x, shifting the part right of it. Rows y0..y1 only. */
function shiftCols(img: ImageData, x: number, n: number, y0 = 0, y1 = img.height - 1): void {
  if (!n) return;
  const W = img.width;
  const d = img.data;
  const copy = new Uint8ClampedArray(d);
  for (let yy = Math.max(0, y0); yy <= Math.min(img.height - 1, y1); yy++) {
    for (let tx = x; tx < W; tx++) {
      let sx = tx - n;
      if (n > 0 && sx < x) sx = x;
      const di = (yy * W + tx) * 4;
      const si = sx < 0 || sx >= W ? -1 : (yy * W + sx) * 4;
      for (let k = 0; k < 4; k++) d[di + k] = si < 0 ? 0 : copy[si + k];
    }
  }
}

/** Empty rows above the figure and empty columns right of it: room a proportion change can use. */
function headroom(img: ImageData): { top: number; right: number } {
  const W = img.width;
  const H = img.height;
  const d = img.data;
  let top = 0;
  rows: for (; top < H; top++) for (let x = 0; x < W; x++) if (d[(top * W + x) * 4 + 3]) break rows;
  let right = 0;
  cols: for (; right < W; right++) for (let y = 0; y < H; y++) if (d[(y * W + (W - 1 - right)) * 4 + 3]) break cols;
  return { top, right };
}

/**
 * Proportions are limited to the empty space in the frame, so a tall or wide
 * player is never cut off at the frame edge.
 */
export function clampProportions(img: ImageData, pr: Proportions): Proportions {
  const room = headroom(img);
  const head = Math.min(pr.head, room.top, room.right);
  const height = Math.min(pr.height, Math.max(0, room.top - Math.max(0, head)));
  const sideRoom = Math.max(0, room.right - Math.max(0, head));
  const width = Math.min(pr.width, sideRoom);
  const shoulders = Math.min(pr.shoulders, Math.max(0, sideRoom - Math.max(0, width)));
  return { head, height, width, shoulders };
}

export function applyProportions(img: ImageData, frame: Frame, prIn: Proportions): ImageData {
  if (!prIn.height && !prIn.width && !prIn.shoulders && !prIn.head) return img;
  const pr = clampProportions(img, prIn);
  const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  const cx = Math.round(frame.points.pivot?.x ?? img.width / 2);
  const waist = Math.round(frame.points.waist?.y ?? img.height * 0.62);
  const shoulder = Math.round(frame.points.shoulder?.y ?? img.height * 0.35);
  const head = frame.points.head;
  if (pr.head && head) {
    shiftRows(out, Math.round(head.y), pr.head, 0, img.width - 1);
    shiftCols(out, Math.round(head.x), pr.head, 0, shoulder - 1);
  }
  if (pr.shoulders) shiftCols(out, cx, pr.shoulders, shoulder, waist);
  if (pr.width) shiftCols(out, cx, pr.width);
  if (pr.height) shiftRows(out, waist, pr.height);
  return out;
}

/** Where a point ends up after proportions (for exported metadata). */
export function transformPoint(pt: Pt, frame: Frame, pr: Proportions, w: number, h: number): Pt {
  const cx = Math.round(frame.points.pivot?.x ?? w / 2);
  const waist = Math.round(frame.points.waist?.y ?? h * 0.62);
  const shoulder = Math.round(frame.points.shoulder?.y ?? h * 0.35);
  let { x, y } = pt;
  if (pr.head && frame.points.head && y < shoulder) {
    if (y <= frame.points.head.y) y -= pr.head;
    if (x >= frame.points.head.x) x += pr.head;
  }
  if (pr.shoulders && y >= shoulder && y <= waist && x >= cx) x += pr.shoulders;
  if (pr.width && x >= cx) x += pr.width;
  if (pr.height && y <= waist) y -= pr.height;
  return { x, y };
}

/* ---------- main entry ---------- */

export function renderFrame(p: Project, o: RenderOptions): ImageData | null {
  const a = resolveAnim(o.template, o.anim, o.player);
  if (!a) return null;
  const { frames, flipX } = resolveFrames(o.template, a, o.player);
  if (!frames.length) return null;
  const frame = frames[((o.frame % frames.length) + frames.length) % frames.length];
  return renderFrameData(p, o, frame, a.frameW, a.frameH, flipX);
}

export function renderFrameData(p: Project, o: RenderOptions, frame: Frame, W: number, H: number, flipX = false): ImageData {
  const out = new ImageData(W, H);
  const raw = !!o.raw;
  const lookup = raw ? new Map() : buildColorLookup(p, colorChoices(o.player, o.uniform, o.colors));
  if (!raw && o.player?.appearance.eyes) lookup.set(rgbKey(0x22, 0x22, 0x22), hexToRgb(o.player.appearance.eyes));
  const hidden = new Set([...(o.hidden ?? [])]);
  const player = o.player;
  const hair = player?.appearance.hairstyleId ? p.hairstyles.find((h) => h.id === player.appearance.hairstyleId) : null;
  const accs = (player?.appearance.accessoryIds ?? []).map((id) => p.accessories.find((x) => x.id === id)).filter(Boolean) as Accessory[];

  for (const acc of accs) if (acc.behind) drawAccessory(p, out, acc, frame, lookup, raw);

  for (const kind of o.template.layerOrder) {
    if (hidden.has(kind)) continue;
    if (kind === 'number') {
      const u = o.uniform;
      const at = frame.points.number;
      if (u?.number.show && player && at && (frame.view !== 'side' || u.number.side)) {
        const ch = colorChoices(player, u, o.colors);
        drawNumber(
          out,
          player.number,
          { x: at.x + u.number.offset.x, y: at.y + u.number.offset.y },
          u.number.style,
          ch.number ?? p.settings.keyColors.number.base,
          ch.numberOutline ?? p.settings.keyColors.numberOutline.base,
        );
      }
      continue;
    }
    if (kind === 'accessories') {
      for (const acc of accs) if (!acc.behind) drawAccessory(p, out, acc, frame, lookup, raw);
      continue;
    }
    if (kind === 'hair' && hair) {
      const src = pixels(p, hair.images[frame.view] ?? hair.images.side);
      const at = frame.points.head;
      if (!hair.replacesBaseHair) {
        const base = pixels(p, frame.layers.hair);
        if (base) blit(out, raw ? base : recolor(base, lookup), 0, 0);
      }
      if (src && at) {
        const img = raw ? src : recolor(src, lookup);
        const nudge = player?.appearance.hairOffset ?? { x: 0, y: 0 };
        blit(out, img, Math.round(at.x + hair.offset.x + nudge.x - img.width / 2), Math.round(at.y + hair.offset.y + nudge.y - img.height / 2));
      }
      continue;
    }
    const src = pixels(p, frame.layers[kind]);
    if (src) blit(out, raw ? src : recolor(src, lookup), 0, 0);
  }

  const shaped = o.noProportions || !player ? out : applyProportions(out, frame, player.appearance.proportions);
  return flipX ? flip(shaped) : shaped;
}

export function flip(img: ImageData): ImageData {
  const out = new ImageData(img.width, img.height);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const si = (y * img.width + x) * 4;
      const di = (y * img.width + (img.width - 1 - x)) * 4;
      for (let k = 0; k < 4; k++) out.data[di + k] = img.data[si + k];
    }
  return out;
}

/** Flag sprite (3 x 7) as the game draws it beside the player. */
export function renderFlag(u: Uniform | null, side: 'left' | 'right'): ImageData {
  const img = new ImageData(3, 7);
  const main = hexToRgb(u ? (side === 'left' ? u.flags.left : u.flags.right) : '#ffd23f');
  const sec = hexToRgb(u?.flags.secondary ?? '#ffffff');
  for (let y = 0; y < 7; y++)
    for (let x = 0; x < 3; x++) {
      let c = main;
      if (u?.flags.style === 'striped' && y % 3 === 1) c = sec;
      if (u?.flags.style === 'tipped' && y >= 5) c = sec;
      setPx(img, x, y, c);
    }
  return img;
}

/** Portrait: a zoomed crop of a rendered frame on the chosen background. */
export function renderPortrait(p: Project, player: Player, team: Team | null, size: number, withBackground: boolean): ImageData | null {
  const template = p.templates.find((t) => t.id === player.templateId);
  if (!template) return null;
  const uniform = rosterKit(p, player, team);
  const ps = player.portrait;
  const anim = template.animations[ps.anim] ? ps.anim : 'idle';
  const src = renderFrame(p, { template, anim, frame: ps.frame, player, uniform });
  if (!src) return null;
  const out = new ImageData(size, size);
  if (withBackground && ps.background !== 'none') {
    const a = hexToRgb(ps.background === 'color' ? ps.bgColor : (team?.colors.primary ?? '#3d6b9e'));
    const b = hexToRgb(darken(ps.background === 'color' ? ps.bgColor : (team?.colors.primary ?? '#3d6b9e'), 0.85));
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) setPx(out, x, y, ps.background === 'stripes' && Math.floor((x + y) / 4) % 2 ? b : a);
  }
  const z = Math.max(1, Math.round(ps.zoom));
  // Centre the head point (or the top-middle) and apply the framing offset.
  const frames = resolveFrames(template, resolveAnim(template, anim, player)!, player).frames;
  const fr = frames[((ps.frame % frames.length) + frames.length) % frames.length];
  const head = fr?.points.head ?? { x: src.width / 2, y: src.height * 0.25 };
  const ox = Math.round(size / 2 - head.x * z + ps.offset.x);
  const oy = Math.round(size * 0.32 - head.y * z + ps.offset.y);
  const scaled = new ImageData(src.width * z, src.height * z);
  for (let y = 0; y < scaled.height; y++)
    for (let x = 0; x < scaled.width; x++) {
      const si = (Math.floor(y / z) * src.width + Math.floor(x / z)) * 4;
      const di = (y * scaled.width + x) * 4;
      for (let k = 0; k < 4; k++) scaled.data[di + k] = src.data[si + k];
    }
  blit(out, scaled, ox, oy);
  return out;
}
