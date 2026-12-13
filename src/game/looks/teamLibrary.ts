import { PLAYER_ANIMS, PLAYER_FRAME, type PlayerAnim } from '../render/assetManifest';

/**
 * Team Library: what RETRO FLAG STUDIO exports for teams and player looks
 * (assets/data/team_library.json). Shared by the studio exporter and the game,
 * so both agree on the format. No Phaser or DOM here.
 *
 * Player looks: each player's sprite sheet keeps the kit painted in the studio's
 * key colours (jersey, pants, number, flag...), with skin, hair, hairstyle,
 * accessories and build already applied. The game swaps the key colours for the
 * kit picked before the match, so any player can wear any team's kit.
 */

export type KitSlot = 'jersey' | 'jersey2' | 'number' | 'numberOutline' | 'pants' | 'pants2' | 'socks' | 'shoes' | 'accessory' | 'flag';
export const KIT_SLOTS: KitSlot[] = ['jersey', 'jersey2', 'number', 'numberOutline', 'pants', 'pants2', 'socks', 'shoes', 'accessory', 'flag'];

export interface LibKit {
  id: string;
  name: string;
  kind: 'home' | 'away' | 'alternate' | 'custom';
  /** Final colour per kit slot (empty slots already follow their related slot). */
  colors: Partial<Record<KitSlot, string>>;
}

export interface LibStadium {
  name: string;
  pattern: 'stripes' | 'checks' | 'plain';
  field: string;
  field2: string;
  lines: string;
  endzone: string;
  endzoneText: 'name' | 'abbr' | 'none';
  midfieldLogo: boolean;
  crowd: 'empty' | 'some' | 'packed';
  sky: 'night' | 'dusk' | 'day';
}

export interface LibTeam {
  id: string;
  name: string;
  shortName: string | null;
  abbr: string;
  colors: { primary: string; secondary: string; accent?: string };
  /** Path of the team's logo PNG, or null (a badge is drawn from the colours). */
  logo: string | null;
  stadium: LibStadium | null;
  kits: LibKit[];
  /** Kit id the team wears by default. */
  activeKit: string | null;
}

export interface LibLook {
  /** Sprite sheet: one row per animation in PLAYER_ANIMS order, 32 px tall. */
  sheet: string;
  /** Frames in each row. */
  frames: Partial<Record<PlayerAnim, number>>;
}

export interface TeamLibrary {
  format: 'retro-flag-team-library';
  version: 1;
  keyColors: Record<string, { base: string; shade: string }>;
  teams: LibTeam[];
  looks: Record<string, LibLook>;
}

export const TEAM_LIBRARY_PATH = 'assets/data/team_library.json';
export const lookSheetPath = (playerId: string) => `assets/sprites/players/pool/${playerId}.png`;
export const teamLogoPath = (teamId: string) => `assets/sprites/logos/${teamId}.png`;

/** Cell width and row offset of each animation in a look sheet. */
export function sheetLayout(): { anim: PlayerAnim; y: number; w: number }[] {
  return PLAYER_ANIMS.map((a, i) => ({ anim: a.name, y: i * PLAYER_FRAME.height, w: a.frameWidth ?? PLAYER_FRAME.width }));
}

/* ---------- colours ---------- */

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

const rgbKey = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;

/** Key colour -> kit colour, for base and shade of every kit slot (same rule as the studio). */
export function kitLookup(keyColors: TeamLibrary['keyColors'], kit: LibKit['colors']): Map<number, [number, number, number]> {
  const map = new Map<number, [number, number, number]>();
  for (const slot of KIT_SLOTS) {
    const key = keyColors[slot];
    const want = kit[slot];
    if (!key || !want) continue;
    const [br, bg, bb] = hexToRgb(key.base);
    const [sr, sg, sb] = hexToRgb(key.shade);
    map.set(rgbKey(br, bg, bb), hexToRgb(want));
    const ratio = (sr + sg + sb) / Math.max(1, br + bg + bb);
    map.set(rgbKey(sr, sg, sb), hexToRgb(darken(want, Math.min(1, Math.max(0.35, ratio)))));
  }
  return map;
}

/** Recolours RGBA pixels in place. */
export function recolorPixels(d: Uint8ClampedArray, lookup: Map<number, [number, number, number]>): void {
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const to = lookup.get(rgbKey(d[i], d[i + 1], d[i + 2]));
    if (to) {
      d[i] = to[0];
      d[i + 1] = to[1];
      d[i + 2] = to[2];
    }
  }
}

/* ---------- kits for teams without studio kits ---------- */

const FALLBACK_COLORS: [string, string][] = [
  ['#1f6fd1', '#f4f4f0'],
  ['#c8102e', '#f4f4f0'],
  ['#1f8a3b', '#ffd23f'],
  ['#6b2fa0', '#f4f4f0'],
  ['#0d2b4a', '#f47b20'],
  ['#8a8f98', '#1a1a1a'],
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Home and away kits built from two team colours. */
export function kitsFromColors(id: string, primary: string, secondary: string): LibKit[] {
  return [
    { id: `${id}_home`, name: 'Home', kind: 'home', colors: { jersey: primary, jersey2: primary, number: secondary, numberOutline: darken(primary, 0.55), pants: secondary, pants2: primary, socks: primary, accessory: secondary, flag: secondary } },
    { id: `${id}_away`, name: 'Away', kind: 'away', colors: { jersey: secondary, jersey2: secondary, number: primary, numberOutline: darken(primary, 0.55), pants: primary, pants2: secondary, socks: secondary, accessory: primary, flag: primary } },
  ];
}

/** A team the library does not know (e.g. the intro league): colours picked from its name. */
export function fallbackTeam(name: string, abbr: string, primary?: string): LibTeam {
  const [p, s] = FALLBACK_COLORS[hash(name) % FALLBACK_COLORS.length];
  const prim = primary ?? p;
  const sec = primary ? (lum(primary) > 0.6 ? '#1a1a1a' : '#f4f4f0') : s;
  const id = `auto_${hash(name).toString(36)}`;
  const kits = kitsFromColors(id, prim, sec);
  return { id, name, shortName: null, abbr, colors: { primary: prim, secondary: sec }, logo: null, stadium: null, kits, activeKit: kits[0].id };
}

function lum(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** How alike two kits look (0 same, ~1.7 opposite), from jersey and pants colours. */
export function kitDistance(a: LibKit, b: LibKit): number {
  const d = (x?: string, y?: string) => {
    if (!x || !y) return 0.5;
    const [r1, g1, b1] = hexToRgb(x);
    const [r2, g2, b2] = hexToRgb(y);
    return Math.hypot(r1 - r2, g1 - g2, b1 - b2) / 441;
  };
  return d(a.colors.jersey, b.colors.jersey) * 1.5 + d(a.colors.pants, b.colors.pants) * 0.5;
}

/** The kit for each side: the home side's choice, and the away kit that stands out most from it. */
export function pickKits(home: LibTeam, away: LibTeam, homeKitId?: string | null): { home: LibKit; away: LibKit } {
  const h = home.kits.find((k) => k.id === homeKitId) ?? home.kits.find((k) => k.id === home.activeKit) ?? home.kits[0];
  const order = [...away.kits].sort((x, y) => Number(y.kind === 'away') - Number(x.kind === 'away'));
  const a = order.find((k) => kitDistance(k, h) > 0.45) ?? [...away.kits].sort((x, y) => kitDistance(y, h) - kitDistance(x, h))[0];
  return { home: h, away: a };
}

/* ---------- loading ---------- */

let loading: Promise<TeamLibrary | null> | null = null;

/** Loads the Team Library once. Null when it has not been exported yet. */
export function loadTeamLibrary(base = ''): Promise<TeamLibrary | null> {
  if (!loading)
    loading = fetch(`${base}${TEAM_LIBRARY_PATH}`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && j.format === 'retro-flag-team-library' ? (j as TeamLibrary) : null))
      .catch(() => null);
  return loading;
}

/** The library team with this name, or a stand-in built from its name. */
export function teamByName(lib: TeamLibrary | null, name: string, abbr: string, color?: string): LibTeam {
  const k = name.trim().toLowerCase();
  return lib?.teams.find((t) => t.name.trim().toLowerCase() === k) ?? fallbackTeam(name, abbr, color);
}
