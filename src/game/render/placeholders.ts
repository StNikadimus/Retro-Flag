import Phaser from 'phaser';
import { TEAMS } from '../sim/teams';
import type { TeamSide } from '../sim/types';
import { PLAYER_ANIMS, PLAYER_FRAME, TEAM_KEYS, playerTextureKey } from './assetManifest';
import { POSES, drawBust, drawDive, drawFigure, shade, type FigureColors } from './figure';

/**
 * Generated stand-in art. Each placeholder uses the same texture key, frame size
 * and frame count as the real asset it stands in for, so the artist's PNG drops in
 * without code changes. This is temporary art, not the final look.
 */

/** Team colours for the stand-in figure. */
function teamColors(team: TeamSide): FigureColors {
  const T = TEAMS[team];
  return {
    skin: '#e0ac7e',
    skinShade: '#b9835a',
    hair: '#3b2a1a',
    shoe: '#1d1d1d',
    eye: '#222',
    mouth: '#9c5a3c',
    palm: '#f3d2b0',
    jersey: T.jersey,
    jerseyShade: shade(T.jersey, 0.75),
    trim: T.trim,
    shorts: T.shorts,
    ball: '#7a3f1d',
    ballLace: '#ffffff',
    heldFlag: team === 'home' ? TEAMS.away.flag : TEAMS.home.flag,
  };
}

/** Placeholder roster portrait: 32 x 32 head and upper body, shirt number on the chest. */
export function drawPlayerBust(ctx: CanvasRenderingContext2D, team: TeamSide, number: number, build: 'male' | 'female' = 'male'): void {
  drawBust(ctx, teamColors(team), number, build);
}

function makeStrip(scene: Phaser.Scene, key: string, fw: number, fh: number, frames: number, draw: (ctx: CanvasRenderingContext2D, i: number, ox: number) => void): void {
  const tex = scene.textures.createCanvas(key, fw * frames, fh)!;
  const ctx = tex.getContext();
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i < frames; i++) {
    draw(ctx, i, i * fw);
    tex.add(i, 0, i * fw, 0, fw, fh);
  }
  tex.refresh();
}

function makeImage(scene: Phaser.Scene, key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): void {
  const tex = scene.textures.createCanvas(key, w, h)!;
  const ctx = tex.getContext();
  ctx.imageSmoothingEnabled = false;
  draw(ctx);
  tex.refresh();
}

/** Creates every texture that was not provided by the artist. */
export function generatePlaceholders(scene: Phaser.Scene): void {
  const has = (k: string) => scene.textures.exists(k);
  for (const team of TEAM_KEYS) {
    for (const a of PLAYER_ANIMS) {
      const key = playerTextureKey(team, a.name);
      if (has(key)) continue;
      if (a.name === 'dive') {
        makeStrip(scene, key, a.frameWidth ?? 32, PLAYER_FRAME.height, a.frames, (ctx, i, ox) => drawDive(ctx, ox, teamColors(team), i));
        continue;
      }
      const poses = POSES[a.name];
      makeStrip(scene, key, PLAYER_FRAME.width, PLAYER_FRAME.height, a.frames, (ctx, i, ox) => drawFigure(ctx, ox, teamColors(team), poses[i % poses.length]));
    }
  }
  if (!has('ball'))
    makeStrip(scene, 'ball', 8, 8, 2, (ctx, i, ox) => {
      ctx.fillStyle = '#5a2c10';
      if (i === 0) {
        ctx.fillRect(ox + 1, 3, 6, 3);
        ctx.fillRect(ox + 2, 2, 4, 5);
        ctx.fillStyle = '#8a4a20';
        ctx.fillRect(ox + 2, 3, 4, 2);
        ctx.fillStyle = '#fff';
        ctx.fillRect(ox + 3, 4, 2, 1);
      } else {
        ctx.fillRect(ox + 2, 1, 4, 6);
        ctx.fillStyle = '#8a4a20';
        ctx.fillRect(ox + 3, 2, 2, 4);
        ctx.fillStyle = '#fff';
        ctx.fillRect(ox + 3, 3, 1, 2);
      }
    });
  const ellipse = (key: string, w: number, h: number, color: string) =>
    !has(key) &&
    makeImage(scene, key, w, h, (ctx) => {
      ctx.fillStyle = color;
      ctx.fillRect(2, 0, w - 4, h);
      ctx.fillRect(0, 1, w, h - 2);
    });
  ellipse('ball_shadow', 6, 3, 'rgba(0,0,0,0.35)');
  ellipse('player_shadow', 16, 5, 'rgba(0,0,0,0.3)');
  for (const team of TEAM_KEYS) {
    const key = `flag_${team}`;
    if (!has(key))
      makeImage(scene, key, 3, 7, (ctx) => {
        ctx.fillStyle = TEAMS[team].flag;
        ctx.fillRect(0, 0, 3, 7);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(2, 0, 1, 7);
      });
  }
  const ring = (key: string, w: number, h: number, color: string) =>
    !has(key) &&
    makeImage(scene, key, w, h, (ctx) => {
      ctx.fillStyle = color;
      // Pixel ellipse outline.
      const cx = w / 2;
      const cy = h / 2;
      for (let a = 0; a < Math.PI * 2; a += 0.05) {
        ctx.fillRect(Math.round(cx + Math.cos(a) * (cx - 1) - 0.5), Math.round(cy + Math.sin(a) * (cy - 1) - 0.5), 1, 1);
      }
    });
  ring('control_ring', 22, 9, '#ffffff');
  ring('target_ring', 20, 10, '#ffd23f');
  if (!has('aim_dot'))
    makeImage(scene, 'aim_dot', 4, 4, (ctx) => {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(0, 0, 4, 4);
      ctx.fillStyle = '#fff';
      ctx.fillRect(1, 1, 2, 2);
    });
}

/** Registers one Phaser animation per team/anim from whatever texture exists. */
export function createPlayerAnims(scene: Phaser.Scene): void {
  for (const team of TEAM_KEYS) {
    for (const a of PLAYER_ANIMS) {
      const key = playerTextureKey(team, a.name);
      if (scene.anims.exists(key)) continue;
      const frameCount = Math.max(1, scene.textures.get(key).frameTotal - 1);
      scene.anims.create({
        key,
        frames: scene.anims.generateFrameNumbers(key, { start: 0, end: frameCount - 1 }),
        frameRate: a.fps,
        repeat: a.loop ? -1 : 0,
      });
    }
  }
}
