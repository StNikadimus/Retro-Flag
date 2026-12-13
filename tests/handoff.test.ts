import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/game/config/rules';
import { TUNING } from '../src/game/config/tuning';
import { HANDOFF_THRESHOLD, evaluateHandoff } from '../src/game/ai/offenseAI';
import { MatchStatsTracker } from '../src/game/career/stats';
import { Match } from '../src/game/sim/Match';
import { ALL_CALLS, PLAY_CALLS, RUN_CALLS, isRunCall, pickPlayCall } from '../src/game/sim/playbook';
import { Rng } from '../src/game/sim/rng';
import { Simulation } from '../src/game/sim/Simulation';
import type { PlaySetup, SimEvent, TeamSide } from '../src/game/sim/types';
import { DT, makeSim, settle, stepFor } from './helpers';

/** A snapped play with the ball in the QB's hands. */
function live(opts: Parameters<typeof makeSim>[0] = {}): Simulation {
  const sim = makeSim(opts);
  settle(sim);
  sim.snap();
  stepFor(sim, 0.5, () => sim.ball.state === 'held');
  return sim;
}

/** Steps until the handoff ends (or the play does), checking the ball has exactly one owner every step. */
function runHandoff(sim: Simulation, seconds = 4): SimEvent[] {
  const events: SimEvent[] = [];
  const qb = sim.qb()!;
  for (let i = 0; i < seconds / DT && sim.phase === 'live'; i++) {
    const before = sim.handoff;
    sim.step(DT);
    events.push(...sim.drainEvents());
    const b = sim.ball;
    if (sim.phase === 'live') {
      expect(b.state).toBe('held');
      // Before and during the exchange the QB owns it; after it, the runner.
      if (sim.handoff || (before && !sim.runnerId)) expect(b.holderId).toBe(qb.id);
    }
    if (!sim.handoff && before) break;
  }
  return events;
}

const types = (e: SimEvent[]) => e.map((x) => x.type);

function setupFor(offense: TeamSide, los: number, lineToGain: number, seed = 1, down = 1): PlaySetup {
  return { los, lineToGain, offense, playCall: PLAY_CALLS[2], defenseCall: 'man', isConversion: false, seed, down };
}

describe('handoff targets', () => {
  it('offers only teammates near the QB, never the QB or a defender', () => {
    const sim = live();
    const qb = sim.qb()!;
    const t = sim.handoffTargets();
    expect(t.length).toBeGreaterThan(0);
    for (const p of t) {
      expect(p.team).toBe(qb.team);
      expect(p).not.toBe(qb);
      expect(Math.hypot(p.pos.x - qb.pos.x, p.pos.y - qb.pos.y)).toBeLessThanOrEqual(TUNING.handoff.maxRange);
    }
    expect(sim.requestHandoff(sim.players.find((p) => p.team !== qb.team)!.id)).toBe(false);
    expect(sim.requestHandoff(qb.id)).toBe(false);
  });

  it('receivers far downfield drop off the list', () => {
    const sim = live({ play: 0 }); // verticals: everyone runs deep
    const d = sim.field.dir('home');
    stepFor(sim, 3, () => sim.phase !== 'live');
    for (const p of sim.handoffTargets()) expect((p.pos.x - sim.setup.los) * d).toBeLessThanOrEqual(TUNING.handoff.maxPastLos);
  });

  it('no handoffs from a no-run zone (5 yards before midfield or the goal line)', () => {
    const f = makeSim().field;
    const nearMid = live({ los: f.midfield - 3 });
    expect(nearMid.inNoRunZone()).toBe(true);
    expect(nearMid.handoffTargets()).toEqual([]);
    const nearGoal = live({ los: f.attackGoal('home') - 4 });
    expect(nearGoal.handoffTargets()).toEqual([]);
    expect(live({ los: f.midfield - 8 }).handoffTargets().length).toBeGreaterThan(0);
  });
});

describe('handoff execution', () => {
  it('works to every eligible teammate: the ball moves hand to hand, then control transfers', () => {
    const roles = live().handoffTargets().map((p) => p.role);
    expect(roles.length).toBeGreaterThan(1);
    for (const role of roles) {
      const sim = live();
      const r = sim.players.find((p) => p.team === 'home' && p.role === role)!;
      expect(sim.requestHandoff(r.id)).toBe(true);
      expect(sim.carrier()).toBe(sim.qb());
      const ev = runHandoff(sim);
      if (sim.phase !== 'live') continue; // QB lost his flag first: a fair outcome
      if (sim.result?.kind === 'fumble') continue;
      expect(sim.carrier()).toBe(r);
      expect(sim.controlledId).toBe(r.id);
      expect(sim.runnerId).toBe(r.id);
      expect(types(ev)).toContain('handoff');
      expect(types(ev).indexOf('handoff')).toBeLessThan(types(ev).indexOf('controlTransfer'));
      expect(sim.passThrown).toBe(false);
      expect(sim.isQbPhase()).toBe(false);
    }
  });

  it('the ball travels visibly between them (no teleport)', () => {
    const sim = live();
    const r = sim.handoffTargets()[0];
    sim.requestHandoff(r.id);
    const xs: number[] = [];
    while (sim.handoff && sim.phase === 'live') {
      sim.step(DT);
      if (sim.handoff?.phase === 'exchange') xs.push(Math.hypot(sim.ball.pos.x - r.pos.x, sim.ball.pos.y - r.pos.y));
    }
    expect(xs.length).toBeGreaterThan(5);
    // The ball closes in on the runner over several frames.
    expect(xs[xs.length - 1]).toBeLessThan(xs[0]);
  });

  it('works while the QB and runner are moving', () => {
    const sim = live({ play: 1 });
    sim.setLateralTarget(sim.qb()!.pos.y + 6);
    stepFor(sim, 0.4);
    const r = sim.handoffTargets().find((p) => Math.hypot(p.vel.x, p.vel.y) > 2)!;
    expect(r).toBeTruthy();
    expect(sim.requestHandoff(r.id)).toBe(true);
    runHandoff(sim);
    expect(sim.carrier() === r || sim.phase === 'dead').toBe(true);
  });

  it('inputs cannot break the exchange: no throw, steer or spin while it runs', () => {
    const sim = live();
    const qb = sim.qb()!;
    sim.requestHandoff(sim.handoffTargets()[0].id);
    const y = qb.lateralTarget;
    sim.nudgeLateral(8);
    sim.setLateralTarget(1);
    expect(qb.lateralTarget).toBe(y);
    expect(sim.requestSpin()).toBe(false);
    expect(sim.canThrow()).toBe(false);
    expect(sim.throwTo({ x: qb.pos.x + 15, y: qb.pos.y })).toBe(false);
    expect(sim.ball.state).toBe('held');
  });

  it('near the sideline the exchange happens on the field side', () => {
    const sim = live();
    const qb = sim.qb()!;
    qb.pos.y = 1.2;
    const r = sim.handoffTargets()[0];
    r.pos = { x: qb.pos.x + 2, y: 0.9 };
    expect(sim.requestHandoff(r.id)).toBe(true);
    const meet = sim.handoffMeetPoint()!;
    expect(meet.y).toBeGreaterThan(qb.pos.y);
    runHandoff(sim);
    expect(sim.result?.kind === 'outOfBounds').toBe(false);
  });

  it('a runner who takes it to the sideline goes out of bounds like any carrier', () => {
    const sim = live();
    const r = sim.handoffTargets()[0];
    sim.requestHandoff(r.id);
    runHandoff(sim);
    if (sim.carrier() !== r) return;
    sim.setLateralTarget(-3);
    stepFor(sim, 4, () => sim.phase !== 'live');
    expect(['outOfBounds', 'flag', 'touchdown']).toContain(sim.result!.kind);
  });

  it('near defenders: a flag pull on the QB before the transfer is a sack, never a lost ball', () => {
    let sacks = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = live({ seed });
      const qb = sim.qb()!;
      const rusher = sim.players.find((p) => p.team === 'away' && p.role === 'R')!;
      rusher.pos = { x: qb.pos.x + 0.6, y: qb.pos.y };
      sim.requestHandoff(sim.handoffTargets()[0].id);
      runHandoff(sim);
      stepFor(sim, 0.5, () => sim.phase !== 'live');
      if (sim.result?.kind === 'sack') {
        sacks++;
        expect(sim.ball.holderId).toBe(qb.id);
        expect(sim.runnerId).toBeNull();
      }
      expect(sim.players.filter((p) => sim.ball.holderId === p.id).length).toBeLessThanOrEqual(1);
    }
    expect(sacks).toBeGreaterThan(0);
  });
});

describe('cancelled and interrupted handoffs', () => {
  it('tapping again calls it off: the QB keeps the ball and can still pass', () => {
    const sim = live();
    const r = sim.handoffTargets()[0];
    sim.requestHandoff(r.id);
    stepFor(sim, 0.05);
    expect(sim.cancelHandoff()).toBe(true);
    expect(types(sim.drainEvents())).toContain('handoffCancel');
    expect(sim.handoff).toBeNull();
    expect(sim.carrier()).toBe(sim.qb());
    expect(sim.canThrow()).toBe(true);
    expect(sim.throwTo({ x: r.pos.x + 5, y: r.pos.y })).toBe(true);
  });

  it('a runner who cannot get back in time: called off, nothing lost', () => {
    const sim = live({ play: 0 });
    stepFor(sim, 0.9);
    const r = sim.handoffTargets().sort((a, b) => b.pos.x - a.pos.x)[0];
    expect(sim.requestHandoff(r.id)).toBe(true);
    r.attrs.speed = 0.3; // can barely move
    const ev = runHandoff(sim, TUNING.handoff.approachTimeout + 0.5);
    if (sim.phase !== 'live') return;
    expect(types(ev)).toContain('handoffCancel');
    expect(sim.carrier()).toBe(sim.qb());
    expect(sim.runnerId).toBeNull();
  });

  it('only one handoff per play, and none after a pass', () => {
    const sim = live();
    const [a] = sim.handoffTargets();
    sim.requestHandoff(a.id);
    runHandoff(sim);
    if (sim.phase !== 'live') return;
    expect(sim.handoffTargets()).toEqual([]);
    const thrown = live();
    thrown.throwTo({ x: thrown.qb()!.pos.x + 10, y: 15 });
    expect(thrown.handoffTargets()).toEqual([]);
  });
});

describe('downs and yardage after a handoff', () => {
  it('a run is spotted where the flag is pulled; a fumble is dead at the spot', () => {
    const match = new Match(DEFAULT_RULES, new Rng(3));
    const los = match.los;
    const out = match.resolve({ kind: 'flag', team: 'home', spotX: los + 4, completed: false, intercepted: false, carrierName: 'A', defenderName: 'B' });
    expect(out.title).toBe('+4 YARDS');
    expect(match.down).toBe(2);
    expect(match.los).toBe(los + 4);
    const f = match.resolve({ kind: 'fumble', team: 'home', spotX: match.los - 2, completed: false, intercepted: false, carrierName: 'A' });
    expect(f.title).toBe('FUMBLE!');
    expect(f.tone).toBe('bad');
    expect(match.down).toBe(3);
    expect(match.los).toBe(los + 2);
  });

  it('a full handoff play resolves to a down with the right yardage', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const match = new Match(DEFAULT_RULES, new Rng(seed));
      const sim = new Simulation(DEFAULT_RULES, match.setupFor(PLAY_CALLS[2], seed));
      settle(sim);
      sim.snap();
      stepFor(sim, 0.6, () => sim.ball.state === 'held');
      sim.requestHandoff(sim.handoffTargets()[0].id);
      stepFor(sim, 30, () => sim.phase !== 'live');
      const r = sim.result!;
      const before = match.los;
      match.resolve(r);
      if (r.kind === 'touchdown' || r.kind === 'sack' || r.kind === 'fumble') continue;
      expect(r.completed).toBe(false);
      expect(match.los).toBeCloseTo(Math.min(r.spotX, match.field.attackGoal('home') - 1), 5);
      expect(match.down === 2 || match.down === 1).toBe(true);
      expect(before).not.toBeNaN();
    }
  });

  it('career stats credit the runner with rushing yards, not catches', () => {
    const sim = live();
    const tracker = new MatchStatsTracker({ QB: 'qb', C: 'c', X: 'x', Y: 'y', Z: 'z' }, {});
    const r = sim.players.find((p) => p.team === 'home' && p.role === 'C')!;
    tracker.onEvent({ type: 'snap' }, sim);
    sim.requestHandoff(r.id);
    stepFor(sim, 30, () => {
      for (const e of sim.drainEvents()) tracker.onEvent(e, sim);
      return sim.phase !== 'live';
    });
    for (const e of sim.drainEvents()) tracker.onEvent(e, sim);
    if (sim.runnerId === null) return;
    expect(tracker.stats.c.rushes).toBe(1);
    expect(tracker.stats.c.catches).toBe(0);
    if (sim.result!.kind !== 'touchdown') expect(tracker.stats.c.rushYards).toBe(Math.round(sim.result!.spotX - sim.setup.los));
  });
});

describe('attributes shape the handoff', () => {
  it('an aware QB makes a quicker exchange', () => {
    const quick = live();
    const slow = live();
    quick.qb()!.attrs.awareness = 0.95;
    slow.qb()!.attrs.awareness = 0.1;
    quick.requestHandoff(quick.handoffTargets()[0].id);
    slow.requestHandoff(slow.handoffTargets()[0].id);
    expect(quick.handoff!.exchangeTime).toBeLessThan(slow.handoff!.exchangeTime);
  });

  it('an aware runner gets back to the QB sooner', () => {
    const time = (awareness: number) => {
      const sim = live({ play: 2 });
      stepFor(sim, 0.6);
      const r = sim.handoffTargets().find((p) => p.role === 'C')!;
      r.attrs.awareness = awareness;
      r.attrs.agility = 0.5;
      sim.requestHandoff(r.id);
      let t = 0;
      while (sim.handoff?.phase === 'approach' && sim.phase === 'live' && t < 4) {
        sim.step(DT);
        t += DT;
      }
      return t;
    };
    expect(time(0.95)).toBeLessThan(time(0.05));
  });

  it('good hands hold on to it under pressure more often', () => {
    const fumbles = (catching: number) => {
      let n = 0;
      for (let seed = 1; seed <= 150; seed++) {
        const sim = live({ seed });
        const qb = sim.qb()!;
        const r = sim.handoffTargets()[0];
        r.attrs.catching = catching;
        qb.attrs.awareness = 0;
        sim.requestHandoff(r.id);
        while (sim.handoff?.phase === 'approach' && sim.phase === 'live') sim.step(DT);
        // A defender right on the QB for the exchange (but the pull check is off for the test).
        const d = sim.players.find((p) => p.team === 'away')!;
        d.pullCooldown = 99;
        while (sim.handoff && sim.phase === 'live') {
          d.pos = { x: qb.pos.x + 0.9, y: qb.pos.y - 0.4 };
          d.pullCooldown = 99;
          sim.step(DT);
        }
        if (sim.result?.kind === 'fumble') n++;
      }
      return n;
    };
    expect(fumbles(0.95)).toBeLessThan(fumbles(0.05));
  });

  it('defenders read the run by awareness before they chase', () => {
    const sim = live();
    const [smart, slow] = sim.players.filter((p) => p.team === 'away');
    smart.attrs.awareness = 1;
    slow.attrs.awareness = 0;
    sim.requestHandoff(sim.handoffTargets()[0].id);
    runHandoff(sim);
    if (sim.runnerId === null) return;
    expect(smart.reactTimer).toBeLessThan(slow.reactTimer);
  });
});

describe('AI quarterback', () => {
  /** An AI-controlled offense (the away team attacks right to left). */
  const aiPlay = (los: number, lineToGain: number, seed: number, down = 1) => {
    const sim = new Simulation(DEFAULT_RULES, setupFor('away', los, lineToGain, seed, down));
    settle(sim);
    sim.snap();
    expect(sim.controlledId).toBeNull();
    const ev: SimEvent[] = [];
    stepFor(sim, 10, () => {
      ev.push(...sim.drainEvents());
      return sim.phase !== 'live';
    });
    return types(ev);
  };

  it('hands off on a manageable distance on an early down', () => {
    let handoffs = 0;
    for (let seed = 1; seed <= 10; seed++) if (aiPlay(44, 37, seed).includes('handoff')) handoffs++;
    expect(handoffs).toBeGreaterThanOrEqual(6);
  });

  it('passes when it needs a lot of yards on its last down', () => {
    let handoffs = 0;
    let throws = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const ev = aiPlay(55, 35, seed, 3);
      if (ev.includes('handoffStart')) handoffs++;
      if (ev.includes('throw')) throws++;
    }
    expect(handoffs).toBeLessThanOrEqual(2);
    expect(throws).toBeGreaterThanOrEqual(6);
  });

  it('never hands off in a no-run zone', () => {
    const f = makeSim().field;
    // Away attacks toward x = endZone: their goal line is at f.attackGoal('away').
    const goal = f.attackGoal('away');
    for (let seed = 1; seed <= 6; seed++) expect(aiPlay(goal + 3, goal, seed)).not.toContain('handoffStart');
  });

  it('weighs the runner: a faster, more agile runner scores higher', () => {
    const sim = new Simulation(DEFAULT_RULES, setupFor('away', 44, 37));
    settle(sim);
    sim.snap();
    stepFor(sim, 0.3, () => sim.ball.state === 'held');
    const pick = evaluateHandoff(sim)!;
    const before = pick.score;
    pick.target.attrs.speed = 8.2;
    pick.target.attrs.agility = 1;
    expect(evaluateHandoff(sim)!.score).toBeGreaterThan(before);
    pick.target.attrs.speed = 4.8;
    pick.target.attrs.agility = 0;
    expect(evaluateHandoff(sim)!.target === pick.target ? evaluateHandoff(sim)!.score : -1).toBeLessThan(before);
    expect(HANDOFF_THRESHOLD).toBeGreaterThan(0);
  });

  it('CPU drives run about 40% of the time, less on a long last down, never in a no-run zone', () => {
    const match = new Match(DEFAULT_RULES, new Rng(5));
    const rate = (down: number, toGo: number, toGoal: number, before: boolean) => {
      let n = 0;
      for (let i = 0; i < 2000; i++) if (match.cpuHandsOff(down, toGo, toGoal, before)) n++;
      return n / 2000;
    };
    expect(rate(1, 8, 32, true)).toBeCloseTo(0.4, 1);
    expect(rate(1, 20, 50, true)).toBeCloseTo(0.4, 1);
    expect(rate(3, 20, 50, true)).toBeLessThan(0.25);
    expect(rate(1, 4, 28, true)).toBe(0); // 4 yards before midfield
    expect(rate(1, 3, 3, false)).toBe(0); // 3 yards from the goal line
  });
});

describe('run plays', () => {
  const runSetup = (call: number, los = 15, seed = 1): PlaySetup => ({ los, lineToGain: 35, offense: 'home', playCall: RUN_CALLS[call], defenseCall: 'man', isConversion: false, seed, down: 1 });

  it('the game calls run plays about 40% of the time (60% pass), never twice the same play, and no runs in a no-run zone', () => {
    const rng = new Rng(11);
    let runs = 0;
    let last = -1;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const pick = pickPlayCall(rng, true, TUNING.playCalling.runShare, last);
      expect(pick.index).not.toBe(last);
      expect(isRunCall(ALL_CALLS[pick.index])).toBe(pick.run);
      if (pick.run) runs++;
      last = pick.index;
    }
    expect(runs / N).toBeGreaterThan(0.36);
    expect(runs / N).toBeLessThan(0.44);
    for (let i = 0; i < 200; i++) expect(pickPlayCall(rng, false, TUNING.playCalling.runShare, -1).run).toBe(false);
    // A real match: no run plays allowed from inside a no-run zone.
    const match = new Match(DEFAULT_RULES, new Rng(3));
    match.los = match.field.toWorldX('home', 22); // 3 yards before midfield
    expect(match.runAllowed()).toBe(false);
    match.los = match.field.toWorldX('home', 15);
    expect(match.runAllowed()).toBe(true);
  });

  it('every run play brings its RB to the QB, who hands off by himself', () => {
    for (let c = 0; c < RUN_CALLS.length; c++) {
      const sim = new Simulation(DEFAULT_RULES, runSetup(c));
      settle(sim);
      const runner = sim.designedRunner()!;
      expect(runner.role).toBe(RUN_CALLS[c].run);
      // The play diagram shows his line continuing upfield (where he runs after the handoff).
      const preview = sim.routePreview();
      expect(preview.some((path) => path.length >= 3 && path[0].y === runner.alignment.y && path[path.length - 1].x > path[path.length - 2].x)).toBe(true);
      sim.snap();
      stepFor(sim, 1.0);
      const qb = sim.qb()!;
      expect(Math.hypot(runner.pos.x - qb.pos.x, runner.pos.y - qb.pos.y)).toBeLessThan(6);
      // No arrow to tap: the handoff is automatic.
      expect(sim.handoffTargets()).not.toContain(runner);
      const events = runHandoff(sim);
      expect(types(events)).toContain('handoff');
      expect(sim.ball.holderId).toBe(runner.id);
    }
  });

  it('on a run play the QB hands off; he passes only when the handoff cannot happen', () => {
    const sim = new Simulation(DEFAULT_RULES, runSetup(0));
    settle(sim);
    sim.snap();
    expect(sim.autoHandoff).toBe('pending');
    sim.designedRunner()!.stumbleTimer = 1;
    stepFor(sim, 0.2);
    expect(sim.canThrow()).toBe(false); // the snap is still coming
    stepFor(sim, 0.4);
    expect(sim.autoHandoff).toBe('failed');
    expect(sim.canThrow()).toBe(true);
    const x = sim.players.find((p) => p.team === 'home' && p.role === 'X')!;
    sim.throwTo({ x: x.pos.x + 4, y: x.pos.y });
    expect(sim.passThrown).toBe(true);
    expect(sim.handoffAllowed()).toBe(false);
  });

  it('pass plays have no designed runner and keep the manual handoff; an AI QB hands off to the designed runner on a run play', () => {
    const pass = new Simulation(DEFAULT_RULES, { ...runSetup(0), playCall: PLAY_CALLS[0] });
    expect(pass.designedRunner()).toBeNull();
    settle(pass);
    pass.snap();
    stepFor(pass, 1.2);
    expect(pass.autoHandoff).toBeNull();
    expect(pass.handoffTargets().length).toBeGreaterThan(0);
    expect(evaluateHandoff(pass)).not.toBeNull();
    expect(HANDOFF_THRESHOLD).toBeGreaterThan(0);
    const sim = new Simulation(DEFAULT_RULES, runSetup(0));
    settle(sim);
    sim.controlledId = null;
    sim.snap();
    stepFor(sim, 3, () => sim.runnerId !== null);
    expect(sim.runnerId).toBe(sim.designedRunner()!.id);
  });
});

describe('no player collisions', () => {
  it('players are not pushed apart when they meet, so nobody gets stuck on anyone', () => {
    expect(TUNING.player.collisions).toBe(false);
    const sim = makeSim({});
    settle(sim);
    sim.snap();
    stepFor(sim, 0.6);
    const a = sim.players.find((p) => p.team === 'home' && p.role === 'X')!;
    const b = sim.players.find((p) => p.team === 'away' && p.role !== 'R')!;
    b.pos = { x: a.pos.x + 0.2, y: a.pos.y };
    const before = { a: { ...a.pos }, b: { ...b.pos } };
    // One step: each moves by his own steering only; overlapping is allowed.
    a.vel = { x: 0, y: 0 };
    b.vel = { x: 0, y: 0 };
    const dtMove = (p: typeof a) => Math.hypot(p.pos.x - (p === a ? before.a.x : before.b.x), p.pos.y - (p === a ? before.a.y : before.b.y));
    sim.step(DT);
    expect(dtMove(a)).toBeLessThan(0.2);
    expect(dtMove(b)).toBeLessThan(0.2);
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)).toBeLessThan(0.6);
  });
});
