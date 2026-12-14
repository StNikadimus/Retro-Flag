import { COACHING_CONFIG, PLAY_PROFILES, RUN_PROFILES } from './career/coaching/config';
import { clamp, vec, type Vec2 } from './sim/math';
import { ALL_CALLS, OFFENSE_FORMATION, ROUTES, type PlayKind } from './sim/playbook';
import type { OffenseRole, PlayCall, RouteInstance } from './sim/types';

/**
 * Plays drawn in RETRO FLAG STUDIO's Play Maker. The studio writes them to
 * assets/data/play_library.json; the game adds them after its built-in plays.
 *
 * Coordinates are drawn attacking right:
 *  - formation spots are [yards behind the line, y across the field (0 = top sideline)];
 *  - route points are cumulative offsets from the player's start: [yards forward, yards down the screen].
 * Unlike built-in routes they are not mirrored toward the middle: a play runs exactly as drawn.
 */

export const PLAY_LIBRARY_PATH = 'assets/data/play_library.json';
export const PLAY_LIBRARY_FORMAT = 'retro-flag-play-library';

export type RouteRole = 'X' | 'Y' | 'Z' | 'C';
export const ROUTE_ROLES: RouteRole[] = ['C', 'X', 'Y', 'Z'];
export const ALL_ROLES: OffenseRole[] = ['C', 'QB', 'X', 'Y', 'Z'];
export type RouteEnd = 'continue' | 'sit' | 'screen';

export interface CustomRoute {
  points: [number, number][];
  /** What he does at the end of the line: keep running, settle in space, or block for the ball carrier. */
  after: RouteEnd;
  /** Handoff runner only: the QB may flick him the ball once he is past this many points. */
  meshAt?: number;
}

export interface CustomPlay {
  id: string;
  name: string;
  kind: PlayKind;
  /** 1 (easy) to 5 (hard): coaches unlock harder plays with more stars, and players with low awareness get lost on them. */
  difficulty: number;
  /** Handoff play: who takes the handoff. */
  carrier?: RouteRole;
  /** Double QB play: the second QB. */
  qb2?: RouteRole;
  formation: Record<OffenseRole, [number, number]>;
  routes: Record<RouteRole, CustomRoute>;
  /** Optional QB movement after the snap (rollout, bootleg, deeper drop): offsets from his start like a route. Empty: he stays in the pocket. */
  qbPath?: [number, number][];
  /** How well it works against man and zone coverage, 0..1 (the OC uses these to call it). */
  vsMan: number;
  vsZone: number;
  /** Pass plays: how far downfield the main reads are. */
  depth: 'short' | 'medium' | 'deep';
  /** Handoff plays: what the runner needs. */
  needs: 'speed' | 'agility';
  /** Handoff and double QB plays: fit on short and long yardage, 0..1. */
  short: number;
  long: number;
  notes?: string;
}

/** Field limits a drawing must stay inside (yards). */
export const DRAW = {
  width: 30,
  /** Sideline margin a player must keep. */
  margin: 1.5,
  maxBack: 12,
  maxForward: 45,
  maxPoints: 8,
  nameMax: 18,
} as const;

/**
 * Getting lost: on a hard play a receiver may forget his route (stop short, or break the wrong way).
 * Chance = maxChance x (difficulty - 1) / 4 x (1 - awareness). Easy plays (1) never confuse anyone.
 */
export const LOST_CONFIG = { maxChance: 0.45 };

export function lostChance(difficulty: number | undefined, awareness: number | undefined): number {
  const d = clamp(Math.round(difficulty ?? 1), 1, 5);
  return LOST_CONFIG.maxChance * ((d - 1) / 4) * clamp(1 - (awareness ?? 0.6), 0, 1);
}

/** A confused receiver's route: he stops partway and stands there, or runs his breaks the wrong way. */
export function loseRoute(route: RouteInstance, start: Vec2, width: number, rng: { int(n: number): number; chance(p: number): boolean }): RouteInstance {
  if (route.waypoints.length > 1 && rng.chance(0.5)) {
    const keep = 1 + rng.int(route.waypoints.length - 1);
    return { ...route, waypoints: route.waypoints.slice(0, keep), after: 'sit' };
  }
  const waypoints = route.waypoints.map((w) => vec(w.x, clamp(2 * start.y - w.y, DRAW.margin, width - DRAW.margin)));
  return { ...route, waypoints, lastDir: vec(route.lastDir.x, -route.lastDir.y) };
}

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const pt = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [v[0], v[1]] : null);
const isRole = (v: unknown): v is RouteRole => typeof v === 'string' && (ROUTE_ROLES as string[]).includes(v);

/** A fresh play: the base formation and a short route for everyone. */
/** The game's base formation, as a fresh copy. */
export const standardFormation = (): CustomPlay['formation'] => Object.fromEntries(ALL_ROLES.map((r) => [r, [...OFFENSE_FORMATION[r]] as [number, number]])) as CustomPlay['formation'];

export function newCustomPlay(id: string, name = 'NEW PLAY'): CustomPlay {
  const formation = standardFormation();
  return {
    id,
    name,
    kind: 'pass',
    difficulty: 1,
    formation,
    routes: {
      C: { points: [[6, 0]], after: 'sit' },
      X: { points: [[12, 0]], after: 'continue' },
      Y: { points: [[3, 0], [5, -5]], after: 'continue' },
      Z: { points: [[12, 0]], after: 'continue' },
    },
    vsMan: 0.6,
    vsZone: 0.6,
    depth: 'medium',
    needs: 'speed',
    short: 0.5,
    long: 0.4,
  };
}

/** Cleans a play read from a file: anything missing or broken gets a safe value. Null when it is not a play at all. */
export function sanitizeCustomPlay(raw: unknown): CustomPlay | null {
  const r = raw as Partial<CustomPlay> | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) return null;
  const base = newCustomPlay(r.id);
  const kind: PlayKind = r.kind === 'run' || r.kind === 'doubleQb' ? r.kind : 'pass';
  const formation = { ...base.formation };
  for (const role of ALL_ROLES) {
    const p = pt(r.formation?.[role]);
    if (p) formation[role] = [clamp(p[0], 0.3, DRAW.maxBack), clamp(p[1], DRAW.margin, DRAW.width - DRAW.margin)];
  }
  const routes = { ...base.routes };
  for (const role of ROUTE_ROLES) {
    const src = r.routes?.[role];
    const points = Array.isArray(src?.points) ? src.points.map(pt).filter((p): p is [number, number] => !!p).slice(0, DRAW.maxPoints) : [];
    if (!points.length) continue;
    const after: RouteEnd = src?.after === 'sit' || src?.after === 'screen' ? src.after : 'continue';
    routes[role] = { points, after, ...(typeof src?.meshAt === 'number' ? { meshAt: clamp(Math.round(src.meshAt), 0, points.length - 1) } : {}) };
  }
  const qbPath = Array.isArray(r.qbPath) ? r.qbPath.map(pt).filter((p): p is [number, number] => !!p).slice(0, DRAW.maxPoints) : [];
  return {
    id: r.id,
    name: (typeof r.name === 'string' ? r.name : '').trim().toUpperCase().slice(0, DRAW.nameMax) || 'UNNAMED PLAY',
    kind,
    difficulty: Math.round(num(r.difficulty, 1, 1, 5)),
    ...(kind === 'run' && isRole(r.carrier) ? { carrier: r.carrier } : {}),
    ...(kind === 'doubleQb' && isRole(r.qb2) ? { qb2: r.qb2 } : {}),
    formation,
    routes,
    ...(qbPath.length ? { qbPath } : {}),
    vsMan: num(r.vsMan, 0.6, 0, 1),
    vsZone: num(r.vsZone, 0.6, 0, 1),
    depth: r.depth === 'short' || r.depth === 'deep' ? r.depth : 'medium',
    needs: r.needs === 'agility' ? 'agility' : 'speed',
    short: num(r.short, 0.5, 0, 1),
    long: num(r.long, 0.4, 0, 1),
    ...(typeof r.notes === 'string' && r.notes ? { notes: r.notes.slice(0, 400) } : {}),
  };
}

/** Field position of a point on a route, in drawing coordinates [forward of the line, y]. */
export function routePath(play: CustomPlay, role: RouteRole): [number, number][] {
  const [back, y] = play.formation[role];
  return [[-back, y], ...play.routes[role].points.map(([f, l]) => [f - back, y + l] as [number, number])];
}

/** The QB's drawn movement in drawing coordinates, starting at his spot (just the spot when he has none). */
export function qbPathOf(play: CustomPlay): [number, number][] {
  const [back, y] = play.formation.QB;
  return [[-back, y], ...(play.qbPath ?? []).map(([f, l]) => [f - back, y + l] as [number, number])];
}

/** Distance from point p to the line segment a-b. */
function segmentDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const k = dx || dy ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
  return Math.hypot(p[0] - (a[0] + k * dx), p[1] - (a[1] + k * dy));
}

export interface PlayIssue {
  level: 'error' | 'warning';
  text: string;
}

/**
 * What is wrong with a play. Errors keep it out of the game (the studio will not
 * send it); warnings are things that will probably play badly.
 */
export function checkCustomPlay(play: CustomPlay, all: CustomPlay[] = [], builtIn: string[] = BUILT_IN_NAMES): PlayIssue[] {
  const out: PlayIssue[] = [];
  const err = (text: string) => out.push({ level: 'error', text });
  const warn = (text: string) => out.push({ level: 'warning', text });
  const name = play.name.trim().toUpperCase();
  if (!name) err('Give the play a name.');
  if (builtIn.includes(name)) err(`${name} is already a built-in play name.`);
  if (all.some((p) => p.id !== play.id && p.name.trim().toUpperCase() === name)) err(`Another play is also called ${name}.`);
  if (play.kind === 'run' && !play.carrier) err('Pick who takes the handoff.');
  if (play.kind === 'doubleQb' && !play.qb2) err('Pick the second QB.');
  const lo = DRAW.margin;
  const hi = DRAW.width - DRAW.margin;
  for (const role of ALL_ROLES) {
    const [back, y] = play.formation[role];
    if (y < lo || y > hi) err(`${role} starts out of bounds.`);
    if (back < 0.3) err(`${role} starts past the line of scrimmage.`);
    for (const other of ALL_ROLES) {
      if (other <= role) continue;
      const [b2, y2] = play.formation[other];
      if (Math.hypot(back - b2, y - y2) < 1.2) err(`${role} and ${other} start on top of each other.`);
    }
  }
  if (play.formation.C[0] > 1.5) warn('The center should line up on the ball (within 1.5 yards of the line).');
  if (play.formation.QB[0] < 2) warn('The QB lines up very close to the line; he needs room to take the snap.');
  for (const role of ROUTE_ROLES) {
    const path = routePath(play, role);
    if (!play.routes[role].points.length) err(`${role} has no route.`);
    if (path.some(([, y]) => y < lo || y > hi)) warn(`${role}'s route runs out of bounds; he will stop at the sideline.`);
  }
  const qbPath = qbPathOf(play);
  if (qbPath.slice(1).some(([f]) => f > -1)) warn('The QB may not cross the line of scrimmage: he stops a yard short of it.');
  if (qbPath.some(([, y]) => y < lo || y > hi)) warn("The QB's path runs out of bounds; he stops at the sideline.");
  if (play.kind === 'run' && play.carrier) {
    const path = routePath(play, play.carrier);
    // Measured along the lines between points (he runs them), from where the handoff may start,
    // to the QB's spot or any point of his own path.
    const from = clamp(play.routes[play.carrier].meshAt ?? 0, 0, path.length - 2);
    let closest = Infinity;
    for (const q of qbPath) for (let i = from; i < path.length - 1; i++) closest = Math.min(closest, segmentDist(q, path[i], path[i + 1]));
    if (closest > 3) warn(`${play.carrier}'s path never comes within 3 yards of the QB${from > 0 ? ` after point ${from}` : ''}, so the handoff will be late or missed.`);
  }
  if (play.kind === 'doubleQb' && play.qb2) {
    const path = routePath(play, play.qb2);
    const [f] = path[path.length - 1];
    if (f > -2) err(`${play.qb2} must end behind the line of scrimmage: the QB's pass to him has to go backward.`);
  }
  return out;
}

/** Names of the game's own plays (custom plays may not reuse them). */
export const BUILT_IN_NAMES: string[] = ALL_CALLS.map((c) => c.name);
const BUILT_IN_COUNT = ALL_CALLS.length;

/** The custom plays now in the game, in library order. */
export const CUSTOM_PLAYS: CustomPlay[] = [];

const routeKey = (id: string, role: RouteRole) => `custom:${id}:${role}`;

/** The play as the simulation reads it. */
export function toPlayCall(play: CustomPlay): PlayCall {
  const routes = Object.fromEntries(ROUTE_ROLES.map((r) => [r, routeKey(play.id, r)])) as PlayCall['routes'];
  return {
    name: play.name,
    routes,
    centerBreak: 1,
    ...(play.kind === 'run' && play.carrier ? { run: play.carrier } : {}),
    ...(play.kind === 'doubleQb' && play.qb2 ? { qb2: play.qb2 } : {}),
    formation: { ...play.formation },
    ...(play.qbPath?.length ? { qbPath: play.qbPath.map(([f, l]) => [f, l] as [number, number]) } : {}),
    difficulty: play.difficulty,
    customId: play.id,
  };
}

/**
 * Puts custom plays in the game (after the built-in ones), replacing any added
 * before. Plays with errors are skipped. Returns the plays added.
 */
export function installCustomPlays(plays: CustomPlay[]): CustomPlay[] {
  for (const old of CUSTOM_PLAYS) {
    for (const r of ROUTE_ROLES) delete ROUTES[routeKey(old.id, r)];
    delete PLAY_PROFILES[old.name];
    delete RUN_PROFILES[old.name];
  }
  CUSTOM_PLAYS.length = 0;
  ALL_CALLS.length = BUILT_IN_COUNT;
  for (const play of plays) {
    if (checkCustomPlay(play, CUSTOM_PLAYS).some((i) => i.level === 'error')) continue;
    CUSTOM_PLAYS.push(play);
    for (const r of ROUTE_ROLES) {
      const route = play.routes[r];
      ROUTES[routeKey(play.id, r)] = { label: `${play.name} ${r}`, points: route.points.map(([f, l]) => [f, l]), after: route.after, absolute: true, ...(route.meshAt !== undefined ? { meshAt: route.meshAt } : {}) };
    }
    const vs = { man: play.vsMan, cover2: play.vsZone };
    if (play.kind === 'pass') PLAY_PROFILES[play.name] = { depth: play.depth, vs, yac: 0.5 };
    else RUN_PROFILES[play.name] = { kind: play.kind, vs, needs: play.kind === 'run' ? play.needs : 'qb2Arm', short: play.short, long: play.long };
    ALL_CALLS.push(toPlayCall(play));
  }
  return [...CUSTOM_PLAYS];
}

export const isCustomPlay = (name: string): boolean => CUSTOM_PLAYS.some((p) => p.name === name);

/**
 * Coach level that unlocks a custom play. Each difficulty matches a star band
 * (difficulty 3 = the levels of a 3-star coach); plays of one difficulty are
 * spread evenly over that band, so a coach keeps learning new plays as he levels.
 */
export function customUnlockLevel(play: CustomPlay, plays: CustomPlay[] = CUSTOM_PLAYS): number {
  const L = COACHING_CONFIG.levels;
  const d = clamp(Math.round(play.difficulty), 1, 5);
  const same = plays.filter((p) => clamp(Math.round(p.difficulty), 1, 5) === d);
  const k = Math.max(0, same.findIndex((p) => p.id === play.id));
  const lo = L.starLevels[d - 1];
  const hi = (L.starLevels[d] ?? L.maxLevel + 1) - 1;
  return lo + Math.floor((k * (hi - lo + 1)) / Math.max(1, same.length));
}

/** Custom plays a coach at this level knows, of the given kinds. */
export function customPlaysAt(level: number, kinds: PlayKind[]): string[] {
  return CUSTOM_PLAYS.filter((p) => kinds.includes(p.kind) && customUnlockLevel(p) <= level).map((p) => p.name);
}

export function parsePlayLibrary(raw: unknown): CustomPlay[] {
  const r = raw as { format?: string; plays?: unknown[] } | null;
  if (!r || r.format !== PLAY_LIBRARY_FORMAT || !Array.isArray(r.plays)) return [];
  const seen = new Set<string>();
  return r.plays.map(sanitizeCustomPlay).filter((p): p is CustomPlay => !!p && !seen.has(p.id) && !!seen.add(p.id));
}

/** Reads the play library the studio wrote (none yet: no custom plays). */
export async function loadPlayLibrary(): Promise<CustomPlay[]> {
  const base = import.meta.env.BASE_URL ?? './';
  try {
    const res = await fetch(base + PLAY_LIBRARY_PATH, { cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return [];
    return parsePlayLibrary(await res.json());
  } catch {
    return [];
  }
}

/** A built-in play as an editable drawing (its routes turned toward the middle as the game runs them). */
export function fromBuiltIn(call: PlayCall, id: string): CustomPlay {
  const play = newCustomPlay(id, `${call.name} 2`.slice(0, DRAW.nameMax));
  for (const role of ALL_ROLES) {
    const spot = call.formation?.[role] ?? OFFENSE_FORMATION[role];
    play.formation[role] = [spot[0], spot[1]];
  }
  for (const role of ROUTE_ROLES) {
    const def = ROUTES[call.routes[role]] ?? ROUTES.go;
    const y = play.formation[role][1];
    const inside = Math.abs(y - DRAW.width / 2) < 1 ? call.centerBreak : y < DRAW.width / 2 ? 1 : -1;
    const s = def.absolute ? 1 : inside;
    play.routes[role] = { points: def.points.map(([f, l]) => [f, l * s]), after: def.after, ...(def.meshAt !== undefined ? { meshAt: def.meshAt } : {}) };
  }
  play.kind = call.run ? 'run' : call.qb2 ? 'doubleQb' : 'pass';
  if (call.run) play.carrier = call.run;
  if (call.qb2) play.qb2 = call.qb2;
  const prof = PLAY_PROFILES[call.name];
  const run = RUN_PROFILES[call.name];
  if (prof) Object.assign(play, { depth: prof.depth, vsMan: prof.vs.man, vsZone: prof.vs.cover2 });
  if (run) Object.assign(play, { vsMan: run.vs.man, vsZone: run.vs.cover2, short: run.short, long: run.long, needs: run.needs === 'agility' ? 'agility' : 'speed' });
  return play;
}
