import { describe, expect, it } from 'vitest';
import { PLAY_CALLS } from '../src/game/sim/playbook';
import { Rng } from '../src/game/sim/rng';
import { botPlay, makeSim } from './helpers';

/** Balance check: completed passes should gain a sensible number of yards, not 50 every time. */
describe('balance', () => {
  it('yards after the catch stay in a football-like range', () => {
    const rng = new Rng(99);
    let completions = 0;
    let attempts = 0;
    let totalGain = 0;
    let totalYac = 0;
    let bigPlays = 0;
    let tds = 0;
    for (let i = 0; i < 400; i++) {
      const sim = makeSim({ seed: 1000 + i, play: i % PLAY_CALLS.length, defense: i % 2 ? 'man' : 'cover2', los: 15 });
      let catchX: number | null = null;
      const origStep = sim.step.bind(sim);
      sim.step = (dt: number) => {
        origStep(dt);
        if (catchX === null && sim.passThrown && !sim.intercepted && sim.ball.state === 'held') catchX = sim.carrier()!.pos.x;
      };
      botPlay(sim, rng);
      if (sim.passThrown) attempts++;
      const r = sim.result!;
      if (r.completed && catchX !== null) {
        completions++;
        const gain = r.spotX - sim.setup.los;
        totalGain += gain;
        totalYac += r.spotX - catchX;
        if (gain >= 25) bigPlays++;
        if (r.kind === 'touchdown') tds++;
      }
    }
    const stats = {
      attempts,
      completionPct: Math.round((completions / attempts) * 100),
      yardsPerCatch: +(totalGain / completions).toFixed(1),
      yacPerCatch: +(totalYac / completions).toFixed(1),
      bigPlayPct: Math.round((bigPlays / completions) * 100),
      tdFromOwn5Pct: Math.round((tds / completions) * 100),
    };
    console.log('balance', stats);
    expect(stats.yacPerCatch).toBeLessThan(7);
    expect(stats.bigPlayPct).toBeLessThan(20);
  });
});
