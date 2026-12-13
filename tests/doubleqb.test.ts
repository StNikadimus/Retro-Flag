import { describe, expect, it } from 'vitest';
import { decideSecondQb } from '../src/game/ai/offenseAI';
import { DEFAULT_RULES, type RulesConfig } from '../src/game/config/rules';
import { MatchStatsTracker } from '../src/game/career/stats';
import { Tutorial, LESSONS } from '../src/game/career/tutorial';
import { Match } from '../src/game/sim/Match';
import { ALL_CALLS, DOUBLE_QB_CALLS, QB_RUN_CALLS, RUN_CALLS, pickPlayCall, playKind } from '../src/game/sim/playbook';
import { Rng } from '../src/game/sim/rng';
import { Simulation } from '../src/game/sim/Simulation';
import type { PlayCall, SimEvent, TeamSide } from '../src/game/sim/types';
import { DT, settle, stepFor } from './helpers';

const call = (name: string): PlayCall => ALL_CALLS.find((c) => c.name === name)!;

function simFor(name: string, opts: { seed?: number; los?: number; offense?: TeamSide; rules?: RulesConfig; down?: number } = {}): Simulation {
  const los = opts.los ?? 15;
  return new Simulation(opts.rules ?? DEFAULT_RULES, {
    los,
    lineToGain: opts.offense === 'away' ? los - 20 : los + 20,
    offense: opts.offense ?? 'home',
    playCall: call(name),
    defenseCall: 'man',
    isConversion: false,
    seed: opts.seed ?? 1,
    down: opts.down ?? 1,
  });
}

/** Defenders far away and standing still, so a test is about the rules, not a flag pull. */
function clearDefense(sim: Simulation): void {
  for (const p of sim.players)
    if (p.team !== sim.setup.offense) {
      p.pos = { x: 62, y: p.id % 2 ? 2 : 28 };
      p.alignment = { ...p.pos };
      p.assignment = null;
    }
}

function snapped(sim: Simulation): void {
  settle(sim);
  sim.snap();
  stepFor(sim, 0.6, () => sim.ball.state === 'held');
}

/** Steps (collecting events) until `done` or the play ends. */
function until(sim: Simulation, seconds: number, done: () => boolean): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let i = 0; i < seconds / DT && sim.phase === 'live' && !done(); i++) {
    sim.step(DT);
    ev.push(...sim.drainEvents());
  }
  return ev;
}

/** QB pitches to the second QB, who catches it (sure hands, no defense). */
function toSecondQb(seed = 1, name = 'DOUBLE QB'): Simulation {
  const sim = simFor(name, { seed });
  snapped(sim);
  clearDefense(sim);
  const q2 = sim.secondQb()!;
  q2.attrs.catching = 1;
  stepFor(sim, 1.4);
  expect(sim.pitchTargets()).toContain(q2);
  expect(sim.requestPitch(q2.id)).toBe(true);
  until(sim, 3, () => sim.carrier() === q2);
  return sim;
}

describe('double QB', () => {
  it('the second QB drops back behind the QB (no teleport), so the first pass is a backward one', () => {
    const sim = simFor('DOUBLE QB');
    snapped(sim);
    const q2 = sim.secondQb()!;
    const qb = sim.qb()!;
    let last = { ...q2.pos };
    for (let i = 0; i < 1.4 / DT; i++) {
      sim.step(DT);
      expect(Math.hypot(q2.pos.x - last.x, q2.pos.y - last.y)).toBeLessThan(0.3);
      last = { ...q2.pos };
    }
    expect(q2.pos.x).toBeLessThan(qb.pos.x);
  });

  it('QB passes back to the second QB: he catches it, keeps passing options and the user controls him', () => {
    const sim = toSecondQb();
    const q2 = sim.secondQb()!;
    expect(sim.carrier()).toBe(q2);
    expect(sim.passes).toHaveLength(1);
    expect(sim.passes[0].forward).toBe(false);
    expect(sim.forwardPassUsed).toBe(false);
    expect(sim.passer()).toBe(q2);
    expect(sim.controlledId).toBe(q2.id);
    expect(sim.canThrow()).toBe(true);
    // He throws with his own attributes: a weaker arm reaches less far.
    const far = sim.clampAim({ x: q2.pos.x + 60, y: q2.pos.y });
    q2.attrs.throwPower = 0;
    expect(sim.clampAim({ x: q2.pos.x + 60, y: q2.pos.y }).x).toBeLessThan(far.x);
  });

  it('the second QB throws a legal forward pass to a receiver', () => {
    const sim = toSecondQb();
    const q2 = sim.secondQb()!;
    const x = sim.roleOf('home', 'X')!;
    x.attrs.catching = 1;
    const target = { x: x.pos.x + x.vel.x * 0.9, y: x.pos.y + x.vel.y * 0.9 };
    const prev = sim.previewThrow(target)!;
    expect(prev.forward).toBe(true);
    expect(prev.legal).toBe(true);
    expect(sim.throwTo(target)).toBe(true);
    expect(sim.forwardPassUsed).toBe(true);
    expect(sim.passes[1]).toMatchObject({ passerId: q2.id, forward: true });
    expect(sim.passer()).toBeNull();
  });

  it('the second QB passes back to the QB, who takes it and runs past the line', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const sim = toSecondQb(seed);
      const qb = sim.qb()!;
      qb.attrs.catching = 1;
      stepFor(sim, 0.5);
      expect(sim.pitchTargets()).toContain(qb);
      expect(sim.requestPitch(qb.id)).toBe(true);
      expect(sim.passes[1].forward).toBe(false);
      until(sim, 3, () => sim.carrier() === qb);
      if (sim.carrier() !== qb) continue;
      expect(sim.controlledId).toBe(qb.id);
      expect(sim.passer()).toBeNull(); // he runs with it now
      until(sim, 4, () => sim.crossedLos);
      expect(sim.crossedLos).toBe(true);
      expect(sim.result?.kind).not.toBe('illegalRun');
      return;
    }
    throw new Error('the QB never caught the pass back');
  });

  it('the second QB keeps it and runs (tuck), and can still pitch it back on the run', () => {
    const sim = toSecondQb();
    const q2 = sim.secondQb()!;
    expect(sim.canTuck().ok).toBe(true);
    expect(sim.requestTuck()).toBe(true);
    expect(sim.passer()).toBeNull();
    expect(sim.runnerId).toBe(q2.id);
    until(sim, 4, () => sim.crossedLos);
    expect(sim.crossedLos).toBe(true);
    expect(sim.phase).toBe('live');
    expect(sim.pitcher()).toBe(q2);
    // Past the line any forward pass is illegal; a backward one is fine.
    expect(sim.passLegality({ x: q2.pos.x + 5, y: q2.pos.y }, q2)).toMatchObject({ forward: true, ok: false });
    expect(sim.passLegality({ x: q2.pos.x - 3, y: q2.pos.y }, q2)).toMatchObject({ forward: false, ok: true });
  });

  it('blocks a second forward pass and says why', () => {
    // The QB throws forward to the second QB while he steps up, before he drops.
    const sim = simFor('DOUBLE QB');
    snapped(sim);
    clearDefense(sim);
    const q2 = sim.secondQb()!;
    const qb = sim.qb()!;
    q2.attrs.catching = 1;
    q2.route = null; // he stays ahead of the QB for this test
    q2.pos = { x: qb.pos.x + 3, y: qb.pos.y - 5 };
    expect(sim.throwTo({ x: q2.pos.x, y: q2.pos.y })).toBe(true);
    expect(sim.forwardPassUsed).toBe(true);
    until(sim, 3, () => sim.carrier() === q2);
    expect(sim.carrier()).toBe(q2);
    expect(sim.passer()).toBe(q2);
    sim.drainEvents();
    const ahead = { x: q2.pos.x + 8, y: q2.pos.y };
    expect(sim.previewThrow(ahead)).toMatchObject({ forward: true, legal: false, reason: 'Only one forward pass per play' });
    expect(sim.throwTo(ahead)).toBe(false);
    expect(sim.ball.holderId).toBe(q2.id);
    expect(sim.drainEvents()).toContainEqual({ type: 'illegalPass', playerId: q2.id, reason: 'Only one forward pass per play' });
    expect(sim.illegalPass?.reason).toBe('Only one forward pass per play');
    // Backward is still allowed.
    expect(sim.throwTo({ x: q2.pos.x - 4, y: q2.pos.y + 2 })).toBe(true);
  });

  it('blocks a forward pass from past the line of scrimmage', () => {
    const rules = { ...DEFAULT_RULES, qbMayCrossLos: true };
    const sim = simFor('VERTS', { rules });
    snapped(sim);
    clearDefense(sim);
    const qb = sim.qb()!;
    qb.pos = { x: sim.setup.los + 2, y: 15 };
    sim.step(DT);
    expect(sim.crossedLos).toBe(true);
    expect(sim.throwTo({ x: qb.pos.x + 10, y: 15 })).toBe(false);
    expect(sim.illegalPass?.reason).toBe('Forward passes only from behind the line');
    // Once the ball was past the line, even stepping back does not make it legal again.
    qb.pos = { x: sim.setup.los - 2, y: 15 };
    expect(sim.passLegality({ x: qb.pos.x + 10, y: 15 }).ok).toBe(false);
  });

  it('a backward pass is never classified (or scattered) forward, and one on the ground is dead where it lands', () => {
    const rng = new Rng(4);
    for (let i = 0; i < 40; i++) {
      const sim = simFor('DOUBLE QB', { seed: 100 + i });
      snapped(sim);
      clearDefense(sim);
      const qb = sim.qb()!;
      qb.attrs.throwAccuracy = 0; // a wild arm
      for (const p of sim.players) if (p !== qb) p.attrs.catching = 0.0001;
      const t = { x: qb.pos.x - rng.range(0, 6), y: rng.range(3, 27) };
      expect(sim.throwTo(t)).toBe(true);
      const pass = sim.passes[0];
      expect(pass.forward).toBe(false);
      expect(pass.target.x).toBeLessThanOrEqual(pass.from.x + 1e-9);
      until(sim, 4, () => false);
      if (sim.result?.kind === 'fumble') {
        expect(sim.result.spotX).toBeLessThan(sim.setup.los);
        expect(sim.result.team).toBe('home');
      }
    }
  });

  it('the AI runs double QB plays with only legal passes, and uses every option', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const sim = simFor(DOUBLE_QB_CALLS[seed % 2].name, { seed, offense: 'away', los: 35 });
      settle(sim);
      sim.snap();
      const q2 = sim.secondQb()!;
      let forwards = 0;
      for (let i = 0; i < 12 / DT && sim.phase === 'live'; i++) {
        sim.step(DT);
        for (const e of sim.drainEvents()) {
          if (e.type === 'illegalPass') throw new Error(`AI tried an illegal pass: ${e.reason}`);
          if (e.type === 'throw' && e.forward) forwards++;
          if (e.type === 'throw' && e.passerId === q2.id) kinds.add(e.forward ? 'pass' : 'pitch');
          if (e.type === 'tuck' && e.playerId === q2.id) kinds.add('run');
        }
      }
      expect(forwards).toBeLessThanOrEqual(1);
      for (const p of sim.passes.filter((x) => x.forward)) expect((p.from.x - sim.setup.los) * sim.field.dir('away')).toBeLessThan(0);
    }
    expect([...kinds].sort()).toEqual(['pass', 'pitch', 'run']);
  });

  it('the AI second QB weighs his options from the field: no forward pass once it is used', () => {
    const sim = toSecondQb();
    const q2 = sim.secondQb()!;
    sim.controlledId = null;
    expect(decideSecondQb(sim, q2).some((c) => c.kind === 'pass')).toBe(true);
    sim.forwardPassUsed = true;
    expect(decideSecondQb(sim, q2).some((c) => c.kind === 'pass')).toBe(false);
  });

  it('stats: a pitch is not a pass attempt; the second QB gets the attempt for his forward pass', () => {
    const sim = toSecondQb();
    const tracker = new MatchStatsTracker({ QB: 'qb', Y: 'y', X: 'x', Z: 'z', C: 'c' }, {});
    const evs: SimEvent[] = [{ type: 'snap' }, { type: 'throw', target: { x: 0, y: 0 }, flightTime: 0.3, passerId: sim.qb()!.id, forward: false }, { type: 'catch', playerId: sim.secondQb()!.id }];
    evs.push({ type: 'throw', target: { x: 0, y: 0 }, flightTime: 1, passerId: sim.secondQb()!.id, forward: true });
    for (const e of evs) tracker.onEvent(e, sim);
    expect(tracker.stats.qb.attempts).toBe(0);
    expect(tracker.stats.y.attempts).toBe(1);
    expect(tracker.stats.y.rushes).toBe(1);
  });
});

describe('running plays', () => {
  const RUNS = [...RUN_CALLS, ...QB_RUN_CALLS];

  it('every running play lines up in its own formation and plays out under the AI', () => {
    for (const c of RUNS) {
      for (let seed = 1; seed <= 4; seed++) {
        const sim = simFor(c.name, { seed, offense: 'away', los: 35 });
        settle(sim);
        expect(sim.isSet()).toBe(true);
        sim.snap();
        let handed = false;
        for (let i = 0; i < 14 / DT && sim.phase === 'live'; i++) {
          sim.step(DT);
          for (const e of sim.drainEvents()) {
            if (e.type === 'handoff') {
              handed = true;
              expect(sim.ball.holderId).toBe(e.playerId);
              expect(sim.carrier()?.id).toBe(e.playerId);
            }
            expect(e.type).not.toBe('illegalPass');
          }
          // The ball always has exactly one owner (or is in the air / on the ground).
          if (sim.ball.state === 'held') expect(sim.carrier()).not.toBeNull();
        }
        expect(sim.phase).toBe('dead');
        if (c.run && sim.result?.kind !== 'incomplete') expect(handed || sim.passThrown).toBe(true);
      }
    }
  });

  it('QB RUN: the QB runs from the snap past the line (designed QB run), not a sack or an illegal run', () => {
    const sim = simFor('QB RUN');
    snapped(sim);
    clearDefense(sim);
    const qb = sim.qb()!;
    expect(sim.runnerId).toBe(qb.id);
    expect(sim.canThrow()).toBe(false);
    until(sim, 4, () => sim.crossedLos);
    expect(sim.crossedLos).toBe(true);
    expect(sim.result?.kind).not.toBe('illegalRun');
    // Strict official rules: no designed QB runs, he stays in the pocket.
    const strict = simFor('QB RUN', { rules: { ...DEFAULT_RULES, designedQbRuns: false } });
    snapped(strict);
    expect(strict.passer()).toBe(strict.qb());
  });

  it('screeners stand between defenders and the ball, and defenders have to go around them', () => {
    const sim = simFor('INSIDE RUN', { seed: 3 });
    snapped(sim);
    const runner = sim.designedRunner()!;
    stepFor(sim, 0.8);
    expect(sim.requestHandoff(runner.id)).toBe(true);
    until(sim, 3, () => sim.carrier() === runner);
    stepFor(sim, 0.6);
    const screener = sim.roleOf('home', 'Y')!;
    expect(screener.route?.after).toBe('screen');
    const near = Math.min(...sim.opponentsOf(screener).map((o) => Math.hypot(o.pos.x - screener.pos.x, o.pos.y - screener.pos.y)));
    expect(near).toBeLessThan(4);
  });

  it('the AI runner reads lanes: some runs go nowhere, some break big', () => {
    const gains: number[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const sim = simFor(RUN_CALLS[seed % RUN_CALLS.length].name, { seed, offense: 'away', los: 35 });
      settle(sim);
      sim.snap();
      stepFor(sim, 14, () => sim.phase === 'dead');
      const r = sim.result!;
      if (r.kind === 'incomplete' || r.intercepted || sim.forwardPassUsed) continue;
      gains.push((r.spotX - sim.setup.los) * sim.field.dir('away'));
    }
    expect(gains.length).toBeGreaterThan(20);
    expect(gains.some((g) => g <= 2)).toBe(true);
    expect(gains.some((g) => g >= 6)).toBe(true);
  });

  it('downs and yardage: a run is spotted where it ends', () => {
    const match = new Match(DEFAULT_RULES, new Rng(1));
    match.startHomeDrive();
    const los = match.los;
    const out = match.resolve({ kind: 'flag', team: 'home', spotX: los + match.field.dir('home') * 4, completed: false, intercepted: false, carrierName: 'R' });
    expect(match.los).toBe(los + match.field.dir('home') * 4);
    expect(match.down).toBe(2);
    expect(out.tone).toBe('good');
  });

  it('play picks: runs and double QB plays only where runs are allowed, every kind gets called', () => {
    const rng = new Rng(9);
    const seen = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const p = pickPlayCall(rng, true, 0.4, -1);
      seen.add(playKind(ALL_CALLS[p.index]));
    }
    expect([...seen].sort()).toEqual(['doubleQb', 'pass', 'run']);
    for (let i = 0; i < 300; i++) expect(playKind(ALL_CALLS[pickPlayCall(rng, false, 0.4, -1).index])).toBe('pass');
  });

  it('changing the play before the snap moves players to the new formation by jogging', () => {
    const sim = simFor('VERTS');
    settle(sim);
    const y = sim.roleOf('home', 'Y')!;
    const before = { ...y.pos };
    sim.setPlayCall(call('RB HANDOFF'));
    sim.step(DT);
    expect(Math.hypot(y.pos.x - before.x, y.pos.y - before.y)).toBeLessThan(0.3);
    settle(sim);
    expect(sim.isSet()).toBe(true);
    expect(y.pos.y).toBeCloseTo(15, 0);
  });
});

describe('tutorial lessons', () => {
  it('multi-step lessons need every step in the same play; wrong actions do not count', () => {
    const t = new Tutorial(['dqbPass']);
    expect(t.lesson?.id).toBe('dqbPass');
    expect(t.signal('throw')).toBe(false);
    expect(t.signal('toQb2')).toBe(true);
    expect(t.justDone).toBeNull();
    t.nextPlay(); // the play ended without the second step: start over
    expect(t.signal('qb2Catch')).toBe(true);
    expect(t.justDone).toBeNull();
    expect(t.signal('toQb2')).toBe(true);
    expect(t.justDone).toBe('2ND QB THROWS');
    t.nextPlay();
    expect(t.finished).toBe(true);
    expect(t.completed).toEqual(['dqbPass']);
  });

  it('the challenge counts steps across plays; every new lesson names a real play', () => {
    const t = new Tutorial(['challenge']);
    t.signal('handoff');
    t.nextPlay();
    t.signal('toQb2');
    t.nextPlay();
    expect(t.signal('touchdown')).toBe(true);
    expect(t.justDone).toBe('CHALLENGE');
    for (const l of LESSONS) if (l.play) expect(ALL_CALLS.some((c) => c.name === l.play)).toBe(true);
  });
});
