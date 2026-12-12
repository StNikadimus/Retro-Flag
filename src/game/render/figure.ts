import type { PlayerAnim } from './assetManifest';
import { PLAYER_FRAME } from './assetManifest';

/**
 * Stand-in player figure drawing, shared by the game's placeholders and the
 * RETRO FLAG STUDIO editor. No Phaser here so the editor can import it.
 * This is temporary art, not the final look.
 */

export type ArmPose = 'down' | 'swingF' | 'swingB' | 'forward' | 'up' | 'back' | 'out' | 'windup';
export type View = 'side' | 'front' | 'back' | 'sideFlip';

export interface Pose {
  bob?: number;
  crouch?: number;
  jump?: number;
  legF?: number;
  legB?: number;
  armF?: ArmPose;
  armB?: ArmPose;
  view?: View;
  lean?: number;
  holdFlag?: boolean;
  holdBall?: boolean;
}

const run4 = (view: View): Pose[] =>
  view === 'side'
    ? [
        { legF: 3, legB: -3, armF: 'swingB', armB: 'swingF' },
        { legF: 0, legB: 0, bob: 1, armF: 'down', armB: 'down' },
        { legF: -3, legB: 3, armF: 'swingF', armB: 'swingB' },
        { legF: 0, legB: 0, bob: 1, armF: 'down', armB: 'down' },
      ]
    : [
        { view, legF: 1, legB: -1, armF: 'swingF', armB: 'swingB' },
        { view, bob: 1 },
        { view, legF: -1, legB: 1, armF: 'swingB', armB: 'swingF' },
        { view, bob: 1 },
      ];

export const POSES: Record<PlayerAnim, Pose[]> = {
  idle: [{}, { bob: 1 }],
  stance: [{ crouch: 3, legF: 2, legB: -2, armF: 'forward', lean: 1 }],
  run: run4('side'),
  run_up: run4('back'),
  run_down: run4('front'),
  throw: [
    { armF: 'windup', legF: -2, legB: 2 },
    { armF: 'up', legF: 1, legB: -1, lean: 1 },
    { armF: 'forward', legF: 3, legB: -2, lean: 2 },
  ],
  reach: [
    { armF: 'up', armB: 'up', legF: 2, legB: -2 },
    { armF: 'up', armB: 'up', legF: -2, legB: 2, bob: 1 },
  ],
  catch: [
    { armF: 'up', armB: 'up', legF: 1, legB: -1 },
    { armF: 'forward', armB: 'forward', holdBall: true },
    { armF: 'down', armB: 'swingF', holdBall: true, legF: 2, legB: -2 },
  ],
  dive: [],
  spin: [
    { view: 'side', armF: 'out', armB: 'out', legF: 2, legB: -2 },
    { view: 'front', armF: 'out', armB: 'out' },
    { view: 'sideFlip', armF: 'out', armB: 'out', legF: 2, legB: -2 },
    { view: 'back', armF: 'out', armB: 'out' },
    { view: 'side', armF: 'out', armB: 'out', legF: -2, legB: 2 },
    { view: 'front', armF: 'out', armB: 'out' },
  ],
  dip: [
    { crouch: 6, lean: 2, legF: 4, legB: -4, armF: 'back', armB: 'forward' },
    { crouch: 6, lean: 2, legF: 3, legB: -3, armF: 'back', armB: 'forward', bob: 1 },
  ],
  flag_pull: [
    { armF: 'forward', lean: 2, legF: 3, legB: -2 },
    { armF: 'forward', lean: 3, crouch: 2, legF: 4, legB: -3 },
    { armF: 'up', holdFlag: true },
  ],
  celebrate: [
    { armF: 'up', armB: 'up' },
    { armF: 'up', armB: 'up', jump: 3 },
    { armF: 'out', armB: 'up' },
    { armF: 'up', armB: 'out', jump: 3 },
  ],
  stumble: [
    { lean: 3, armF: 'out', armB: 'out', legF: 3, legB: -1 },
    { lean: 4, armF: 'forward', armB: 'out', legF: 2, legB: 0, bob: 1 },
  ],
};

/** Every colour the stand-in figure uses. The game passes team colours; the studio passes its palette key colours. */
export interface FigureColors {
  skin: string;
  skinShade: string;
  hair: string;
  shoe: string;
  eye: string;
  mouth: string;
  palm: string;
  jersey: string;
  jerseyShade: string;
  trim: string;
  shorts: string;
  ball: string;
  ballLace: string;
  heldFlag: string;
}

export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f);
  const g = Math.round(((n >> 8) & 255) * f);
  const b = Math.round((n & 255) * f);
  return `rgb(${r},${g},${b})`;
}

/** 3 x 5 pixel digits for shirt numbers. */
export const DIGITS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '011', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
};

/** Placeholder roster portrait: 32 x 32 head and upper body, shirt number on the chest. */
export function drawBust(ctx: CanvasRenderingContext2D, C: FigureColors, number: number, build: 'male' | 'female' = 'male'): void {
  const T = C;
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  ctx.clearRect(0, 0, 32, 32);
  // Jersey: shoulders and chest.
  rect(7, 18, 18, 2, T.jersey);
  rect(3, 20, 26, 12, T.jersey);
  rect(3, 20, 3, 12, T.trim); // sleeves
  rect(26, 20, 3, 12, T.trim);
  rect(4, 20, 1, 12, T.jersey);
  rect(27, 20, 1, 12, T.jersey);
  // Neck and collar.
  rect(13, 15, 6, 4, T.skinShade);
  rect(12, 18, 8, 1, T.trim);
  rect(13, 19, 6, 1, T.trim);
  // Head.
  rect(10, 4, 12, 12, T.skin);
  rect(9, 8, 1, 4, T.skinShade); // ears
  rect(22, 8, 1, 4, T.skinShade);
  rect(10, 2, 12, 4, T.hair);
  rect(10, 6, 1, 3, T.hair);
  rect(21, 6, 1, 3, T.hair);
  rect(12, 8, 2, 1, T.hair); // brows
  rect(18, 8, 2, 1, T.hair);
  rect(12, 10, 2, 2, T.eye); // eyes
  rect(18, 10, 2, 2, T.eye);
  rect(15, 12, 2, 1, T.skinShade);
  rect(14, 14, 4, 1, T.mouth);
  if (build === 'female') {
    // Female placeholder: long hair down both sides and lashes.
    rect(8, 4, 2, 13, T.hair);
    rect(22, 4, 2, 13, T.hair);
    rect(11, 9, 1, 1, T.eye);
    rect(20, 9, 1, 1, T.eye);
  }
  // Shirt number, 2x scale, centred on the chest.
  const text = String(number);
  const w = text.length * 6 + (text.length - 1) * 2;
  let x = 16 - Math.floor(w / 2);
  for (const ch of text) {
    const rows = DIGITS[ch];
    rows.forEach((row, ry) =>
      [...row].forEach((bit, rx) => {
        if (bit === '1') rect(x + rx * 2, 21 + ry * 2, 2, 2, T.trim);
      }),
    );
    x += 8;
  }
}

/** `build` 'female' draws the female placeholder (ponytail, longer hair); the default is unchanged. */
export function drawFigure(ctx: CanvasRenderingContext2D, ox: number, C: FigureColors, pose: Pose, build: 'male' | 'female' = 'male'): void {
  const T = C;
  const view = pose.view ?? 'side';
  const flip = view === 'sideFlip';
  const side = view === 'side' || flip;
  const W = PLAYER_FRAME.width;
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    const rx = flip ? ox + W - x - w : ox + x;
    ctx.fillRect(Math.round(rx), Math.round(y), w, h);
  };
  const c = pose.crouch ?? 0;
  const j = pose.jump ?? 0;
  const bob = pose.bob ?? 0;
  const lean = side ? (pose.lean ?? 0) : 0;
  const ground = 31 - j;
  const legTop = 21 + Math.floor(c / 2) + bob - j;
  const torsoTop = legTop - 12 + Math.floor(c / 2);
  const headTop = torsoTop - 7;

  // Legs (back leg darker).
  const leg = (off: number, color: string) => {
    const x = 11 + off;
    const h = ground - legTop - 1;
    rect(x, legTop, 3, h, color);
    rect(side ? x : x - 0, ground - 1, side ? 4 : 3, 2, T.shoe);
  };
  if (side) {
    leg(pose.legB ?? 0, T.skinShade);
    leg(pose.legF ?? 0, T.skin);
  } else {
    leg(-2 + (pose.legB ?? 0), T.skin);
    leg(2 + (pose.legF ?? 0), T.skin);
  }

  // Arms.
  const arm = (p: ArmPose, front: boolean) => {
    const color = front ? T.skin : T.skinShade;
    const sleeve = front ? T.jersey : T.jerseyShade;
    const sx = (side ? 11 : front ? 16 : 6) + lean;
    const sy = torsoTop + 1;
    switch (p) {
      case 'down':
        rect(sx, sy, 3, 3, sleeve);
        rect(sx, sy + 3, 2, 5, color);
        break;
      case 'swingF':
        rect(sx + 1, sy, 3, 3, sleeve);
        rect(sx + 3, sy + 3, 2, 4, color);
        break;
      case 'swingB':
        rect(sx - 1, sy, 3, 3, sleeve);
        rect(sx - 2, sy + 3, 2, 4, color);
        break;
      case 'forward':
        rect(sx, sy, 3, 3, sleeve);
        rect(sx + 3, sy + 1, 6, 2, color);
        break;
      case 'back':
        rect(sx - 1, sy, 3, 3, sleeve);
        rect(sx - 6, sy + 2, 5, 2, color);
        break;
      case 'up': {
        // Hands raised in front of the face (side view) or beside the head (front/back view).
        rect(sx, sy, 3, 3, sleeve);
        const hx = side ? sx + (front ? 5 : 7) : sx + (front ? 1 : -1);
        rect(side ? sx + 2 : hx, sy - 1, side ? hx - sx - 1 : 2, 2, color);
        rect(hx, sy - (front ? 9 : 8), 2, front ? 9 : 8, color);
        rect(hx, sy - (front ? 10 : 9), 2, 1, T.palm);
        break;
      }
      case 'windup':
        rect(sx - 1, sy - 1, 3, 3, sleeve);
        rect(sx - 4, sy - 6, 2, 6, color);
        break;
      case 'out':
        rect(front ? sx + 2 : sx - 4, sy, 4, 2, sleeve);
        rect(front ? sx + 6 : sx - 7, sy, 3, 2, color);
        break;
    }
  };
  if (side) arm(pose.armB ?? 'down', false);
  else {
    arm(pose.armB ?? 'down', false);
    arm(pose.armF ?? 'down', true);
  }

  // Shorts and torso.
  rect(8 + Math.floor(lean / 2), legTop - 3, 8, 4, T.shorts);
  rect(8 + lean, torsoTop, 8, 9, T.jersey);
  rect(8 + lean, torsoTop, 8, 1, T.trim);
  if (view === 'front') rect(11, torsoTop + 3, 2, 3, T.trim);
  if (view === 'back') rect(10, torsoTop + 2, 4, 4, T.trim);
  if (side) rect(13 + lean, torsoTop + 3, 2, 3, T.trim);

  // Head.
  const hx = 9 + lean + (side ? 1 : 0);
  rect(hx, headTop, 6, 6, T.skin);
  rect(hx, headTop, 6, 2, T.hair);
  if (side) {
    rect(hx, headTop, 2, 4, T.hair);
    rect(hx + 4, headTop + 3, 1, 1, T.eye);
  } else if (view === 'front') {
    rect(hx + 1, headTop + 3, 1, 1, T.eye);
    rect(hx + 4, headTop + 3, 1, 1, T.eye);
  } else {
    rect(hx, headTop, 6, 5, T.hair);
  }
  if (build === 'female') {
    if (side) {
      rect(hx - 1, headTop + 1, 1, 2, T.hair); // ponytail behind the head
      rect(hx - 2, headTop + 2, 1, 4, T.hair);
    } else if (view === 'front') {
      rect(hx - 1, headTop + 1, 1, 5, T.hair); // hair down both sides
      rect(hx + 6, headTop + 1, 1, 5, T.hair);
    } else {
      rect(hx + 2, headTop + 5, 2, 3, T.hair); // ponytail down the back
    }
  }

  if (side) arm(pose.armF ?? 'down', true);
  if (pose.holdBall) {
    rect(18 + lean, torsoTop + 1, 4, 3, T.ball);
    rect(19 + lean, torsoTop + 2, 2, 1, T.ballLace);
  }
  if (pose.holdFlag) {
    rect(13 + lean, headTop - 6, 3, 6, T.heldFlag);
  }
}

/** Diving body, drawn horizontally in a 32 x 32 frame (head to the right). */
export function drawDive(ctx: CanvasRenderingContext2D, ox: number, C: FigureColors, frame: number, build: 'male' | 'female' = 'male'): void {
  const T = C;
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(ox + x, y, w, h);
  };
  if (frame === 0) {
    // Launch: leaning hard forward, back leg pushing off.
    rect(6, 24, 3, 7, T.skinShade);
    rect(4, 30, 4, 2, T.shoe);
    rect(10, 20, 6, 4, T.shorts);
    rect(14, 13, 8, 8, T.jersey);
    rect(14, 13, 8, 1, T.trim);
    rect(21, 8, 6, 6, T.skin);
    rect(21, 8, 6, 2, T.hair);
    if (build === 'female') rect(19, 9, 2, 3, T.hair);
    rect(25, 11, 1, 1, T.eye);
    rect(22, 14, 8, 2, T.skin);
    rect(12, 23, 3, 6, T.skin);
    rect(12, 29, 4, 2, T.shoe);
    return;
  }
  // Airborne (1), landing (2), lying on the ground (3).
  const y = frame === 1 ? 17 : frame === 2 ? 23 : 25;
  rect(1, y + 2, 9, 3, T.skin);
  rect(0, y + 1, 2, 4, T.shoe);
  rect(9, y + 1, 4, 5, T.shorts);
  rect(13, y, 10, 6, T.jersey);
  rect(13, y, 10, 1, T.trim);
  rect(16, y + 2, 3, 2, T.trim);
  rect(23, y - 1, 6, 6, T.skin);
  rect(23, y - 1, 2, 6, T.hair);
  if (build === 'female') rect(21, y, 2, 3, T.hair);
  rect(27, y + 2, 1, 1, T.eye);
  rect(25, y + 5, 7, 2, T.skin);
  if (frame === 3) rect(0, 31, 32, 1, 'rgba(0,0,0,0.25)');
}
