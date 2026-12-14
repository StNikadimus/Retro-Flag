import type { Vec2, Vec3 } from './math';

export type TeamSide = 'home' | 'away';
export type OffenseRole = 'QB' | 'C' | 'X' | 'Y' | 'Z';
export type DefenseRole = 'R' | 'CB1' | 'CB2' | 'LB' | 'S';
export type Role = OffenseRole | DefenseRole;

/** Timed actions. Animation choice is derived from these plus velocity by the renderer. */
export type PlayerAction = 'none' | 'snap' | 'throw' | 'catch' | 'dive' | 'spin' | 'flag_pull' | 'celebrate' | 'stumble' | 'handoff';

export interface Attributes {
  /** Top speed, yards per second. */
  speed: number;
  /** Acceleration, yards per second squared. */
  accel: number;
  /** 0..1 */
  catching: number;
  /** 0..1 */
  pulling: number;
  /** 0..1, reaction time on defense. */
  awareness: number;
  /**
   * Optional career attributes, 0..1. When missing the game behaves exactly as
   * before (factor 1), so the built-in exhibition roster is unchanged.
   */
  /** Lateral quickness and spin-move recovery. */
  agility?: number;
  /** Throw scatter: 1 = always on target. */
  throwAccuracy?: number;
  /** Longest throw. */
  throwPower?: number;
  /** How slowly dipping drains energy. */
  stamina?: number;
  /** How well a dip protects the flags. */
  dipSkill?: number;
  /** Tiredness carried in from earlier plays, 0..1 (already applied to speed and agility). */
  fatigue?: number;
}

export interface RouteInstance {
  name: string;
  waypoints: Vec2[];
  index: number;
  /** continue: keep running; sit: settle in space; screen: stand between a defender and the ball. */
  after: 'continue' | 'sit' | 'screen';
  lastDir: Vec2;
}

export type Assignment =
  | { kind: 'rush' }
  | { kind: 'man'; targetId: number }
  | { kind: 'zone'; anchor: Vec2; halfWidth: number; deep: boolean };

export interface Player {
  id: number;
  /** Yards run this play (for fatigue). */
  distRun?: number;
  team: TeamSide;
  role: Role;
  number: number;
  /** Player Library id whose look the renderer draws (career only). */
  look?: string;
  name: string;
  pos: Vec2;
  vel: Vec2;
  facing: 1 | -1;
  attrs: Attributes;
  hasFlags: boolean;
  action: PlayerAction;
  actionTimer: number;
  spinTimer: number;
  spinCooldown: number;
  dipping: boolean;
  stumbleTimer: number;
  pullCooldown: number;
  /** Seconds left in a dive (air time, then time lying on the ground). */
  diveTimer: number;
  diveVel: Vec2;
  /** Lateral (y) position the user-controlled player is steering toward. */
  lateralTarget: number;
  /** Pre-snap alignment spot. */
  alignment: Vec2;
  route: RouteInstance | null;
  assignment: Assignment | null;
  /** Lagged copy of the man-coverage target's position (simulates reaction time). */
  lagPos: Vec2;
  breakOnBall: boolean;
  reactTimer: number;
}

export type BallState = 'held' | 'snap' | 'air' | 'loose';

export interface Ball {
  state: BallState;
  holderId: number | null;
  pos: Vec3;
  vel: Vec3;
  /** Where a thrown ball comes down to catch height, and when. */
  target: Vec2 | null;
  flightTime: number;
  elapsed: number;
  throwerId: number | null;
  attempted: Set<number>;
}

export type PlayResultKind =
  | 'flag'
  | 'fumble'
  | 'diveCatch'
  | 'sack'
  | 'touchdown'
  | 'outOfBounds'
  | 'incomplete'
  | 'interception'
  | 'passClock'
  | 'illegalRun'
  | 'timeout';

/**
 * A handoff in progress. The QB keeps the ball (and can still lose his flag)
 * until the exchange finishes; only then does the runner become the carrier.
 */
export interface Handoff {
  targetId: number;
  /** approach: the runner comes back to the QB. exchange: the ball moves hand to hand. */
  phase: 'approach' | 'exchange';
  /** Seconds in the current phase. */
  t: number;
  /** Length of the exchange, from the QB's awareness. */
  exchangeTime: number;
  /** Side of the QB (+1 / -1 across the field) the runner takes the ball on. */
  side: 1 | -1;
  /** Chosen by the AI (not the user). */
  byAi: boolean;
}

export interface PlayResult {
  kind: PlayResultKind;
  /** Team holding the ball when the play ended. */
  team: TeamSide;
  /** World x where the ball is dead. */
  spotX: number;
  completed: boolean;
  intercepted: boolean;
  reason?: string;
  carrierName?: string;
  defenderName?: string;
}

export type SimEvent =
  | { type: 'snap' }
  | { type: 'throw'; target: Vec2; flightTime: number; passerId?: number; forward?: boolean }
  /** A pass the rules do not allow was not thrown (second forward pass, or from past the line). */
  | { type: 'illegalPass'; playerId: number; reason: string }
  /** A passer tucks the ball and runs. */
  | { type: 'tuck'; playerId: number }
  | { type: 'catch'; playerId: number }
  | { type: 'controlTransfer'; playerId: number }
  | { type: 'interception'; playerId: number }
  | { type: 'incomplete'; reason: string }
  | { type: 'flagPull'; defenderId: number; carrierId: number }
  | { type: 'flagMiss'; defenderId: number }
  | { type: 'spin'; playerId: number }
  | { type: 'dive'; playerId: number }
  | { type: 'touchdown'; playerId: number }
  | { type: 'handoffStart'; qbId: number; targetId: number }
  | { type: 'handoff'; qbId: number; playerId: number }
  | { type: 'handoffCancel'; targetId: number; reason: string }
  | { type: 'fumble'; playerId: number }
  | { type: 'dead'; result: PlayResult };

export interface PlayCall {
  name: string;
  /** Route per receiver role. */
  routes: Record<'X' | 'Y' | 'Z' | 'C', string>;
  /** Which way the center's routes break: +1 = toward the bottom of the screen. */
  centerBreak: 1 | -1;
  /** Run play: the designed ball carrier, who sets up beside the QB for the handoff. The others still run routes, so the QB can pass instead. */
  run?: 'X' | 'Y' | 'Z' | 'C';
  /** Double QB play: the second QB. He drops back, takes a backward pass from the QB and may then pass himself. */
  qb2?: 'X' | 'Y' | 'Z' | 'C';
  /** Alignment changes from the base formation, as [backward yards from LOS, y]. */
  formation?: Partial<Record<OffenseRole, [number, number]>>;
  /** Plays drawn in the studio: the QB's movement after the snap, as [forward, down-the-screen] offsets from his spot. */
  qbPath?: [number, number][];
  /** Plays drawn in the studio: 1 (easy) to 5 (hard). Receivers with low awareness may get lost on hard plays. */
  difficulty?: number;
  /** Plays drawn in the studio: the play's id in the play library. */
  customId?: string;
}

/** One pass this play: who threw it, from where, and whether it went forward. */
export interface PassRecord {
  passerId: number;
  from: Vec2;
  target: Vec2;
  forward: boolean;
}

export type DefenseCallName = 'man' | 'cover2';

export interface PlaySetup {
  los: number;
  lineToGain: number;
  offense: TeamSide;
  playCall: PlayCall;
  defenseCall: DefenseCallName;
  isConversion: boolean;
  seed: number;
  /** Current down (for the AI's run-or-pass read). */
  down?: number;
  /** Direction home attacks in world x this half (1 = toward +x). Default 1. */
  homeDir?: 1 | -1;
}
