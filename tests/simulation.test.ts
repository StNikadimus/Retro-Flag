import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/game/config/rules';
import { TUNING } from '../src/game/config/tuning';
import { Match } from '../src/game/sim/Match';
import { PLAY_CALLS } from '../src/game/sim/playbook';
import { Rng } from '../src/game/sim/rng';
import { Simulation } from '../src/game/sim/Simulation';
import { DT, botPlay, leadTarget, makeSim, settle, stepFor } from './helpers';

/** Moves every defender far away so a play can be tested in isolation. */
function clearDefense(sim: ReturnType<typeof makeSim>, x = 2): void {
  for (const p of sim.players) if (p.team === 'away') {
    p.pos = { x, y: p.id % 2 ? 1 : 29 };
    p.alignment = { ...p.pos };
    p.assignment = null;
  }
}

describe('play setup', () => {
  it('creates ten players, five per team, and settles into formation', () => {
    const sim = makeSim();
    expect(sim.players).toHaveLength(10);
    expect(sim.players.filter((p) => p.team === 'home')).toHaveLength(5);
    settle(sim);
    expect(sim.isSet()).toBe(true);
    const rusher = sim.players.find((p) => p.role === 'R')!;
    expect(rusher.alignment.x - sim.setup.los).toBeCloseTo(DEFAULT_RULES.rushLineDistance);
  });

  it('snaps to the QB and gives the user control of him', () => {
    const sim = makeSim();
    settle(sim);
    expect(sim.snap()).toBe(true);
    const qb = sim.qb()!;
    expect(sim.controlledId).toBe(qb.id);
    stepFor(sim, 0.5);
    expect(sim.ball.state).toBe('held');
    expect(sim.ball.holderId).toBe(qb.id);
    expect(sim.canThrow()).toBe(true);
  });

  it('moves all ten players after the snap', () => {
    const sim = makeSim();
    settle(sim);
    sim.snap();
    const start = sim.players.map((p) => ({ ...p.pos }));
    stepFor(sim, 2.4); // the rusher waits for the rush delay first
    sim.players.forEach((p, i) => {
      const moved = Math.hypot(p.pos.x - start[i].x, p.pos.y - start[i].y);
      expect(moved, `${p.role} should move`).toBeGreaterThan(0.5);
    });
  });
});

describe('quarterback control', () => {
  it('runs forward automatically but never crosses the line of scrimmage', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    const qb = sim.qb()!;
    const x0 = qb.pos.x;
    stepFor(sim, 1);
    expect(qb.pos.x).toBeGreaterThan(x0);
    stepFor(sim, 5);
    expect(qb.pos.x).toBeLessThan(sim.setup.los);
  });

  it('moves laterally toward a swipe target smoothly', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    const qb = sim.qb()!;
    stepFor(sim, 0.3);
    const y0 = qb.pos.y;
    sim.nudgeLateral(-5);
    sim.step(DT);
    expect(Math.abs(qb.pos.y - y0)).toBeLessThan(0.3); // no teleport
    stepFor(sim, 1.5);
    expect(qb.pos.y).toBeCloseTo(y0 - 5, 0);
  });

  it('ends the play when the pass clock expires', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    stepFor(sim, 8, () => sim.phase === 'dead');
    expect(sim.result?.kind).toBe('passClock');
  });
});

describe('passing, catching and control transfer', () => {
  it('completes a pass to an open receiver and transfers control to him', () => {
    const sim = makeSim({ play: 0 });
    clearDefense(sim);
    settle(sim);
    sim.snap();
    stepFor(sim, 1.2);
    const target = sim.players.find((p) => p.role === 'Y')!;
    expect(sim.throwTo(leadTarget(sim, target))).toBe(true);
    expect(sim.ball.state).toBe('air');
    let caughtBy: number | null = null;
    for (let i = 0; i < 240 && caughtBy === null && sim.phase === 'live'; i++) {
      sim.step(DT);
      for (const e of sim.drainEvents()) if (e.type === 'controlTransfer') caughtBy = e.playerId;
    }
    expect(caughtBy).not.toBeNull();
    expect(sim.controlledId).toBe(caughtBy);
    const carrier = sim.controlled()!;
    expect(carrier.role).not.toBe('QB');
    expect(sim.isUserControllable(carrier)).toBe(true);
    // The new carrier responds to swipes immediately.
    const y0 = carrier.pos.y;
    sim.nudgeLateral(4);
    stepFor(sim, 0.8, () => sim.phase !== 'live');
    expect(carrier.pos.y).toBeGreaterThan(y0 + 2);
  });

  it('scores a touchdown when the carrier reaches the end zone', () => {
    const sim = makeSim({ los: 45 });
    clearDefense(sim, 1);
    settle(sim);
    sim.snap();
    stepFor(sim, 1.0);
    const r = sim.players.find((p) => p.role === 'X')!;
    sim.throwTo(leadTarget(sim, r));
    stepFor(sim, 10, () => sim.phase === 'dead');
    expect(sim.result?.kind).toBe('touchdown');
    expect(sim.result?.team).toBe('home');
  });

  it('throws to empty grass are incomplete and do not transfer control', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    stepFor(sim, 0.6);
    const qb = sim.qb()!;
    for (const p of sim.players) if (p.team === 'home' && p !== qb) { p.pos = { x: 1, y: 1 }; p.route = null; }
    sim.throwTo({ x: qb.pos.x + 8, y: 15 });
    stepFor(sim, 3, () => sim.phase === 'dead');
    expect(sim.result?.kind).toBe('incomplete');
    expect(sim.controlledId).toBe(qb.id);
  });

  it('the trajectory preview matches the real ball flight', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    stepFor(sim, 0.6);
    const qb = sim.qb()!;
    const target = { x: qb.pos.x + 20, y: 15 };
    const preview = sim.previewThrow(target)!;
    sim.throwTo(target);
    // Remove receivers so nothing catches it.
    for (const p of sim.players) if (p.team === 'home' && p !== qb) p.pos = { x: 1, y: 1 };
    sim.ball.attempted = new Set(sim.players.map((p) => p.id));
    const flown = [];
    for (let i = 0; i < preview.points.length * 3 && sim.ball.state === 'air'; i++) {
      sim.step(DT);
      if (i % 3 === 0) flown.push({ ...sim.ball.pos });
    }
    for (let i = 0; i < Math.min(flown.length, preview.points.length); i++) {
      expect(flown[i].x).toBeCloseTo(preview.points[i].x, 3);
      expect(flown[i].z).toBeCloseTo(preview.points[i].z, 3);
    }
  });

  it('defenders sitting on the ball can intercept', () => {
    let interceptions = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const sim = makeSim({ seed });
      settle(sim);
      sim.snap();
      stepFor(sim, 0.6);
      const qb = sim.qb()!;
      const target = { x: qb.pos.x + 14, y: 15 };
      const lb = sim.players.find((p) => p.role === 'LB')!;
      for (const p of sim.players) if (p.team === 'home' && p !== qb) p.pos = { x: 1, y: 1 };
      lb.pos = { ...target };
      sim.throwTo(target);
      stepFor(sim, 3, () => sim.ball.state !== 'air');
      if (sim.intercepted) {
        interceptions++;
        expect(sim.carrier()?.team).toBe('away');
        expect(sim.controlledId).toBeNull();
        stepFor(sim, 20, () => sim.phase === 'dead');
        expect(sim.phase).toBe('dead');
        expect(sim.result?.intercepted).toBe(true);
      }
    }
    expect(interceptions).toBeGreaterThan(3);
  });
});

describe('diving catches', () => {
  it('a receiver dives for a ball just out of reach, and a diving catch ends the play where he lands', () => {
    let dives = 0;
    let diveCatches = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const sim = makeSim({ seed });
      clearDefense(sim);
      settle(sim);
      sim.snap();
      stepFor(sim, 0.5);
      const qb = sim.qb()!;
      const y = sim.players.find((p) => p.role === 'Y')!;
      // Freeze the receiver's route and throw 5.2 yards beside him: too far to reach on foot while the ball flies.
      for (const p of sim.players) if (p.team === 'home' && p !== qb && p !== y) p.pos = { x: 1, y: 1 };
      y.route = null;
      y.pos = { x: qb.pos.x + 12, y: 12 };
      y.vel = { x: 0, y: 0 };
      sim.throwTo({ x: y.pos.x, y: y.pos.y + 5.2 });
      let dived = false;
      for (let i = 0; i < 300 && sim.phase === 'live'; i++) {
        sim.step(DT);
        for (const e of sim.drainEvents()) if (e.type === 'dive' && e.playerId === y.id) dived = true;
      }
      if (dived) dives++;
      if (sim.result?.kind === 'diveCatch') {
        diveCatches++;
        expect(sim.result.completed).toBe(true);
      }
    }
    expect(dives).toBeGreaterThan(50);
    expect(diveCatches).toBeGreaterThan(15);
  });

  it('a ball within normal reach does not cause a dive', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    stepFor(sim, 0.5);
    const qb = sim.qb()!;
    const y = sim.players.find((p) => p.role === 'Y')!;
    for (const p of sim.players) if (p.team === 'home' && p !== qb && p !== y) p.pos = { x: 1, y: 1 };
    y.route = null;
    y.pos = { x: qb.pos.x + 12, y: 12 };
    y.vel = { x: 0, y: 0 };
    sim.throwTo({ ...y.pos });
    let dived = false;
    for (let i = 0; i < 200 && sim.phase === 'live' && sim.ball.state === 'air'; i++) {
      sim.step(DT);
      for (const e of sim.drainEvents()) if (e.type === 'dive') dived = true;
    }
    expect(dived).toBe(false);
  });
});

describe('flag pulling, dipping and spinning', () => {
  it('a defender next to the carrier pulls his flag and ends the play', () => {
    const sim = makeSim();
    settle(sim);
    sim.snap();
    stepFor(sim, 0.5);
    const qb = sim.qb()!;
    const r = sim.players.find((p) => p.role === 'R')!;
    r.pos = { x: qb.pos.x + 0.5, y: qb.pos.y };
    stepFor(sim, 3, () => sim.phase === 'dead');
    expect(sim.result?.kind).toBe('sack');
    expect(qb.hasFlags).toBe(false);
  });

  it('flags cannot be pulled from an unrealistic distance', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    stepFor(sim, 0.5);
    const qb = sim.qb()!;
    const r = sim.players.find((p) => p.role === 'R')!;
    r.pos = { x: qb.pos.x - 3, y: qb.pos.y };
    r.vel = { x: 0, y: 0 };
    r.assignment = null;
    stepFor(sim, 0.3);
    expect(sim.phase).toBe('live');
  });

  it('dipping drains energy, regenerates after release and stops at zero', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    stepFor(sim, 0.4);
    sim.dipHeld = true;
    stepFor(sim, 0.5);
    expect(sim.controlled()!.dipping).toBe(true);
    const mid = sim.energy;
    expect(mid).toBeLessThan(1);
    stepFor(sim, 3);
    expect(sim.energy).toBe(0);
    expect(sim.controlled()!.dipping).toBe(false);
    sim.dipHeld = false;
    stepFor(sim, 1.5);
    expect(sim.energy).toBeGreaterThan(0.2);
  });

  it('dipping and spinning reduce flag pull success but never make the carrier immune', () => {
    const rates = (dip: boolean, spin: boolean): number => {
      let pulled = 0;
      for (let seed = 1; seed <= 150; seed++) {
        const sim = makeSim({ seed });
        settle(sim);
        sim.snap();
        stepFor(sim, 0.4);
        const qb = sim.qb()!;
        sim.dipHeld = dip;
        if (spin) sim.requestSpin();
        sim.step(DT);
        const r = sim.players.find((p) => p.role === 'R')!;
        r.pos = { x: qb.pos.x + 0.6, y: qb.pos.y };
        r.pullCooldown = 0;
        sim.step(DT);
        if (sim.phase === 'dead') pulled++;
      }
      return pulled / 150;
    };
    const normal = rates(false, false);
    const dip = rates(true, false);
    const spin = rates(false, true);
    expect(dip).toBeLessThan(normal);
    expect(spin).toBeLessThan(normal);
    expect(dip).toBeGreaterThan(0);
    expect(spin).toBeGreaterThan(0);
  });

  it('spin has a cooldown', () => {
    const sim = makeSim();
    clearDefense(sim);
    settle(sim);
    sim.snap();
    stepFor(sim, 0.4);
    expect(sim.requestSpin()).toBe(true);
    expect(sim.requestSpin()).toBe(false);
    stepFor(sim, TUNING.spin.cooldown + 0.1);
    expect(sim.requestSpin()).toBe(true);
  });
});

describe('reliability', () => {
  it('300 bot-played plays always end, with a mix of outcomes', () => {
    const rng = new Rng(42);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 300; i++) {
      const sim = makeSim({
        seed: i + 1,
        play: i % PLAY_CALLS.length,
        defense: i % 2 ? 'man' : 'cover2',
        los: [15, 25, 40, 50][i % 4],
      });
      botPlay(sim, rng);
      expect(sim.phase, `play ${i} must end`).toBe('dead');
      for (const p of sim.players) {
        expect(Number.isFinite(p.pos.x) && Number.isFinite(p.pos.y)).toBe(true);
      }
      const key = `${sim.result!.kind}${sim.result!.completed ? '+c' : ''}`;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    console.log('outcomes', counts);
    expect(counts['timeout'] ?? 0).toBe(0);
    expect(counts['incomplete'] ?? 0).toBeGreaterThan(10);
    expect((counts['flag+c'] ?? 0) + (counts['outOfBounds+c'] ?? 0)).toBeGreaterThan(30);
    expect(counts['touchdown+c'] ?? 0).toBeGreaterThan(3);
  });

  it('a whole match can be played to the final whistle', () => {
    const rng = new Rng(7);
    const match = new Match(DEFAULT_RULES, rng);
    let next: string = 'presnap';
    let plays = 0;
    const quarters = new Set<number>();
    let halftimes = 0;
    while (next !== 'final' && plays < 400) {
      quarters.add(match.half);
      if (next === 'halftime') {
        halftimes++;
        expect(match.half).toBe(2);
      }
      if (next === 'presnap') {
        const fresh = new Simulation(DEFAULT_RULES, match.setupFor(PLAY_CALLS[plays % 5], plays + 3));
        botPlay(fresh, rng);
        match.tick(fresh.time);
        next = match.resolve(fresh.result!).next;
        plays++;
      } else if (next === 'conversion') {
        match.startConversion(DEFAULT_RULES.conversions[plays % 2]);
        next = 'presnap';
      } else if (next === 'cpuDrive') {
        next = match.simulateCpuDrive().next;
      } else if (next === 'halftime') {
        match.startSecondHalf();
        quarters.add(match.half);
        next = match.simulateCpuDrive().next;
      }
    }
    console.log('final', match.homeScore, match.awayScore, 'plays', plays);
    expect(next).toBe('final');
    expect(match.half).toBe(4);
    // Four quarters, one halftime (after the 2nd).
    expect([...quarters].sort()).toEqual([1, 2, 3, 4]);
    expect(halftimes).toBe(1);
  });
});
