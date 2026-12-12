/**
 * Every art asset the game can use. Drop a PNG at the listed path inside
 * `public/` and it replaces the generated placeholder automatically on the next
 * reload. No gameplay code references these files. See ASSET_GUIDE.md.
 */
import type { TeamSide } from '../sim/types';

/** World scale: pixels per yard (vertical, across the field) at camera zoom 1. */
export const PX_PER_YARD = 16;
/**
 * The field is drawn stretched along its length so a landscape phone shows the
 * full width (sideline to sideline) but only ~40 yards of length, and the camera
 * pans left / right. Sprites themselves are not stretched.
 */
export const FIELD_STRETCH_X = 1.75;
export const PX_PER_YARD_X = PX_PER_YARD * FIELD_STRETCH_X;

export const PLAYER_FRAME = { width: 24, height: 32 } as const;

/** Players (and their flags / shadows) are drawn this many times larger than the source art. */
export const PLAYER_DRAW_SCALE = 1.75;
/** Display scale for the ball. */
export const BALL_DRAW_SCALE = 1.5;

export interface AnimDef {
  name: PlayerAnim;
  frames: number;
  fps: number;
  loop: boolean;
  description: string;
  /** Frame width if different from PLAYER_FRAME.width (frame height is always 32). */
  frameWidth?: number;
}

export type PlayerAnim =
  | 'idle'
  | 'stance'
  | 'run'
  | 'run_up'
  | 'run_down'
  | 'throw'
  | 'catch'
  | 'reach'
  | 'dive'
  | 'spin'
  | 'dip'
  | 'flag_pull'
  | 'celebrate'
  | 'stumble';

export const PLAYER_ANIMS: AnimDef[] = [
  { name: 'idle', frames: 2, fps: 3, loop: true, description: 'Standing, light breathing' },
  { name: 'stance', frames: 1, fps: 1, loop: true, description: 'Set in formation before the snap' },
  { name: 'run', frames: 4, fps: 12, loop: true, description: 'Running toward the right of the screen' },
  { name: 'run_up', frames: 4, fps: 12, loop: true, description: 'Running toward the top of the screen' },
  { name: 'run_down', frames: 4, fps: 12, loop: true, description: 'Running toward the bottom of the screen' },
  { name: 'throw', frames: 3, fps: 12, loop: false, description: 'Wind up, release, follow through' },
  { name: 'reach', frames: 2, fps: 8, loop: true, description: 'Hands up, tracking the ball as it arrives' },
  { name: 'catch', frames: 3, fps: 10, loop: false, description: 'Ball hits the hands, secured, tucked away' },
  { name: 'dive', frames: 4, fps: 9, loop: false, frameWidth: 32, description: 'Launch, fully stretched in the air, land on the chest, lying on the ground' },
  { name: 'spin', frames: 6, fps: 16, loop: true, description: 'Full 360 spin move (side, front, side, back...)' },
  { name: 'dip', frames: 2, fps: 6, loop: true, description: 'Low crouched evasive run' },
  { name: 'flag_pull', frames: 3, fps: 12, loop: false, description: 'Reach, grab, hold up the flag' },
  { name: 'celebrate', frames: 4, fps: 8, loop: true, description: 'Touchdown celebration' },
  { name: 'stumble', frames: 2, fps: 8, loop: true, description: 'Missed flag pull, off balance' },
];

export const TEAM_KEYS: TeamSide[] = ['home', 'away'];

export const playerTextureKey = (team: TeamSide, anim: PlayerAnim): string => `player_${team}_${anim}`;
export const playerAssetPath = (team: TeamSide, anim: PlayerAnim): string => `assets/sprites/players/${team}/${anim}.png`;

/** Roster card portrait (head and shoulders), one per player, keyed by shirt number. */
export const PORTRAIT_SIZE = { width: 32, height: 32 };
export const portraitAssetPath = (team: TeamSide, number: number): string => `assets/sprites/portraits/${team}/${number}.png`;

export interface ImageAsset {
  key: string;
  path: string;
  /** If set, the image is a horizontal strip of frames of this size. */
  frame?: { width: number; height: number };
}

export const SPRITE_ASSETS: ImageAsset[] = [
  { key: 'ball', path: 'assets/sprites/ball.png', frame: { width: 8, height: 8 } },
  { key: 'ball_shadow', path: 'assets/sprites/ball_shadow.png' },
  { key: 'player_shadow', path: 'assets/sprites/player_shadow.png' },
  { key: 'flag_home', path: 'assets/sprites/flag_home.png' },
  { key: 'flag_away', path: 'assets/sprites/flag_away.png' },
  { key: 'control_ring', path: 'assets/sprites/fx/control_ring.png' },
  { key: 'target_ring', path: 'assets/sprites/fx/target_ring.png' },
  { key: 'aim_dot', path: 'assets/sprites/fx/aim_dot.png' },
];

export const FIELD_ASSETS: ImageAsset[] = [
  { key: 'field_grass', path: 'assets/field/grass.png' },
  { key: 'field_endzone_home', path: 'assets/field/endzone_home.png' },
  { key: 'field_endzone_away', path: 'assets/field/endzone_away.png' },
];

export function allPlayerAssets(): ImageAsset[] {
  const out: ImageAsset[] = [];
  for (const team of TEAM_KEYS) {
    for (const a of PLAYER_ANIMS) {
      out.push({
        key: playerTextureKey(team, a.name),
        path: playerAssetPath(team, a.name),
        frame: { width: a.frameWidth ?? PLAYER_FRAME.width, height: PLAYER_FRAME.height },
      });
    }
  }
  return out;
}

export function allAssets(): ImageAsset[] {
  return [...allPlayerAssets(), ...SPRITE_ASSETS, ...FIELD_ASSETS];
}
