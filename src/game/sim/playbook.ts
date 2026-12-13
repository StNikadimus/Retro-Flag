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
  // Run plays: the designed runner steps back beside the QB and waits for the handoff.
  sweepSet: { label: 'Sweep set', points: [[-3.3, 3]], after: 'sit' },
  diveSet: { label: 'Dive set', points: [[-3, 2.2]], after: 'sit' },
  jetSet: { label: 'Jet set', points: [[-3.5, 9]], after: 'sit' },
  rbSet: { label: 'Back set', points: [[0.6, 0]], after: 'sit' },
  // Screens (legal in flag: no contact): step up, then stand between a defender and the ball.
  screen: { label: 'Screen', points: [[1.5, 0]], after: 'screen' },
  screenOut: { label: 'Screen out', points: [[2, -2]], after: 'screen' },
  screenIn: { label: 'Screen in', points: [[2, 3]], after: 'screen' },
  // Double QB: the second QB drops back behind the QB (so the first pass goes backward).
  qb2Drop: { label: 'QB2 drop', points: [[0.8, 0.5], [-7, 3]], after: 'sit' },
  // Option: the pitch man trails the QB, outside and a step behind.
  pitchSet: { label: 'Pitch', points: [[-1, -1.5]], after: 'sit' },
};

export const PLAY_CALLS: PlayCall[] = [
  { name: 'VERTS', routes: { X: 'go', Y: 'seam', Z: 'go', C: 'curl' }, centerBreak: 1 },
  { name: 'SLANTS', routes: { X: 'slant', Y: 'flat', Z: 'slant', C: 'seam' }, centerBreak: 1 },
  { name: 'CURL-FLAT', routes: { X: 'curl', Y: 'flat', Z: 'curl', C: 'out' }, centerBreak: 1 },
  { name: 'SMASH', routes: { X: 'curl', Y: 'corner', Z: 'post', C: 'flat' }, centerBreak: 1 },
  { name: 'MESH', routes: { X: 'drag', Y: 'post', Z: 'in', C: 'curl' }, centerBreak: -1 },
];

/**
 * Handoff run plays: one designed runner sets up for the handoff, screeners get in the
 * defenders' way and the receivers clear out coverage (passing stays possible).
 */
export const RUN_CALLS: PlayCall[] = [
  { name: 'RUN SWEEP', routes: { X: 'screenIn', Y: 'sweepSet', Z: 'go', C: 'screen' }, centerBreak: 1, run: 'Y' },
  { name: 'INSIDE RUN', routes: { X: 'go', Y: 'screenIn', Z: 'go', C: 'diveSet' }, centerBreak: 1, run: 'C' },
  { name: 'OUTSIDE RUN', routes: { X: 'go', Y: 'screen', Z: 'jetSet', C: 'screenOut' }, centerBreak: -1, run: 'Z' },
  { name: 'RB HANDOFF', routes: { X: 'go', Y: 'rbSet', Z: 'slant', C: 'screen' }, centerBreak: 1, run: 'Y', formation: { Y: [7.5, 15] } },
];

/**
 * Designed QB runs. Official flag rules keep the QB behind the line; these plays are the
 * house-rule exception (rules.designedQbRuns), and like every run they are not allowed in a no-run zone.
 */
export const QB_RUN_CALLS: PlayCall[] = [
  { name: 'QB RUN', routes: { X: 'go', Y: 'screen', Z: 'go', C: 'screen' }, centerBreak: 1, qbRun: 'keep' },
  { name: 'OPTION RUN', routes: { X: 'go', Y: 'pitchSet', Z: 'go', C: 'screenIn' }, centerBreak: 1, qbRun: 'option', pitch: 'Y', formation: { Y: [5.5, 20.5] } },
  { name: 'QB SCRAMBLE', routes: { X: 'go', Y: 'go', Z: 'go', C: 'curl' }, centerBreak: 1, qbRun: 'scramble' },
];

/** Double QB plays (passes): the QB throws backward to the second QB, who can pass forward, pass back or run. */
export const DOUBLE_QB_CALLS: PlayCall[] = [
  { name: 'DOUBLE QB', routes: { X: 'post', Y: 'qb2Drop', Z: 'go', C: 'out' }, centerBreak: 1, qb2: 'Y' },
  { name: 'DOUBLE QB WIDE', routes: { X: 'go', Y: 'post', Z: 'qb2Drop', C: 'curl' }, centerBreak: -1, qb2: 'Z' },
];

/** Every play the game can call: pass plays, handoff runs, QB runs, then double QB plays. */
export const ALL_CALLS: PlayCall[] = [...PLAY_CALLS, ...RUN_CALLS, ...QB_RUN_CALLS, ...DOUBLE_QB_CALLS];

export type PlayKind = 'pass' | 'run' | 'doubleQb';

/** What kind of play a call is (runs are not allowed in a no-run zone). */
export function playKind(call: PlayCall): PlayKind {
  if (call.run || call.qbRun) return 'run';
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
      clamp(start.y + i * insideSign, 1.5, field.width - 1.5),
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
