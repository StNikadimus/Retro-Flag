import { afterEach, describe, expect, it } from 'vitest';
import { knownPlays, knownRunPlays, nextPlayUnlock } from '../src/game/career/coaching/coach';
import { sanitizeCoach, type Coach } from '../src/game/career/coaching/schema';
import { COACHING_CONFIG } from '../src/game/career/coaching/config';
import { DEFAULT_RULES } from '../src/game/config/rules';
import {
  BUILT_IN_NAMES,
  checkCustomPlay,
  customUnlockLevel,
  fromBuiltIn,
  installCustomPlays,
  lostChance,
  newCustomPlay,
  parsePlayLibrary,
  PLAY_LIBRARY_FORMAT,
  type CustomPlay,
} from '../src/game/customPlays';
import { ALL_CALLS, buildRoute, RUN_CALLS } from '../src/game/sim/playbook';
import { Field } from '../src/game/sim/field';
import { Simulation } from '../src/game/sim/Simulation';
import type { PlayCall } from '../src/game/sim/types';
import { HOME_OFFENSE } from '../src/game/sim/teams';
import { settle, stepFor } from './helpers';

const sim = (call: PlayCall, homeDir: 1 | -1 = 1, seed = 1) =>
  new Simulation(DEFAULT_RULES, { los: homeDir === 1 ? 25 : 45, lineToGain: homeDir === 1 ? 35 : 35, offense: 'home', playCall: call, defenseCall: 'man', isConversion: false, seed, homeDir });

const play = (over: Partial<CustomPlay> = {}): CustomPlay => ({ ...newCustomPlay(over.id ?? 'p1', over.name ?? 'MY PLAY'), ...over });
const coach = (stars: number): Coach => sanitizeCoach({ id: `c${stars}`, firstName: 'T', lastName: 'C', stars, ceiling: 5 })!;

afterEach(() => installCustomPlays([]));

describe('custom plays', () => {
  it('a new play has no problems; names must be unique and not built in', () => {
    expect(checkCustomPlay(play())).toEqual([]);
    expect(checkCustomPlay(play({ name: BUILT_IN_NAMES[0] })).some((i) => i.level === 'error')).toBe(true);
    const a = play({ id: 'a' });
    const b = play({ id: 'b' });
    expect(checkCustomPlay(b, [a, b]).some((i) => i.text.includes('Another play'))).toBe(true);
  });

  it('a double QB play needs its 2nd QB behind the line', () => {
    const p = play({ kind: 'doubleQb', qb2: 'Y' });
    p.routes.Y = { points: [[6, 0]], after: 'sit' };
    expect(checkCustomPlay(p).some((i) => i.level === 'error')).toBe(true);
    p.routes.Y = { points: [[0.8, 0.5], [-7, 3]], after: 'sit' };
    expect(checkCustomPlay(p).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('the library file is cleaned on load', () => {
    const plays = parsePlayLibrary({ format: PLAY_LIBRARY_FORMAT, plays: [{ id: 'x', name: 'lower', difficulty: 9, routes: { X: { points: [[1, 2], 'bad'] } } }, { id: 'x' }, null] });
    expect(plays).toHaveLength(1);
    expect(plays[0].name).toBe('LOWER');
    expect(plays[0].difficulty).toBe(5);
    expect(plays[0].routes.X.points).toEqual([[1, 2]]);
    expect(parsePlayLibrary({ format: 'other', plays: [] })).toEqual([]);
  });

  it('installing adds plays after the built-in ones and can be undone', () => {
    const n = ALL_CALLS.length;
    const broken = play({ id: 'bad', name: BUILT_IN_NAMES[0] });
    expect(installCustomPlays([play(), broken])).toHaveLength(1);
    expect(ALL_CALLS).toHaveLength(n + 1);
    expect(ALL_CALLS[n].name).toBe('MY PLAY');
    installCustomPlays([]);
    expect(ALL_CALLS).toHaveLength(n);
  });

  it('routes run exactly as drawn, attacking either way', () => {
    const p = play();
    p.routes.X = { points: [[5, 0], [5, 8]], after: 'continue' };
    installCustomPlays([p]);
    const call = ALL_CALLS[ALL_CALLS.length - 1];
    for (const dir of [1, -1] as const) {
      const s = sim(call, dir);
      settle(s);
      s.snap();
      const x = s.players.find((q) => q.team === 'home' && q.role === 'X')!;
      const last = x.route!.waypoints[1];
      expect(last.y - x.alignment.y).toBeCloseTo(8, 5);
      expect((last.x - x.alignment.x) * dir).toBeCloseTo(5, 5);
    }
  });

  it('a copied built-in play runs the same routes as the original', () => {
    const f = new Field(DEFAULT_RULES);
    for (const call of ALL_CALLS) {
      const copy = fromBuiltIn(call, 'copy');
      installCustomPlays([{ ...copy, name: 'COPY' }]);
      const mine = ALL_CALLS[ALL_CALLS.length - 1];
      const a = sim(call);
      const b = sim(mine);
      for (const role of ['X', 'Y', 'Z', 'C'] as const) {
        const pa = a.players.find((q) => q.team === 'home' && q.role === role)!;
        const pb = b.players.find((q) => q.team === 'home' && q.role === role)!;
        expect(pb.alignment.y).toBeCloseTo(pa.alignment.y, 5);
        const ra = buildRoute(call.routes[role], pa.alignment, 1, pa.alignment.y < 15 ? 1 : pa.alignment.y > 15 ? -1 : call.centerBreak, f);
        const rb = buildRoute(mine.routes[role], pb.alignment, 1, 1, f);
        rb.waypoints.forEach((w, i) => expect(w.y).toBeCloseTo(ra.waypoints[i].y, 5));
      }
    }
  });

  it('a drawn handoff play hands the ball to its runner', () => {
    const copy = { ...fromBuiltIn(RUN_CALLS[0], 'run'), name: 'MY RUN' };
    installCustomPlays([copy]);
    const s = sim(ALL_CALLS[ALL_CALLS.length - 1]);
    settle(s);
    s.snap();
    stepFor(s, 4, () => s.drainEvents().some((e) => e.type === 'handoff'));
    const y = s.players.find((q) => q.team === 'home' && q.role === 'Y')!;
    expect(s.ball.holderId).toBe(y.id);
  });

  it('a handoff path counts as close when the line between its points passes the QB', () => {
    // Y starts low on the field and runs one long straight line across, right past the QB: no point near him.
    const p = play({ kind: 'run', carrier: 'Y' });
    p.formation.Y = [5, 6];
    p.routes.Y = { points: [[0, 18]], after: 'continue', meshAt: 0 };
    expect(checkCustomPlay(p).some((i) => i.text.includes('never comes within'))).toBe(false);
    installCustomPlays([p]);
    const s = sim(ALL_CALLS[ALL_CALLS.length - 1]);
    settle(s);
    s.snap();
    stepFor(s, 5, () => s.drainEvents().some((e) => e.type === 'handoff'));
    expect(s.ball.holderId).toBe(s.players.find((q) => q.team === 'home' && q.role === 'Y')!.id);
    // A path that really stays far away still warns.
    p.routes.Y = { points: [[-4, 0]], after: 'continue', meshAt: 0 };
    expect(checkCustomPlay(p).some((i) => i.text.includes('never comes within'))).toBe(true);
  });

  it('the QB runs his drawn rollout, and steering him ends it', () => {
    const p = play();
    p.qbPath = [[-1, 8]];
    expect(parsePlayLibrary({ format: PLAY_LIBRARY_FORMAT, plays: [p] })[0].qbPath).toEqual([[-1, 8]]);
    installCustomPlays([p]);
    const call = ALL_CALLS[ALL_CALLS.length - 1];
    expect(call.qbPath).toEqual([[-1, 8]]);
    for (const dir of [1, -1] as const) {
      const s = sim(call, dir);
      settle(s);
      s.snap();
      const qb = s.players.find((q) => q.team === 'home' && q.role === 'QB')!;
      stepFor(s, 2.5, () => s.passThrown);
      expect(qb.pos.y - qb.alignment.y).toBeGreaterThan(6.5);
      expect((qb.pos.x - qb.alignment.x) * dir).toBeLessThan(0.2);
    }
    // Steering him yourself takes over.
    const s = sim(call);
    settle(s);
    s.snap();
    stepFor(s, 0.4);
    s.nudgeLateral(-3);
    expect(s.qbPath).toBeNull();
    // A path over the line is flagged.
    p.qbPath = [[6, 0]];
    expect(checkCustomPlay(p).some((i) => i.text.includes('may not cross'))).toBe(true);
  });

  it('only hard plays confuse players, and low awareness more', () => {
    expect(lostChance(1, 0)).toBe(0);
    expect(lostChance(5, 0.3)).toBeGreaterThan(lostChance(3, 0.3));
    expect(lostChance(5, 0.3)).toBeGreaterThan(lostChance(5, 0.9));
    expect(lostChance(5, 1)).toBe(0);
    // A hard play with clueless receivers: some of them get lost over many snaps.
    const p = play({ difficulty: 5 });
    p.routes.X = { points: [[5, 0], [5, 8], [15, 8]], after: 'continue' };
    installCustomPlays([p]);
    let lost = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = new Simulation(DEFAULT_RULES, { los: 25, lineToGain: 35, offense: 'home', playCall: ALL_CALLS[ALL_CALLS.length - 1], defenseCall: 'man', isConversion: false, seed }, 1, {
        offense: HOME_OFFENSE.map((e) => ({ ...e, attrs: { ...e.attrs, awareness: 0 } })),
      });
      settle(s);
      s.snap();
      lost += s.lostIds.length;
    }
    expect(lost).toBeGreaterThan(10);
  });

  it('coaches learn harder plays with more stars, a few at a time', () => {
    const plays = [play({ id: 'e1', name: 'EASY 1' }), play({ id: 'e2', name: 'EASY 2' }), play({ id: 'h1', name: 'HARD 1', difficulty: 4 }), play({ id: 'h2', name: 'HARD 2', difficulty: 4 })];
    installCustomPlays(plays);
    const L = COACHING_CONFIG.levels;
    expect(customUnlockLevel(plays[0])).toBe(1);
    expect(customUnlockLevel(plays[1])).toBeGreaterThan(1);
    expect(customUnlockLevel(plays[1])).toBeLessThan(L.starLevels[1]);
    expect(customUnlockLevel(plays[2])).toBe(L.starLevels[3]);
    expect(customUnlockLevel(plays[3])).toBeGreaterThan(L.starLevels[3]);
    expect(customUnlockLevel(plays[3])).toBeLessThan(L.starLevels[4]);
    const rookie = knownPlays(coach(1));
    expect(rookie).toContain('EASY 1');
    expect(rookie).not.toContain('HARD 1');
    expect(knownPlays(coach(5))).toEqual(expect.arrayContaining(['EASY 1', 'EASY 2', 'HARD 1', 'HARD 2']));
    expect(nextPlayUnlock(coach(1))).not.toBeNull();
  });

  it('custom handoff plays join the run book once unlocked', () => {
    installCustomPlays([{ ...fromBuiltIn(RUN_CALLS[1], 'r'), name: 'MY SWEEP', difficulty: 1 }]);
    expect(knownRunPlays(coach(1))).toContain('MY SWEEP');
    expect(knownPlays(coach(5))).not.toContain('MY SWEEP');
  });
});
