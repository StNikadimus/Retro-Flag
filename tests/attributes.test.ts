import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fatigueFor, withFatigue } from '../src/game/config/attributes';
import { DEFAULT_RULES } from '../src/game/config/rules';
import { ATTR_KEYS, type AttrKey } from '../src/game/career/config';
import { newCareer, simOffense, toSimAttributes } from '../src/game/career/career';
import { MatchCoaching } from '../src/game/career/coaching/playcalling';
import { parsePool } from '../src/game/career/pool';
import { applyUpgrade } from '../src/game/career/progression';
import { PLAY_CALLS } from '../src/game/sim/playbook';
import { Simulation } from '../src/game/sim/Simulation';
import { AWAY_DEFENSE, HOME_OFFENSE } from '../src/game/sim/teams';
import type { Attributes, DefenseCallName, Player } from '../src/game/sim/types';
import { DT, leadTarget, settle, stepFor } from './helpers';

/** Optional: PROBE_OUT=file writes the measured numbers for a balance check. */
const log = (...a: unknown[]) => process.env.PROBE_OUT && appendFileSync(process.env.PROBE_OUT, a.map(String).join(' ') + '\n');

type Ratings = Partial<Record<AttrKey, number>>;
const rated = (r: Ratings = {}): Attributes => toSimAttributes(Object.fromEntries(ATTR_KEYS.map((k) => [k, r[k] ?? 60])) as Record<AttrKey, number>);

/** A play with career-rated rosters; `off`/`def` set ratings per role. */
function ratedSim(opts: { off?: Record<string, Ratings>; def?: Record<string, Ratings>; seed?: number; defense?: DefenseCallName } = {}): Simulation {
  return new Simulation(
    DEFAULT_RULES,
    { los: 15, lineToGain: 35, offense: 'home', playCall: PLAY_CALLS[0], defenseCall: opts.defense ?? 'man', isConversion: false, seed: opts.seed ?? 1 },
    1,
    {
      offense: HOME_OFFENSE.map((e) => ({ ...e, attrs: rated(opts.off?.[e.role]) })),
      defense: AWAY_DEFENSE.map((e) => ({ ...e, attrs: rated(opts.def?.[e.role]) })),
    },
  );
}

const role = (sim: Simulation, r: string) => sim.players.find((p) => p.role === r)!;
function clearDefense(sim: Simulation): void {
  for (const p of sim.players)
    if (p.team === 'away') {
      p.pos = { x: 2, y: p.id % 2 ? 1 : 29 };
      p.alignment = { ...p.pos };
      p.assignment = null;
    }
}
const goRoute = (p: Player, sim: Simulation, waypoints: { x: number; y: number }[]) => {
  p.route = { name: 'test', waypoints, index: 0, after: 'sit', lastDir: { x: sim.field.dir('home'), y: 0 } };
};

/** Snaps and lets receiver Y run a straight 40-yard line from a standing start; returns yards after `seconds` and the speed then. */
function sprint(r: Ratings, seconds: number): { yards: number; speed: number } {
  const sim = ratedSim({ off: { Y: r } });
  clearDefense(sim);
  settle(sim);
  sim.snap();
  const y = role(sim, 'Y');
  y.vel = { x: 0, y: 0 };
  const start = { ...y.pos };
  goRoute(y, sim, [{ x: y.pos.x + sim.field.dir('home') * 40, y: y.pos.y }]);
  stepFor(sim, seconds);
  return { yards: Math.hypot(y.pos.x - start.x, y.pos.y - start.y), speed: Math.hypot(y.vel.x, y.vel.y) };
}

describe('speed and acceleration move players on the field', () => {
  it('30, 50, 70 and 90 speed: clearly different, but 90 is not twice as fast as 30', () => {
    const d = [30, 50, 70, 90].map((s) => sprint({ speed: s }, 3).yards);
    log('3s sprint by speed 30/50/70/90:', d.map((x) => x.toFixed(1)).join(' '));
    for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThan(d[i - 1] + 1);
    expect(d[3] / d[0]).toBeGreaterThan(1.2);
    expect(d[3] / d[0]).toBeLessThan(1.6);
  });

  it('acceleration: the quick starter leads early, the faster player passes him later', () => {
    const quick = { speed: 55, acceleration: 95 };
    const fast = { speed: 95, acceleration: 30 };
    const early = [sprint(quick, 0.3).yards, sprint(fast, 0.3).yards];
    const late = [sprint(quick, 3).yards, sprint(fast, 3).yards];
    log('quick vs fast at 0.3s:', early.map((x) => x.toFixed(2)), 'at 3s:', late.map((x) => x.toFixed(1)));
    expect(early[0]).toBeGreaterThan(early[1]);
    expect(late[1]).toBeGreaterThan(late[0]);
  });
});

/** Y runs 8 yards upfield, then cuts 90° toward the sideline. Returns how far past the cut he carries (yards). */
function cutOvershoot(r: Ratings): number {
  const sim = ratedSim({ off: { Y: r } });
  clearDefense(sim);
  settle(sim);
  sim.snap();
  const y = role(sim, 'Y');
  const d = sim.field.dir('home');
  const cutX = y.pos.x + d * 8;
  goRoute(y, sim, [{ x: cutX, y: y.pos.y }, { x: cutX, y: y.pos.y > 15 ? y.pos.y - 12 : y.pos.y + 12 }]);
  let far = 0;
  stepFor(sim, 3, () => {
    far = Math.max(far, (y.pos.x - cutX) * d);
    return false;
  });
  return far;
}

describe('agility and route running', () => {
  it('a low-agility receiver carries more momentum through a cut', () => {
    const low = cutOvershoot({ agility: 25, awareness: 80 });
    const high = cutOvershoot({ agility: 90, awareness: 80 });
    log('cut overshoot agility 25 vs 90:', low.toFixed(2), high.toFixed(2));
    expect(low).toBeGreaterThan(high + 0.3);
  });

  it('a sloppy route runner (low awareness) cuts early and rounds the route off', () => {
    const sloppy = cutOvershoot({ agility: 60, awareness: 20 });
    const crisp = cutOvershoot({ agility: 60, awareness: 95 });
    log('deepest point past the cut awareness 20 vs 95:', sloppy.toFixed(2), crisp.toFixed(2));
    // The crisp runner goes all the way to the break point; the sloppy one turns before it.
    expect(crisp).toBeGreaterThan(sloppy + 0.3);
  });
});

describe('throwing', () => {
  it('throw power: longer maximum throw and a faster ball', () => {
    const weak = ratedSim({ off: { QB: { throwPower: 30 } } });
    const strong = ratedSim({ off: { QB: { throwPower: 90 } } });
    for (const s of [weak, strong]) {
      settle(s);
      s.snap();
      stepFor(s, 0.5);
    }
    const far = (s: Simulation) => {
      const qb = s.qb()!;
      const aim = s.clampAim({ x: qb.pos.x + 80, y: qb.pos.y });
      return aim.x - qb.pos.x;
    };
    expect(far(strong)).toBeGreaterThan(far(weak) + 15);
    // A weak arm cannot throw across the field; a strong one still goes deep.
    expect(far(weak)).toBeLessThan(28);
    expect(far(strong)).toBeGreaterThan(42);
    expect(strong.throwSpeed()).toBeGreaterThan(weak.throwSpeed());
    // Same 20-yard target: the strong arm gets it there sooner.
    const flight = (s: Simulation) => {
      const qb = s.qb()!;
      s.throwTo({ x: qb.pos.x + 20, y: qb.pos.y });
      return s.ball.flightTime;
    };
    expect(flight(strong)).toBeLessThan(flight(weak));
  });

  it('throw accuracy: weak passers miss the aim point by more, and more on long throws', () => {
    const miss = (acc: number, yards: number) => {
      let total = 0;
      for (let seed = 1; seed <= 120; seed++) {
        const s = ratedSim({ off: { QB: { throwing: acc } }, seed });
        clearDefense(s);
        settle(s);
        s.snap();
        stepFor(s, 0.5);
        const qb = s.qb()!;
        const aim = { x: qb.pos.x + yards, y: 15 };
        s.throwTo(aim);
        total += Math.hypot(s.ball.target!.x - aim.x, s.ball.target!.y - aim.y);
      }
      return total / 120;
    };
    const r = { lowShort: miss(25, 8), lowLong: miss(25, 30), highShort: miss(90, 8), highLong: miss(90, 30) };
    log('average miss (yards):', JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.toFixed(2)]))));
    expect(r.lowLong).toBeGreaterThan(r.highLong * 2);
    expect(r.lowLong).toBeGreaterThan(r.lowShort * 2);
    expect(r.highShort).toBeGreaterThan(0); // never perfectly on the spot
  });

  it('pressure: a defender in the QB’s face adds scatter, less for an aware QB', () => {
    const spread = (awareness: number, pressured: boolean) => {
      const s = ratedSim({ off: { QB: { throwing: 60, awareness } } });
      clearDefense(s);
      settle(s);
      s.snap();
      const qb = s.qb()!;
      if (pressured) role(s, 'R').pos = { x: qb.pos.x + 1, y: qb.pos.y };
      return s.throwSpread(qb, 20);
    };
    expect(spread(50, true)).toBeGreaterThan(spread(50, false) * 1.5);
    expect(spread(20, true)).toBeGreaterThan(spread(95, true));
  });
});

/** Completion rate on a ball thrown right at a standing receiver; `contested` puts a defender next to him. */
function catchRate(catching: number, contested: boolean, seeds = 200): number {
  let caught = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const s = ratedSim({ off: { Y: { catching } }, seed });
    clearDefense(s);
    settle(s);
    s.snap();
    stepFor(s, 0.6);
    const y = role(s, 'Y');
    y.route = null;
    y.vel = { x: 0, y: 0 };
    if (contested) {
      const cb = role(s, 'CB1');
      cb.pos = { x: y.pos.x + 0.5, y: y.pos.y + 0.3 };
      cb.assignment = null;
    }
    s.throwTo({ ...y.pos });
    stepFor(s, 4, () => s.phase !== 'live' || s.ball.state === 'held');
    if (s.ball.state === 'held' && s.ball.holderId === y.id) caught++;
  }
  return caught / seeds;
}

describe('catching', () => {
  it('better hands catch more, open and contested; nobody catches everything or nothing', () => {
    const r = { lowOpen: catchRate(25, false), highOpen: catchRate(90, false), lowCont: catchRate(25, true), highCont: catchRate(90, true) };
    log('catch rate:', JSON.stringify(r));
    expect(r.highOpen).toBeGreaterThan(r.lowOpen);
    expect(r.highCont).toBeGreaterThan(r.lowCont + 0.1);
    expect(r.lowOpen).toBeGreaterThan(0.5); // weak hands still catch an easy ball most of the time
    expect(r.highCont).toBeLessThan(0.95); // contested balls are never automatic
    expect(r.lowCont).toBeGreaterThan(0.05);
  });
});

describe('defense', () => {
  it('flag pulling: good pullers end the play more often from the same spot', () => {
    const pullRate = (pulling: number) => {
      let pulled = 0;
      const n = 200;
      for (let seed = 1; seed <= n; seed++) {
        // A pinpoint passer, so the test is only about the pull.
        const s = ratedSim({ off: { QB: { throwing: 100 } }, def: { LB: { flagPulling: pulling } }, seed });
        clearDefense(s);
        settle(s);
        s.snap();
        stepFor(s, 0.6);
        const y = role(s, 'Y');
        y.route = null;
        y.vel = { x: 0, y: 0 };
        s.throwTo({ ...y.pos });
        stepFor(s, 4, () => s.phase !== 'live' || s.ball.state === 'held');
        if (s.ball.holderId !== y.id) continue;
        const lb = role(s, 'LB');
        lb.pos = { x: y.pos.x + 0.9, y: y.pos.y };
        lb.vel = { x: 0, y: 0 };
        for (const p of s.players) if (p.team === 'away' && p !== lb) p.pos = { x: 1, y: 1 };
        s.step(DT);
        if (s.result?.kind === 'flag') pulled++;
      }
      return pulled / n;
    };
    const low = pullRate(20);
    const high = pullRate(95);
    log('single pull attempt success, pulling 20 vs 95:', low, high);
    expect(high).toBeGreaterThan(low + 0.1);
    expect(low).toBeGreaterThan(0.05);
  });

  it('coverage: throws at a receiver covered by an aware cornerback are completed less often', () => {
    const completion = (awareness: number) => {
      let done = 0;
      const n = 160;
      for (let seed = 1; seed <= n; seed++) {
        const s = ratedSim({ def: { CB1: { awareness, speed: 70 }, CB2: { awareness, speed: 70 } }, off: { X: { speed: 70, catching: 70 }, QB: { throwing: 80 } }, seed });
        settle(s);
        s.snap();
        const x = role(s, 'X');
        stepFor(s, 1.6);
        if (!s.canThrow()) continue;
        s.throwTo(leadTarget(s, x));
        stepFor(s, 4, () => s.phase !== 'live' || s.ball.state === 'held');
        if (s.ball.state === 'held' && s.ball.holderId === x.id) done++;
      }
      return done / n;
    };
    const low = completion(15);
    const high = completion(95);
    log('completion vs man coverage, CB awareness 15 vs 95:', low, high);
    expect(low).toBeGreaterThan(high + 0.05);
  });

  it('awareness: defenders react to the throw sooner', () => {
    const react = (awareness: number) => {
      const s = ratedSim({ def: { CB1: { awareness } } });
      settle(s);
      s.snap();
      stepFor(s, 1);
      const qb = s.qb()!;
      s.throwTo({ x: qb.pos.x + 15, y: 15 });
      // Man coverage may move him to another spot: find him by his rating.
      return s.players.find((p) => p.team === 'away' && p.attrs.awareness === rated({ awareness }).awareness)!.reactTimer;
    };
    expect(react(20)).toBeGreaterThan(react(95) + 0.15);
  });
});

describe('AI uses individual strengths', () => {
  it('man coverage puts the best cover man on the most dangerous receiver', () => {
    const s = ratedSim({
      off: { X: { speed: 40, catching: 40 }, Z: { speed: 95, catching: 90 } },
      def: { CB1: { speed: 95, awareness: 90 }, CB2: { speed: 35, awareness: 30 } },
    });
    const best = s.players.find((p) => p.team === 'away' && p.attrs.speed === rated({ speed: 95, awareness: 90 }).speed)!;
    expect(best.assignment?.kind).toBe('man');
    if (best.assignment?.kind === 'man') expect(s.byId(best.assignment.targetId)!.role).toBe('Z');
  });

  it('your defenders change the opponent’s simulated drives', () => {
    const coach = (pulling: number, awareness: number, defSpeed: number) =>
      new MatchCoaching(null, null, { overall: 0, offense: 0, defense: 0, pairs: [] } as never, { name: 'X', strength: 0.5 }, { speed: 0.5, catching: 0.5, agility: 0.5, accuracy: 0.5, power: 0.5, pulling, awareness, defSpeed }, 1);
    const ctx = { down: 1, toGo: 10, toGoal: 50, clock: 100 };
    const weak = coach(0.2, 0.2, 0.2).play(ctx);
    const strong = coach(0.9, 0.9, 0.9).play(ctx);
    expect(strong.stop).toBeGreaterThan(weak.stop);
    expect(strong.int).toBeGreaterThan(weak.int);
    expect(strong.gain).toBeLessThan(weak.gain);
  });
});

describe('stamina and fatigue', () => {
  it('long runs tire low-stamina players more, and tired players are slower on the field', () => {
    expect(fatigueFor(60, 0.2)).toBeGreaterThan(fatigueFor(60, 0.9));
    expect(fatigueFor(15, 0.5)).toBeLessThan(0.15); // one short run is not exhausting
    const fresh = rated({ speed: 80 });
    const tired = withFatigue(fresh, 0.8);
    expect(tired.speed).toBeLessThan(fresh.speed);
    expect(tired.speed).toBeGreaterThan(fresh.speed * 0.85);
    // Built-in players without stamina never tire.
    expect(withFatigue(HOME_OFFENSE[0].attrs, 1)).toBe(HOME_OFFENSE[0].attrs);
  });
});

describe('upgrades change the very next play', () => {
  it('an upgraded speed rating makes the player faster on the field at once', () => {
    const pool = parsePool({
      format: 'retro-flag-player-pool',
      teams: [],
      players: ['QB', 'C', 'WR', 'SLOT', 'WR'].map((pos, i) => ({
        id: `p${i}`,
        firstName: 'T',
        lastName: `P${i}`,
        number: i + 1,
        position: pos,
        potential: 90,
        attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, { cur: 50, max: 99 }])),
      })),
    });
    let c = newCareer(pool, { name: 'T', abbr: 'T', color: '#fff' }, 3);
    c = { ...c, lineup: { QB: 'p0', C: 'p1', X: 'p2', Y: 'p3', Z: 'p4' } };
    const before = simOffense(c, pool)!.entries.find((e) => e.role === 'Y')!.attrs;
    const p3 = pool.players.find((p) => p.id === 'p3')!;
    let prog = { ...(c.progress.p3 ?? { level: 1, xp: 0, points: 0, upgrades: {} }), points: 40 } as (typeof c.progress)[string];
    for (let i = 0; i < 20; i++) prog = applyUpgrade(p3, prog, 'speed');
    c = { ...c, progress: { ...c.progress, p3: prog } };
    const after = simOffense(c, pool)!.entries.find((e) => e.role === 'Y')!.attrs;
    expect(after.speed).toBeGreaterThan(before.speed);
    // The next play built from the career uses it: Y outruns his old self.
    const run = (attrs: Attributes) => {
      const s = new Simulation(DEFAULT_RULES, { los: 15, lineToGain: 35, offense: 'home', playCall: PLAY_CALLS[0], defenseCall: 'man', isConversion: false, seed: 1 }, 1, {
        offense: HOME_OFFENSE.map((e) => ({ ...e, attrs: e.role === 'Y' ? attrs : rated() })),
        defense: AWAY_DEFENSE.map((e) => ({ ...e, attrs: rated() })),
      });
      clearDefense(s);
      settle(s);
      s.snap();
      const y = role(s, 'Y');
      const x0 = y.pos.x;
      goRoute(y, s, [{ x: y.pos.x + 40, y: y.pos.y }]);
      stepFor(s, 3);
      return y.pos.x - x0;
    };
    expect(run(after)).toBeGreaterThan(run(before) + 1);
  });
});
