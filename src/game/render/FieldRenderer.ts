import Phaser from 'phaser';
import type { LibStadium, LibTeam } from '../looks/teamLibrary';
import type { Field } from '../sim/field';
import { TEAMS } from '../sim/teams';
import { PX_PER_YARD as PY, PX_PER_YARD_X as PX } from './assetManifest';

export const PIXEL_FONT = '"Press Start 2P", monospace';

/** Where a career match is played: the home team's stadium settings and logo. */
export interface Venue {
  /** Team whose stadium this is. */
  team: LibTeam;
  /** Teams on the left (home) and right (away) end zones. */
  home: LibTeam;
  away: LibTeam;
  /** Loaded logo texture of the venue team, if any. */
  logoKey: string | null;
}

const hex = (c: string) => Phaser.Display.Color.HexStringToColor(c).color;

const SKY: Record<LibStadium['sky'], [string, string]> = { night: ['#0b1020', '#18233d'], dusk: ['#2b1d3d', '#c0603a'], day: ['#5aa9e6', '#b8def5'] };
const CROWD: Record<LibStadium['crowd'], number> = { empty: 0.04, some: 0.4, packed: 0.88 };

/** Height of the stands strip above the top sideline (world px). */
const STAND_H = 5 * PY;

/**
 * Draws the static field: stands, grass, end zones, yard lines, hash marks,
 * numbers, no-run zone markers and the midfield logo. Uses artist textures
 * (field_grass, field_endzone_*) when present, then the venue's stadium settings.
 * Returns everything it created so the field can be redrawn for another venue.
 */
export function drawField(scene: Phaser.Scene, field: Field, venue: Venue | null = null): Phaser.GameObjects.GameObject[] {
  const objs: Phaser.GameObjects.GameObject[] = [];
  const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => (objs.push(o), o);
  const L = field.length * PX;
  const W = field.width * PY;
  const margin = 6 * PX;
  const st = venue?.team.stadium ?? null;
  const g = keep(scene.add.graphics().setDepth(-100));

  // Surroundings: a darker apron of grass around the field.
  g.fillStyle(0x2c6a2a).fillRect(-margin, -margin, L + margin * 2, W + margin * 2);
  drawStands(scene, keep, L, margin, venue ?? exhibitionVenue(), st);

  if (scene.textures.exists('field_grass')) {
    keep(scene.add.tileSprite(0, 0, L, W, 'field_grass').setOrigin(0).setDepth(-99));
  } else {
    const f1 = st ? hex(st.field) : 0x3d8c38;
    const f2 = st ? hex(st.field2) : 0x45973f;
    const pattern = st?.pattern ?? 'stripes';
    for (let x = 0; x < field.length; x += 5) {
      const band = x / 5;
      if (pattern === 'checks') {
        for (let y = 0; y < field.width; y += 5) g.fillStyle((band + y / 5) % 2 === 0 ? f1 : f2).fillRect(x * PX, y * PY, 5 * PX, Math.min(5, field.width - y) * PY);
      } else g.fillStyle(pattern === 'plain' || band % 2 === 0 ? f1 : f2).fillRect(x * PX, 0, 5 * PX, W);
    }
  }

  // End zones.
  const ez = field.endZone * PX;
  const endzones: [number, string, string][] = [
    [0, 'field_endzone_home', st?.endzone ?? venue?.home.colors.primary ?? TEAMS.home.jersey],
    [L - ez, 'field_endzone_away', st?.endzone ?? venue?.away.colors.primary ?? TEAMS.away.jersey],
  ];
  for (const [x, key, color] of endzones) {
    if (scene.textures.exists(key)) {
      keep(scene.add.image(x, 0, key).setOrigin(0).setDisplaySize(ez, W).setDepth(-98));
    } else {
      const c = Phaser.Display.Color.HexStringToColor(color);
      const f = st ? 0.85 : 0.55;
      g.fillStyle(Phaser.Display.Color.GetColor(c.red * f, c.green * f, c.blue * f), 0.9).fillRect(x, 0, ez, W);
    }
  }

  // Midfield logo (under the lines).
  if (venue && (st ? st.midfieldLogo : !!venue.logoKey)) drawMidLogo(scene, keep, field, venue);

  const lines = keep(scene.add.graphics().setDepth(-90));
  const white = st ? hex(st.lines) : 0xf4f4ec;

  // Yard lines every 5 yards, hash marks every yard.
  for (let y = field.endZone; y <= field.length - field.endZone; y++) {
    const x = y * PX;
    const fromGoal = y - field.endZone;
    if (fromGoal % 5 === 0) {
      const major = fromGoal === 0 || fromGoal === field.playLength || fromGoal === field.playLength / 2;
      lines.fillStyle(white, major ? 1 : 0.75).fillRect(x - (major ? 2 : 1), 0, major ? 4 : 2, W);
    } else {
      lines.fillStyle(white, 0.55);
      lines.fillRect(x - 1, 2, 2, 6);
      lines.fillRect(x - 1, W - 8, 2, 6);
      lines.fillRect(x - 1, W / 2 - 3, 2, 6);
    }
  }

  // No-run zone markers (dashed lines 5 yards before midfield and each goal line).
  const nrz = [field.midfield - field.noRunDepth, field.midfield + field.noRunDepth, field.endZone + field.noRunDepth, field.length - field.endZone - field.noRunDepth];
  for (const yd of nrz) {
    for (let y = 0; y < W; y += 16) lines.fillStyle(0xffd23f, 0.55).fillRect(yd * PX - 1, y + 4, 2, 8);
  }

  // Sidelines and end lines.
  lines.lineStyle(4, white, 1).strokeRect(-2, -2, L + 4, W + 4);

  // Yard numbers (distance to the nearest goal line).
  const numColor = st?.lines ?? '#f4f4ec';
  const style = { fontFamily: PIXEL_FONT, fontSize: '16px', color: numColor };
  const label = (x: number, text: string) => {
    keep(scene.add.text(x, 2.5 * PY, text, style).setOrigin(0.5).setAlpha(0.7).setDepth(-89));
    keep(scene.add.text(x, W - 2.5 * PY, text, style).setOrigin(0.5).setAlpha(0.7).setDepth(-89).setAngle(180));
  };
  for (let fromGoal = 10; fromGoal < field.playLength; fromGoal += 10) {
    label((field.endZone + fromGoal) * PX, fromGoal === field.playLength / 2 ? 'MID' : String(Math.min(fromGoal, field.playLength - fromGoal)));
  }
  if (field.playLength % 10 !== 0) label(field.midfield * PX, 'MID');

  // End zone names.
  const ezStyle = { fontFamily: PIXEL_FONT, fontSize: '24px', color: '#ffffff' };
  const ezText = (t: LibTeam | undefined, fallback: string): string => {
    if (!st) return t?.abbr ?? fallback;
    const v = venue!.team;
    return st.endzoneText === 'name' ? (v.shortName || v.name).toUpperCase() : st.endzoneText === 'abbr' ? v.abbr.toUpperCase() : '';
  };
  const ends: [number, number, string, string][] = [
    [ez / 2, -90, 'field_endzone_home', ezText(venue?.home, TEAMS.home.abbr)],
    [L - ez / 2, 90, 'field_endzone_away', ezText(venue?.away, TEAMS.away.abbr)],
  ];
  for (const [x, angle, key, text] of ends) {
    if (scene.textures.exists(key) || !text) continue;
    const t = keep(scene.add.text(x, W / 2, text, ezStyle).setOrigin(0.5).setAngle(angle).setAlpha(st ? 0.85 : 0.6).setDepth(-89));
    // Long names shrink to fit the end zone's length.
    if (t.width > W - 24) t.setScale((W - 24) / t.width);
  }
  return objs;
}

/** Exhibition games: the built-in home team's stands with a good crowd. */
function exhibitionVenue(): Venue {
  const T = TEAMS.home;
  const team: LibTeam = { id: 'exhibition', name: T.name, shortName: null, abbr: T.abbr, colors: { primary: T.jersey, secondary: T.trim }, logo: null, stadium: null, kits: [], activeKit: null };
  return { team, home: team, away: team, logoKey: null };
}

/** Stands, crowd, ad boards and sky above the top sideline. */
function drawStands(scene: Phaser.Scene, keep: <T extends Phaser.GameObjects.GameObject>(o: T) => T, L: number, margin: number, venue: Venue, st: LibStadium | null): void {
  const key = `stands_${venue.team.id}_${Math.round(L)}`;
  const w = Math.ceil(L + margin * 2);
  const h = STAND_H;
  if (!scene.textures.exists(key)) {
    const tex = scene.textures.createCanvas(key, w, h)!;
    const c = tex.getContext();
    c.imageSmoothingEnabled = false;
    const [s0, s1] = SKY[st?.sky ?? 'night'];
    const grad = c.createLinearGradient(0, 0, 0, h * 0.3);
    grad.addColorStop(0, s0);
    grad.addColorStop(1, s1);
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h * 0.3);
    // Stand rows.
    const top = Math.round(h * 0.22);
    const boards = h - 22;
    for (let y = top; y < boards; y += 4) {
      c.fillStyle = (y / 4) % 2 ? '#2a2f3a' : '#232833';
      c.fillRect(0, y, w, 4);
    }
    // Crowd: two-pixel heads over shirts in the venue colours.
    const t = venue.team.colors;
    const shirts = [t.primary, t.primary, t.secondary, t.accent || '#ffffff', '#c9c2b0', '#7a8597', '#a34b3b'];
    const skins = ['#e0ac7e', '#c68a5e', '#8d5a3b', '#f1c7a1'];
    const density = CROWD[st?.crowd ?? 'some'];
    let seed = 7;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    for (let y = top + 1; y < boards - 4; y += 4)
      for (let x = 1; x < w - 3; x += 4)
        if (rnd() < density) {
          c.fillStyle = shirts[Math.floor(rnd() * shirts.length)];
          c.fillRect(x, y + 2, 3, 2);
          c.fillStyle = skins[Math.floor(rnd() * skins.length)];
          c.fillRect(x + 1, y, 2, 2);
        }
    // Ad boards along the sideline, in team colours.
    c.fillStyle = '#111317';
    c.fillRect(0, boards, w, 14);
    for (let x = 0; x < w; x += 140) {
      c.fillStyle = x % 280 ? t.secondary : t.primary;
      c.fillRect(x + 2, boards + 2, 136, 10);
    }
    // Floodlights for night and dusk games.
    if ((st?.sky ?? 'night') !== 'day')
      for (let x = 60; x < w; x += 320) {
        c.fillStyle = '#4a4f5a';
        c.fillRect(x + 6, 6, 2, top - 6);
        c.fillStyle = '#fff6d0';
        c.fillRect(x, 2, 14, 5);
      }
    tex.refresh();
  }
  keep(scene.add.image(-margin, -h - 8, key).setOrigin(0).setDepth(-99.5));
  // Board labels: the venue name, repeated.
  const name = (st?.name || venue.team.name).toUpperCase();
  const style = { fontFamily: PIXEL_FONT, fontSize: '8px', color: '#ffffff' };
  for (let x = 0; x < w; x += 280) keep(scene.add.text(-margin + x + 70, -8 - 22 + 7, name, style).setOrigin(0.5).setDepth(-99.4).setScale(Math.min(1, 128 / Math.max(1, name.length * 8))));
  // Sideline track between the boards and the field.
  keep(scene.add.graphics().setDepth(-99.5)).fillStyle(0x24562a).fillRect(-margin, -8, w, 8);
}

function drawMidLogo(scene: Phaser.Scene, keep: <T extends Phaser.GameObjects.GameObject>(o: T) => T, field: Field, venue: Venue): void {
  const cx = field.midfield * PX;
  const cy = (field.width * PY) / 2;
  const size = 7 * PY;
  if (venue.logoKey && scene.textures.exists(venue.logoKey)) {
    const img = keep(scene.add.image(cx, cy, venue.logoKey).setDepth(-95).setAlpha(0.92));
    const k = Math.min(size / img.width, size / img.height);
    img.setScale(k);
    return;
  }
  // No logo image: a badge from the team colours and abbreviation.
  const t = venue.team;
  const g = keep(scene.add.graphics().setDepth(-95));
  g.fillStyle(hex(t.colors.primary), 0.92).fillCircle(cx, cy, size / 2);
  g.lineStyle(6, hex(t.colors.secondary), 0.92).strokeCircle(cx, cy, size / 2);
  keep(scene.add.text(cx, cy, t.abbr.slice(0, 4), { fontFamily: PIXEL_FONT, fontSize: '22px', color: t.colors.secondary }).setOrigin(0.5).setDepth(-94.5));
}
