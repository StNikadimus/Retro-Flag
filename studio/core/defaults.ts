import { newRoster } from './roster';
import { PLAYER_ANIMS, PLAYER_FRAME } from '../../src/game/render/assetManifest';
import { POSES, drawDive, drawFigure, type FigureColors } from '../../src/game/render/figure';
import { AWAY_DEFENSE, HOME_OFFENSE, TEAMS } from '../../src/game/sim/teams';
import { addImage, drawToImage, hexToRgb, uid } from './images';
import { autoPoints, withAutoPoints } from './points';
import type {
  Accessory,
  Animation,
  AttrKey,
  Frame,
  Hairstyle,
  KeyColor,
  LayerKind,
  Player,
  Project,
  SlotKey,
  Team,
  Template,
  Uniform,
  View,
} from './types';
import { ATTRIBUTES, SCHEMA_VERSION } from './types';

/** Colours the artist paints with. Exact pixel matches are recoloured per player. */
export const DEFAULT_KEY_COLORS: Record<SlotKey, KeyColor> = {
  skin: { base: '#e0ac7e', shade: '#b9835a' },
  hair: { base: '#3b2a1a', shade: '#24180c' },
  jersey: { base: '#c8423a', shade: '#96312b' },
  jersey2: { base: '#f4f4f4', shade: '#c6c6c6' },
  number: { base: '#ffe14d', shade: '#c9ad2c' },
  numberOutline: { base: '#3a2a10', shade: '#241a0a' },
  pants: { base: '#e9e2cc', shade: '#bab39e' },
  pants2: { base: '#3b4a8a', shade: '#2a3563' },
  socks: { base: '#dcdcd2', shade: '#a9a99f' },
  shoes: { base: '#1d1d1d', shade: '#0e0e0e' },
  accessory: { base: '#3fb6e8', shade: '#2a86ad' },
  flag: { base: '#ffd23f', shade: '#c9a32f' },
};

export const SLOT_LABELS: Record<SlotKey, string> = {
  skin: 'Skin',
  hair: 'Hair',
  jersey: 'Jersey primary',
  jersey2: 'Jersey secondary',
  number: 'Number',
  numberOutline: 'Number outline',
  pants: 'Pants',
  pants2: 'Pants secondary',
  socks: 'Socks',
  shoes: 'Shoes',
  accessory: 'Accessories',
  flag: 'Flags',
};

export const LAYER_LABELS: Record<LayerKind, string> = {
  legs: 'Legs',
  shoes: 'Shoes',
  pants: 'Pants',
  body: 'Body',
  jersey: 'Jersey',
  arms: 'Arms',
  hands: 'Hands',
  head: 'Head',
  face: 'Face',
  hair: 'Hair',
  number: 'Number (generated)',
  accessories: 'Accessories (generated)',
};

export const DEFAULT_LAYER_ORDER: LayerKind[] = ['legs', 'shoes', 'pants', 'body', 'jersey', 'arms', 'hands', 'head', 'face', 'hair', 'number', 'accessories'];

export const GAME_ROLES = ['QB', 'C', 'X', 'Y', 'Z'];
export const POSITIONS = ['QB', 'C', 'WR', 'SLOT', 'RB', 'TE', 'R', 'CB', 'S', 'LB'];

const KEY = DEFAULT_KEY_COLORS;
const KEY_FIGURE: FigureColors = {
  skin: KEY.skin.base,
  skinShade: KEY.skin.shade,
  hair: KEY.hair.base,
  shoe: KEY.shoes.base,
  eye: '#222222',
  mouth: '#9c5a3c',
  palm: '#f3d2b0',
  jersey: KEY.jersey.base,
  jerseyShade: KEY.jersey.shade,
  trim: KEY.jersey2.base,
  shorts: KEY.pants.base,
  ball: '#7a3f1d',
  ballLace: '#ffffff',
  heldFlag: KEY.flag.base,
};

const rgbHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

/**
 * Splits the flat stand-in figure into body-part layers and adds socks and a pants
 * side stripe, so every layer and every kit colour has pixels to work with.
 * Regions come from the figure itself: skin above the jersey is the head, skin
 * beside the torso is the arms, skin below the pants is the legs.
 */
export function splitStandIn(p: Project, flat: ImageData): Partial<Record<LayerKind, string>> {
  const W = flat.width;
  const H = flat.height;
  const d = flat.data;
  const hex = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return d[i + 3] ? rgbHex(d[i], d[i + 1], d[i + 2]) : null;
  };
  const is = (x: number, y: number, ...cols: string[]) => {
    const h = x >= 0 && y >= 0 && x < W && y < H ? hex(x, y) : null;
    return !!h && cols.includes(h);
  };
  const skin = [KEY.skin.base, KEY.skin.shade];
  const jersey = [KEY.jersey.base, KEY.jersey.shade, KEY.jersey2.base];
  const rowsWith = (cols: string[]) => {
    const rows: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (cols.includes(hex(x, y) ?? '')) { rows.push(y); break; }
    return rows;
  };
  const jRows = rowsWith(jersey);
  const pRows = rowsWith([KEY.pants.base]);
  const torsoTop = jRows[0] ?? Math.round(H * 0.3);
  const pantsBottom = pRows.length ? pRows[pRows.length - 1] : Math.round(H * 0.7);
  const pantsTop = pRows[0] ?? pantsBottom;

  const layers = new Map<LayerKind, ImageData>();
  const put = (kind: LayerKind, x: number, y: number, c: string) => {
    let img = layers.get(kind);
    if (!img) layers.set(kind, (img = new ImageData(W, H)));
    const [r, g, b] = hexToRgb(c);
    const i = (y * W + x) * 4;
    img.data[i] = r;
    img.data[i + 1] = g;
    img.data[i + 2] = b;
    img.data[i + 3] = 255;
  };

  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = hex(x, y);
      if (!c) continue;
      if (skin.includes(c)) {
        if (y < torsoTop) put('head', x, y, c);
        else if (y > pantsBottom) {
          // The two leg rows right above a shoe become socks.
          const sock = is(x, y + 1, KEY.shoes.base) || is(x, y + 2, KEY.shoes.base);
          put('legs', x, y, sock ? (c === KEY.skin.shade ? KEY.socks.shade : KEY.socks.base) : c);
        } else put('arms', x, y, c);
      } else if (c === KEY.hair.base) put('hair', x, y, c);
      else if (jersey.includes(c)) put('jersey', x, y, c);
      else if (c === KEY.pants.base) {
        // Outer pants pixel on each side of a leg: side stripe in the secondary pants colour.
        const edge = !is(x - 1, y, KEY.pants.base) || !is(x + 1, y, KEY.pants.base);
        put('pants', x, y, edge && y > pantsTop ? KEY.pants2.base : c);
      } else if (c === KEY.shoes.base) put('shoes', x, y, c);
      else if (c === '#222222' || c === '#9c5a3c') put('face', x, y, c);
      else put('hands', x, y, c); // palm, ball, held flag
    }
  const out: Partial<Record<LayerKind, string>> = {};
  for (const [k, img] of layers) out[k] = addImage(p, img);
  return out;
}

/** Draws one stand-in frame flat, in key colours. */
export function drawStandInFrame(anim: string, i: number, fw: number, fh: number, build: 'male' | 'female' = 'male'): { flat: ImageData; view: View } {
  const pose = anim === 'dive' ? null : POSES[anim as keyof typeof POSES][i % POSES[anim as keyof typeof POSES].length];
  const flat = drawToImage(fw, fh, (ctx) => (pose ? drawFigure(ctx, 0, KEY_FIGURE, pose, build) : drawDive(ctx, 0, KEY_FIGURE, i, build)));
  const view: View = pose?.view === 'front' ? 'front' : pose?.view === 'back' ? 'back' : 'side';
  return { flat, view };
}

/** Version of the generated stand-in art; templates with an older one can be rebuilt. */
export const STAND_IN_VERSION = 3;

const EVENTS: Record<string, Record<number, string[]>> = {
  run: { 0: ['foot_contact'], 2: ['foot_contact'] },
  run_up: { 0: ['foot_contact'], 2: ['foot_contact'] },
  run_down: { 0: ['foot_contact'], 2: ['foot_contact'] },
  throw: { 2: ['ball_release'] },
  catch: { 0: ['ball_catch'] },
  spin: { 0: ['spin_start'] },
  dip: { 0: ['dip_start'] },
  flag_pull: { 1: ['flag_pull'] },
  dive: { 1: ['ball_catch'] },
};

/** The generated stand-in base character: every game animation, split into layers, in key colours. */
export function placeholderTemplate(p: Project, name = 'Standard build (placeholder)', build: 'male' | 'female' = 'male'): Template {
  const t: Template = {
    id: uid('tpl_'),
    name,
    placeholder: true,
    ...(build === 'female' ? { presentation: 'female' as const } : {}),
    description: build === 'female' ? 'Generated female stand-in (PLACEHOLDER). Import your own layers to replace it.' : 'Generated stand-in. Import your own layers to replace it.',
    layerOrder: [...DEFAULT_LAYER_ORDER],
    hiddenLayers: [],
    animations: {},
    standIn: STAND_IN_VERSION,
  };
  for (const def of PLAYER_ANIMS) {
    const fw = def.frameWidth ?? PLAYER_FRAME.width;
    const fh = PLAYER_FRAME.height;
    const frames: Frame[] = [];
    for (let i = 0; i < def.frames; i++) {
      const { flat, view } = drawStandInFrame(def.name, i, fw, fh, build);
      let frame: Frame = { id: uid('f_'), view, layers: splitStandIn(p, flat), events: EVENTS[def.name]?.[i] ?? [], points: {} };
      frame = withAutoPoints(p, frame, flat, true);
      frames.push(frame);
    }
    const a: Animation = { name: def.name, fps: def.fps, loop: def.loop, frameW: fw, frameH: fh, frames, variantOf: null };
    t.animations[def.name] = a;
  }
  return t;
}

function shapeImage(w: number, h: number, rows: string[], colors: Record<string, string>): ImageData {
  const img = new ImageData(w, h);
  rows.forEach((row, y) =>
    row.split('').forEach((ch, x) => {
      const c = colors[ch];
      if (!c) return;
      const [r, g, b] = hexToRgb(c);
      const i = (y * w + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }),
  );
  return img;
}

const HC = { h: KEY.hair.base, s: KEY.hair.shade };
const AC = { a: KEY.accessory.base, s: KEY.accessory.shade };

function placeholderHair(p: Project): Hairstyle[] {
  const mk = (name: string, rows: string[], offset = { x: 0, y: 0 }, replaces = true): Hairstyle => {
    const w = Math.max(...rows.map((r) => r.length));
    return { id: uid('hair_'), name, placeholder: true, images: { side: addImage(p, shapeImage(w, rows.length, rows, HC)) }, offset, replacesBaseHair: replaces };
  };
  return [
    mk('Short crop', ['.hhhhh.', 'hhhhhhh', 'hh.....'], { x: 0, y: -2 }),
    mk('Afro', ['..hhhhh..', '.hhhhhhh.', 'hhhhhhhhh', 'hhhhhhhhh', 'hhs....sh'], { x: 0, y: -3 }),
    mk('Mohawk', ['..hh..', '..hh..', '.hhhh.'], { x: 0, y: -4 }),
    mk('Long', ['.hhhhh.', 'hhhhhhh', 'hh....h', 'hh.....', 'hs.....'], { x: -1, y: -1 }),
    mk('Shaved', ['.sssss.', 's......'], { x: 0, y: -2 }),
  ];
}

function placeholderAccessories(p: Project): Accessory[] {
  const mk = (name: string, kind: Accessory['kind'], rows: string[], anchor: string, offset = { x: 0, y: 0 }, behind = false): Accessory => {
    const w = Math.max(...rows.map((r) => r.length));
    return { id: uid('acc_'), name, kind, placeholder: true, images: { side: addImage(p, shapeImage(w, rows.length, rows, AC)) }, anchor, offset, behind };
  };
  return [
    mk('Headband', 'headband', ['aaaaaaa'], 'head', { x: 0, y: -1 }),
    mk('Wristband', 'wristband', ['aa'], 'handR', { x: 0, y: -2 }),
    mk('Gloves', 'gloves', ['aa', 'as'], 'handR', { x: 0, y: 0 }),
    mk('Tall socks', 'socks', ['aaa', 'sss'], 'ground', { x: 0, y: -3 }),
  ];
}

function uniform(name: string, kind: Uniform['kind'], colors: Uniform['colors'], flag: string, flag2: string): Uniform {
  return {
    id: uid('uni_'),
    name,
    kind,
    colors: { ...colors, flag },
    number: { show: true, style: 'small', offset: { x: 0, y: 0 } },
    flags: { left: flag, right: flag, secondary: flag2, style: 'solid', offset: { x: 0, y: 0 } },
  };
}

const clampR = (v: number, max: number) => Math.max(1, Math.min(max, Math.round(v)));

/** Ratings from the game's simulation attributes (same scale ideas as the game's roster screen). */
function attrsFrom(a: { speed: number; accel: number; catching: number; pulling: number; awareness: number }, max: number, qb: boolean) {
  const r = (v: number) => clampR((v / 99) * max, max);
  const base: Record<AttrKey, number> = {
    speed: ((a.speed - 5) / 3) * 99,
    acceleration: ((a.accel - 16) / 12) * 99,
    agility: ((a.accel - 16) / 12) * 90 + 10,
    catching: a.catching * 99,
    throwing: qb ? 78 : 35,
    throwPower: qb ? 74 : 30,
    awareness: a.awareness * 99,
    flagPulling: a.pulling * 99,
    stamina: 70,
    dipping: 55,
  };
  const out = {} as Player['attrs'];
  for (const [k] of ATTRIBUTES) {
    const cur = r(base[k]);
    out[k] = { cur, max: clampR(cur + 12, max) };
  }
  return out;
}

const SKINS = ['#f1c7a1', '#e0ac7e', '#c68a5c', '#9a6440', '#6e4428'];
const HAIRS = ['#2b1d12', '#5a3a1e', '#141010', '#c49a52', '#8a3b1c'];

const POS_FOR_ROLE: Record<string, string> = { QB: 'QB', C: 'C', X: 'WR', Y: 'SLOT', Z: 'WR', R: 'R', CB1: 'CB', CB2: 'CB', S: 'S', LB: 'LB' };
const FIRST = ['Jalen', 'Theo', 'Marcus', 'Eli', 'Rafael', 'Dante', 'Oskar', 'Kofi', 'Luca', 'Andre'];

export function newPlayer(p: Project, template: Template, i: number, partial: Partial<Player> = {}): Player {
  const max = p.settings.ratingMax;
  return {
    id: uid('pl_'),
    firstName: 'New',
    lastName: 'Player',
    number: 1,
    position: 'WR',
    description: '',
    archetype: 'Balanced',
    hand: 'right',
    heightCm: 180,
    weightKg: 80,
    potential: Math.round(max * 0.75),
    attrs: attrsFrom({ speed: 6.8, accel: 22, catching: 0.6, pulling: 0.6, awareness: 0.6 }, max, false),
    templateId: template.id,
    appearance: {
      skin: SKINS[i % SKINS.length],
      hair: HAIRS[i % HAIRS.length],
      hairstyleId: null,
      accessoryIds: [],
      proportions: { height: 0, width: 0, shoulders: 0, head: 0 },
      colors: {},
    },
    overrides: {},
    portrait: { anim: 'idle', frame: 0, zoom: 2, offset: { x: 0, y: 0 }, background: 'none', bgColor: '#2c4a6e' },
    ...partial,
  };
}

/** A fresh project: placeholder base character, sample hair / accessories, both game teams and their rosters. */
export function createProject(): Project {
  const p: Project = {
    schema: SCHEMA_VERSION,
    name: 'RETRO FLAG characters',
    settings: {
      ratingMax: 99,
      keyColors: structuredClone(DEFAULT_KEY_COLORS),
      portraitSize: 32,
      autosave: true,
      events: ['ball_release', 'ball_catch', 'foot_contact', 'spin_start', 'dip_start', 'flag_pull'],
    },
    images: {},
    templates: [],
    hairstyles: [],
    accessories: [],
    uniforms: [],
    palettes: [],
    players: [],
    teams: [],
    rosters: [],
    drafts: [],
    coaches: [],
    plays: [],
  };
  const tpl = placeholderTemplate(p);
  p.templates.push(tpl);
  p.hairstyles = placeholderHair(p);
  p.accessories = placeholderAccessories(p);

  const H = TEAMS.home;
  const A = TEAMS.away;
  const hawksHome = uniform('Hawks home', 'home', { jersey: H.jersey, jersey2: H.trim, pants: H.shorts, number: '#ffffff', numberOutline: '#8f3d0f' }, H.flag, '#ffffff');
  const hawksAway = uniform('Hawks away', 'away', { jersey: '#f4f1e8', jersey2: H.jersey, pants: H.jersey, number: H.jersey, numberOutline: '#5a2a0a' }, H.flag, H.jersey);
  const cometsHome = uniform('Comets home', 'home', { jersey: A.jersey, jersey2: A.trim, pants: A.shorts, number: '#ffffff', numberOutline: A.trim }, A.flag, '#ffffff');
  p.uniforms.push(hawksHome, hawksAway, cometsHome);
  p.palettes.push(
    { id: uid('pal_'), name: 'Harbor Hawks', colors: { jersey: H.jersey, jersey2: H.trim, pants: H.shorts, flag: H.flag } },
    { id: uid('pal_'), name: 'Canyon Comets', colors: { jersey: A.jersey, jersey2: A.trim, pants: A.shorts, flag: A.flag } },
  );

  const mkTeam = (info: typeof H, uniforms: Uniform[]): Team => ({
    id: uid('team_'),
    name: info.name,
    abbr: info.abbr,
    colors: { primary: info.jersey, secondary: info.trim },
    uniformIds: uniforms.map((u) => u.id),
    activeUniformId: uniforms[0].id,
  });
  const hawks = mkTeam(H, [hawksHome, hawksAway]);
  const comets = mkTeam(A, [cometsHome]);
  // Sample game rosters for the two game sides; the players stay independent pool entries.
  const hawksRoster = newRoster(p, { name: 'Hawks game roster', teamId: hawks.id, side: 'home' });
  const cometsRoster = newRoster(p, { name: 'Comets game roster', teamId: comets.id, side: 'away' });
  p.rosters.push(hawksRoster, cometsRoster);

  let i = 0;
  for (const [team, list, qbRole] of [
    [hawksRoster, HOME_OFFENSE, 'QB'],
    [cometsRoster, AWAY_DEFENSE, ''],
  ] as const) {
    for (const e of list) {
      const pl = newPlayer(p, tpl, i, {
        firstName: FIRST[i % FIRST.length],
        lastName: e.name,
        number: e.number,
        position: POS_FOR_ROLE[e.role] ?? e.role,
        attrs: attrsFrom(e.attrs, p.settings.ratingMax, e.role === qbRole),
      });
      pl.appearance.hairstyleId = i % 3 === 0 ? null : p.hairstyles[i % p.hairstyles.length].id;
      if (i % 4 === 1) pl.appearance.accessoryIds = [p.accessories[0].id];
      p.players.push(pl);
      team.slots.push({ playerId: pl.id, starter: true, role: e.role });
      i++;
    }
    team.kitModelId = team.slots[0]?.playerId ?? null;
  }
  p.teams.push(hawks, comets);
  return p;
}

/**
 * Regenerates the layer art of a stand-in template in place (same template, animations,
 * frame ids, events, points and boxes), using the current stand-in builder.
 * Only frames the builder knows are replaced; frames you added yourself are kept.
 */
export function rebuildStandIn(p: Project, t: Template): number {
  let n = 0;
  for (const def of PLAYER_ANIMS) {
    const a = t.animations[def.name];
    if (!a || a.variantOf) continue;
    a.frames.forEach((f, i) => {
      if (i >= def.frames) return;
      const { flat } = drawStandInFrame(def.name, i, a.frameW, a.frameH, t.presentation === 'female' ? 'female' : 'male');
      f.layers = splitStandIn(p, flat);
      // Refresh the guessed hand and ball points (earlier guesses could land on the chest).
      const g = autoPoints(p, flat).points;
      for (const k of ['handL', 'handR', 'ball']) if (g[k]) f.points[k] = g[k];
      n++;
    });
  }
  t.standIn = STAND_IN_VERSION;
  return n;
}
