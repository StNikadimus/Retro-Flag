import { DEFAULT_RULES } from '../src/game/config/rules';
import { planThrow } from '../src/game/sim/ballPhysics';
import { add, scale, type Vec2 } from '../src/game/sim/math';
import { PLAY_CALLS } from '../src/game/sim/playbook';
import { Rng } from '../src/game/sim/rng';
import { Simulation } from '../src/game/sim/Simulation';
import type { DefenseCallName, Player } from '../src/game/sim/types';

export const DT = 1 / 60;

export function makeSim(opts: { los?: number; play?: number; defense?: DefenseCallName; seed?: number } = {}): Simulation {
  return new Simulation(DEFAULT_RULES, {
    los: opts.los ?? 15,
    lineToGain: 35,
    offense: 'home',
    playCall: PLAY_CALLS[opts.play ?? 0],
    defenseCall: opts.defense ?? 'man',
    isConversion: false,
    seed: opts.seed ?? 1,
  });
}

export function settle(sim: Simulation): void {
  for (let i = 0; i < 600 && !sim.isSet(); i++) sim.step(DT);
}

export function stepFor(sim: Simulation, seconds: number, until?: () => boolean): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    if (until?.()) return;
    sim.step(DT);
  }
}

/** Leads a moving receiver so the ball arrives where he will be. */
export function leadTarget(sim: Simulation, r: Player): Vec2 {
  let target = { ...r.pos };
  for (let i = 0; i < 3; i++) {
    const plan = planThrow(sim.releasePoint(), target);
    target = add(r.pos, scale(r.vel, plan.flightTime));
  }
  return target;
}

/** Plays one full play like a simple human: waits, throws to a receiver, jukes after the catch. */
export function botPlay(sim: Simulation, rng: Rng): void {
  settle(sim);
  sim.snap();
  const throwAt = rng.range(0.9, 3.2);
  const receivers = sim.eligibleReceivers();
  const pick = rng.pick(receivers);
  let guard = 0;
  while (sim.phase === 'live' && guard++ < 60 * 40) {
    if (sim.canThrow() && sim.time >= throwAt) sim.throwTo(leadTarget(sim, pick));
    const c = sim.controlled();
    if (c && sim.isUserControllable(c) && !sim.isQbPhase()) {
      if (rng.chance(0.02)) sim.nudgeLateral(rng.range(-6, 6));
      if (rng.chance(0.01)) sim.requestSpin();
      sim.dipHeld = rng.chance(0.3) ? !sim.dipHeld : sim.dipHeld;
    }
    sim.step(DT);
  }
}
