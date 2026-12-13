import type { Field } from './field';
import { clamp, norm, sub, vec, type Vec2 } from './math';
import type { DefenseCallName, OffenseRole, PlayCall, RouteInstance, TeamSide, DefenseRole } from './types';

/**
 * A route is a list of cumulative offsets from the receiver's start:
 * [forward yards, inside yards]. "Inside" points toward the middle of the field.
 * Add new routes here; the AI will run them automatically.
 */
export interface RouteDef {
  label: string;
  points: [number, number][];
  after: 'continue' | 'sit' | 'screen';
  /** Handoff paths: the automatic flick may come once he is past this many waypoints (his jab or sink first). */
  meshAt?: number;
  /** Drawn plays: lateral offsets are toward the bottom of the screen as drawn, never mirrored toward the middle. */
  absolute?: boolean;
}

export const ROUTES: Record<string, RouteDef> = {
  go: { label: 'Go', points: [[45, 0]], after: 'continue' },
  seam: { label: 'Seam', points: [[3, 0], [45, 1.5]], after: 'continue' },
  slant: { label: 'Slant', points: [[2, 0], [16, 10]], after: 'continue' },
  out: { label: 'Out', points: [[6, 0], [6, -14]], after: 'continue' },
  in: { label: 'In', points: [[6, 0], [6, 16]], after: 'continue' },
  curl: { label: 'Curl', points: [[9, 0], [7, 1.5]], after: 'sit' },
  post: { label: 'Post', points: [[8, 0], [24, 9]], after: 'continue' },
  corner: { label: 'Corner', points: [[8, 0], [20, -9]], after: 'continue' },
  flat: { label: 'Flat', points: [[1, 0], [3, -9]], after: 'continue' },
  drag: { label: 'Drag', points: [[2, 0], [4, 18]], after: 'continue' },
  // Handoff runs: the RB lines up near the QB and comes to him for the ball (the QB never runs it).
  // Each path is a different timing and angle for the exchange; the runner reads the lane after it.
  // He runs through the mesh without stopping; the QB flicks him the ball as he passes.
  meshInside: { label: 'Inside mesh', points: [[1.4, 2.2], [4, 3]], after: 'continue', meshAt: 0 },
  meshOutside: { label: 'Outside mesh', points: [[1.2, 1.5], [1.8, 4.5]], after: 'continue', meshAt: 0 },
  meshSweep: { label: 'Sweep mesh', points: [[0.2, 2], [0.8, 8]], after: 'continue', meshAt: 1 },
  meshCounter: { label: 'Counter mesh', points: [[0.4, -1.6], [1.4, 2.6], [4, 3.4]], after: 'continue', meshAt: 1 },
  meshDelay: { label: 'Delayed mesh', points: [[-2.2, 0.2], [-2.2, 1], [2.6, 2.4], [5, 3]], after: 'continue', meshAt: 2 },
  // Screens (legal in flag: no contact): step up, then stand between a defender and the ball.
  screen: { label: 'Screen', points: [[1.5, 0]], after: 'screen' },
  screenOut: { label: 'Screen out', points: [[2, -2]], after: 'screen' },
  screenIn: { label: 'Screen in', points: [[2, 3]], after: 'screen' },
  // Double QB: the second QB drops back behind the QB (so the first pass goes backward).
  qb2Drop: { label: 'QB2 drop', points: [[0.8, 0.5], [-7, 3]], after: 'sit' },
};

export const PLAY_CALLS: PlayCall[] = [
  { name: 'VERTS', routes: { X: 'go', Y: 'seam', Z: 'go', C: 'curl' }, centerBreak: 1 },
  { name: 'SLANTS', routes: { X: 'slant', Y: 'flat', Z: 'slant', C: 'seam' }, centerBreak: 1 },
  { name: 'CURL-FLAT', routes: { X: 'curl', Y: 'flat', Z: 'curl', C: 'out' }, centerBreak: 1 },
  { name: 'SMASH', routes: { X: 'curl', Y: 'corner', Z: 'post', C: 'flat' }, centerBreak: 1 },
  { name: 'MESH', routes: { X: 'drag', Y: 'post', Z: 'in', C: 'curl' }, centerBreak: -1 },
];

/**
 * Run plays. The starting QB never runs with the ball: every run is a handoff to the RB (Y),
 * who lines up in the backfield near the QB and comes to him for the ball. The plays differ in
 * the RB's path and timing; screeners get in the defenders' way, receivers clear out coverage.
 */
export const RUN_CALLS: PlayCall[] = [
  { name: 'INSIDE HANDOFF', routes: { X: 'go', Y: 'meshInside', Z: 'go', C: 'screen' }, centerBreak: 1, run: 'Y', formation: { Y: [6.8, 12.6] } },
  { name: 'OUTSIDE HANDOFF', routes: { X: 'screenIn', Y: 'meshOutside', Z: 'go', C: 'screenOut' }, centerBreak: 1, run: 'Y', formation: { Y: [6.4, 17.6] } },
  { name: 'SWEEP HANDOFF', routes: { X: 'screenIn', Y: 'meshSweep', Z: 'go', C: 'screen' }, centerBreak: 1, run: 'Y', formation: { Y: [6, 19.5] } },
  { name: 'COUNTER HANDOFF', routes: { X: 'go', Y: 'meshCounter', Z: 'screenIn', C: 'screenOut' }, centerBreak: 1, run: 'Y', formation: { Y: [6.6, 12.8] } },
  { name: 'DELAYED HANDOFF', routes: { X: 'go', Y: 'meshDelay', Z: 'slant', C: 'curl' }, centerBreak: 1, run: 'Y', formation: { Y: [6.4, 12.9] } },
];

/** Double QB plays (passes): the QB throws backward to the second QB, who can pass forward, pass back or run. */
export const DOUBLE_QB_CALLS: PlayCall[] = [
  { name: 'DOUBLE QB', routes: { X: 'post', Y: 'qb2Drop', Z: 'go', C: 'out' }, centerBreak: 1, qb2: 'Y' },
  { name: 'DOUBLE QB WIDE', routes: { X: 'go', Y: 'post', Z: 'qb2Drop', C: 'curl' }, centerBreak: -1, qb2: 'Z' },
];

/** Every play the game can call: pass plays, handoff runs, then double QB plays. */
export const ALL_CALLS: PlayCall[] = [...PLAY_CALLS, ...RUN_CALLS, ...DOUBLE_QB_CALLS];

export type PlayKind = 'pass' | 'run' | 'doubleQb';

/** What kind of play a call is (runs are not allowed in a no-run zone). */
export function playKind(call: PlayCall): PlayKind {
  if (call.run) return 'run';
  if (call.qb2) return 'doubleQb';
  return 'pass';
}
export const isRunCall = (call: PlayCall): boolean => playKind(call) === 'run';

/** Share of the game's own pass calls that are double QB plays. */
const TRICK_SHARE = 0.12;

/**
 * The game's play call, as an index into ALL_CALLS: a run play with chance `runShare` when a run is
 * legal, otherwise a pass play (now and then a double QB play); a random one of its kind, never `last` again.
 */
export function pickPlayCall(rng: { int(n: number): number; chance(p: number): boolean }, runAllowed: boolean, runShare: number, last: number): { index: number; run: boolean } {
  const run = runAllowed && rng.chance(runShare);
  // Double QB plays include a pitch, so like runs they stay out of no-run zones.
  const kind: PlayKind = run ? 'run' : runAllowed && rng.chance(TRICK_SHARE) ? 'doubleQb' : 'pass';
  const pool = ALL_CALLS.map((c, i) => ({ c, i })).filter((x) => playKind(x.c) === kind && x.i !== last);
  return { index: pool[rng.int(pool.length)].i, run };
}

/** A player's pre-snap spot for a play: [backward yards from LOS, y]. */
export function formationSpot(call: PlayCall, role: OffenseRole): [number, number] {
  return call.formation?.[role] ?? OFFENSE_FORMATION[role];
}

/** Offensive formation, as [backward yards from LOS, y]. */
export const OFFENSE_FORMATION: Record<OffenseRole, [number, number]> = {
  C: [0.6, 15],
  QB: [5, 15],
  X: [0.6, 3.5],
  Y: [1.2, 9.5],
  Z: [0.6, 26.5],
};

export function buildRoute(
  name: string,
  start: Vec2,
  dir: 1 | -1,
  insideSign: 1 | -1,
  field: Field,
): RouteInstance {
  const def = ROUTES[name] ?? ROUTES.go;
  const waypoints = def.points.map(([f, i]) =>
    vec(
      clamp(start.x + f * dir, 1, field.length - 1),
      clamp(start.y + i * (def.absolute ? 1 : insideSign), 1.5, field.width - 1.5),
    ),
  );
  const prev = waypoints.length > 1 ? waypoints[waypoints.length - 2] : start;
  const lastDir = norm(sub(waypoints[waypoints.length - 1], prev));
  return { name, waypoints, index: 0, after: def.after, lastDir };
}

/** Sign that points from a y position toward the field's middle. */
export function insideSignFor(y: number, field: Field, centerBreak: 1 | -1): 1 | -1 {
  const mid = field.width / 2;
  if (Math.abs(y - mid) < 1) return centerBreak;
  return y < mid ? 1 : -1;
}

export interface DefenseAlignment {
  role: DefenseRole;
  /** [yards off the LOS toward the defense's own goal, y] */
  spot: [number, number];
  /** Offense role covered in man, or zone anchor [depth, y, halfWidth, deep]. */
  man?: OffenseRole;
  zone?: [number, number, number, boolean];
  rush?: boolean;
}

export const DEFENSE_CALLS: Record<DefenseCallName, { label: string; players: DefenseAlignment[] }> = {
  man: {
    label: 'MAN',
    players: [
      { role: 'R', spot: [7, 15], rush: true },
      { role: 'CB1', spot: [5, 4.3], man: 'X' },
      { role: 'CB2', spot: [5, 25.7], man: 'Z' },
      { role: 'S', spot: [6, 10.5], man: 'Y' },
      { role: 'LB', spot: [4, 16.5], man: 'C' },
    ],
  },
  cover2: {
    label: 'ZONE',
    players: [
      { role: 'R', spot: [7, 15], rush: true },
      { role: 'CB1', spot: [5, 6], zone: [5, 7, 8, false] },
      { role: 'CB2', spot: [5, 24], zone: [5, 23, 8, false] },
      { role: 'S', spot: [9, 9], zone: [14, 8, 8, true] },
      { role: 'LB', spot: [9, 21], zone: [14, 22, 8, true] },
    ],
  },
};

export function defenseLabel(call: DefenseCallName): string {
  return DEFENSE_CALLS[call].label;
}

export const otherTeam = (t: TeamSide): TeamSide => (t === 'home' ? 'away' : 'home');
