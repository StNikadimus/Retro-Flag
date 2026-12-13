import Phaser from 'phaser';
import type { TeamSide } from '../sim/types';
import { kitLookup, recolorPixels, sheetLayout, type LibKit, type LibTeam, type TeamLibrary } from '../looks/teamLibrary';
import { PLAYER_ANIMS, PLAYER_FRAME, type PlayerAnim } from './assetManifest';
import { POSES, drawDive, drawFigure, shade, type FigureColors } from './figure';

/** Kits, teams and venue of a career match, as the renderer needs them. */
export interface MatchLooks {
  lib: TeamLibrary | null;
  home: { team: LibTeam; kit: LibKit };
  away: { team: LibTeam; kit: LibKit };
  /** Team whose stadium the match is played in. */
  venue: LibTeam;
  /** Home players who may come on during the match (e.g. the 2ND QB from the bench). */
  extraHome?: string[];
}

const base = () => import.meta.env.BASE_URL ?? './';
const images = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(path: string): Promise<HTMLImageElement | null> {
  let p = images.get(path);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = `${base()}${path}`;
    });
    images.set(path, p);
  }
  return p;
}

/** Adds one Phaser animation per anim name for a texture prefix. */
function makeAnims(scene: Phaser.Scene, prefix: string): void {
  for (const a of PLAYER_ANIMS) {
    const key = `${prefix}_${a.name}`;
    if (!scene.textures.exists(key) || scene.anims.exists(key)) continue;
    const n = Math.max(1, scene.textures.get(key).frameTotal - 1);
    scene.anims.create({ key, frames: scene.anims.generateFrameNumbers(key, { start: 0, end: n - 1 }), frameRate: a.fps, repeat: a.loop ? -1 : 0 });
  }
}

function addStrip(scene: Phaser.Scene, key: string, fw: number, frames: number, draw: (ctx: CanvasRenderingContext2D) => void): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const tex = scene.textures.createCanvas(key, Math.max(1, fw * frames), PLAYER_FRAME.height)!;
  const ctx = tex.getContext();
  ctx.imageSmoothingEnabled = false;
  draw(ctx);
  for (let i = 0; i < frames; i++) tex.add(i, 0, i * fw, 0, fw, PLAYER_FRAME.height);
  tex.refresh();
}

/**
 * A player's own look (hair, skin, accessories, build) in a kit: the exported
 * sheet recoloured. Returns the texture prefix, or null without a sheet.
 */
export function lookTextures(scene: Phaser.Scene, lib: TeamLibrary, playerId: string, kit: LibKit): Promise<string | null> {
  const look = lib.looks[playerId];
  if (!look) return Promise.resolve(null);
  const prefix = `look_${playerId}_${kit.id}`;
  if (scene.textures.exists(`${prefix}_idle`)) return Promise.resolve(prefix);
  // One build per look at a time: a second request while the sheet loads waits for the first.
  // (Building twice replaced the textures under the animations the first build had made,
  // and the next time one of them played the game loop crashed and the field went black.)
  const key = `${prefix}@${scene.sys.settings.key}`;
  let job = building.get(key);
  if (!job) {
    job = buildLook(scene, lib, look, prefix, kit).finally(() => building.delete(key));
    building.set(key, job);
  }
  return job;
}

const building = new Map<string, Promise<string | null>>();

async function buildLook(scene: Phaser.Scene, lib: TeamLibrary, look: TeamLibrary['looks'][string], prefix: string, kit: LibKit): Promise<string | null> {
  const img = await loadImage(look.sheet);
  if (!img || !scene.sys?.textures) return null;
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const c = cv.getContext('2d', { willReadFrequently: true })!;
  c.drawImage(img, 0, 0);
  const data = c.getImageData(0, 0, cv.width, cv.height);
  recolorPixels(data.data, kitLookup(lib.keyColors, kit.colors));
  c.putImageData(data, 0, 0);
  for (const row of sheetLayout()) {
    const n = look.frames[row.anim] ?? 0;
    if (!n) continue;
    addStrip(scene, `${prefix}_${row.anim}`, row.w, n, (ctx) => ctx.drawImage(cv, 0, row.y, row.w * n, PLAYER_FRAME.height, 0, 0, row.w * n, PLAYER_FRAME.height));
  }
  // Animations the sheet has no frames for fall back to the stand-in figure in the same kit.
  const stand = kitFigureTextures(scene, kit, 'home');
  for (const a of PLAYER_ANIMS)
    if (!scene.textures.exists(`${prefix}_${a.name}`)) {
      const src = scene.textures.get(`${stand}_${a.name}`).getSourceImage() as HTMLCanvasElement;
      const n = Math.max(1, scene.textures.get(`${stand}_${a.name}`).frameTotal - 1);
      addStrip(scene, `${prefix}_${a.name}`, a.frameWidth ?? PLAYER_FRAME.width, n, (ctx) => ctx.drawImage(src, 0, 0));
    }
  makeAnims(scene, prefix);
  return prefix;
}

/** Stand-in figure colours for a kit. */
export function kitFigure(kit: LibKit, flagOf = "#ffd23f"): FigureColors {
  const k = kit.colors;
  const jersey = k.jersey ?? '#888888';
  return {
    skin: '#e0ac7e',
    skinShade: '#b9835a',
    hair: '#3b2a1a',
    shoe: k.shoes ?? '#1d1d1d',
    eye: '#222',
    mouth: '#9c5a3c',
    palm: '#f3d2b0',
    jersey,
    jerseyShade: shade(jersey, 0.75),
    trim: k.jersey2 && k.jersey2 !== jersey ? k.jersey2 : (k.number ?? '#ffffff'),
    shorts: k.pants ?? '#f4f1e8',
    ball: '#7a3f1d',
    ballLace: '#ffffff',
    heldFlag: flagOf,
  };
}

/** The stand-in figure in a kit, for players without an exported look. */
export function kitFigureTextures(scene: Phaser.Scene, kit: LibKit, team: TeamSide, heldFlag = '#ffd23f'): string {
  const prefix = `kitfig_${kit.id}`;
  if (scene.textures.exists(`${prefix}_idle`)) return prefix;
  const C = kitFigure(kit, heldFlag);
  for (const a of PLAYER_ANIMS) {
    const fw = a.frameWidth ?? PLAYER_FRAME.width;
    addStrip(scene, `${prefix}_${a.name}`, fw, a.frames, (ctx) => {
      for (let i = 0; i < a.frames; i++) {
        if (a.name === 'dive') drawDive(ctx, i * fw, C, i);
        else drawFigure(ctx, i * fw, C, POSES[a.name as PlayerAnim][i % POSES[a.name as PlayerAnim].length]);
      }
    });
  }
  makeAnims(scene, prefix);
  void team;
  return prefix;
}

/** Flag texture in a kit's flag colour. */
export function kitFlagTexture(scene: Phaser.Scene, kit: LibKit): string {
  const key = `kitflag_${kit.id}`;
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, 3, 7)!;
  const ctx = tex.getContext();
  ctx.fillStyle = kit.colors.flag ?? '#ffd23f';
  ctx.fillRect(0, 0, 3, 7);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(2, 0, 1, 7);
  tex.refresh();
  return key;
}

/** Loads a team logo as a texture. Returns its key, or null without a logo. */
export async function logoTexture(scene: Phaser.Scene, team: LibTeam): Promise<string | null> {
  if (!team.logo) return null;
  const key = `logo_${team.id}`;
  if (scene.textures.exists(key)) return key;
  const img = await loadImage(team.logo);
  if (!img || !scene.sys?.textures) return null;
  if (!scene.textures.exists(key)) scene.textures.addImage(key, img);
  scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
  return key;
}
