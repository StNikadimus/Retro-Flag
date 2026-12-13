import { describe, expect, it } from 'vitest';
import { GameController } from '../src/game/GameController';
import { HOME_OFFENSE } from '../src/game/sim/teams';
import { ALL_CALLS, playKind } from '../src/game/sim/playbook';

const setup = () => ({ offense: HOME_OFFENSE, roleToId: {}, defenseWeights: {}, home: { name: 'T', abbr: 'TT' }, away: { name: 'O', abbr: 'OO', strength: 0 } });

describe('tutorial play calls', () => {
  it('only pass plays (and no run picks) until the running lessons, runs allowed after them', () => {
    const c = new GameController(undefined, 5);
    c.startTutorial(setup());
    const start = (c as unknown as { startPlay(): void }).startPlay.bind(c);
    for (let i = 0; i < 300; i++) {
      start();
      expect(playKind(c.sim.setup.playCall)).toBe('pass');
    }
    for (let i = 0; i < ALL_CALLS.length; i++) if (playKind(ALL_CALLS[i]) !== 'pass') expect(c.playAllowed(i)).toBe(false);
    // The challenge comes after the running lessons: handoff runs may be called there.
    const ch = new GameController(undefined, 5);
    ch.startTutorial(setup(), ['challenge']);
    const start2 = (ch as unknown as { startPlay(): void }).startPlay.bind(ch);
    const kinds = new Set<string>();
    for (let i = 0; i < 300; i++) {
      start2();
      kinds.add(playKind(ch.sim.setup.playCall));
    }
    expect(kinds.has('run')).toBe(true);
  });
});

describe('tutorial: picked plays start by themselves', () => {
  const play = (only: string[], name: string) => {
    const c = new GameController(undefined, 7);
    c.startTutorial(setup(), only);
    const step = (sec: number, stop = () => false) => {
      for (let i = 0; i < sec * 60 && !stop(); i++) c.update(1 / 60, i * 16);
    };
    step(5, () => c.sim.isSet());
    const s = c.store.get();
    expect(s.playLocked).toBe(false);
    const i = s.playNames.indexOf(name);
    expect(c.selectPlay(i)).toBe(true);
    step(5, () => c.sim.isSet());
    expect(c.snap()).toBe(true);
    for (const p of c.sim.players) if (p.team === 'home') p.attrs.catching = 1;
    // No taps, no arrows: just let the play run.
    step(6, () => (c as unknown as { tutorial: { justDone: string | null } }).tutorial.justDone !== null || c.sim.phase !== 'live');
    return c;
  };

  it('RUNNING PLAYS: pick a handoff, snap, the QB hands off and the user controls the RB', () => {
    for (const name of ['INSIDE HANDOFF', 'OUTSIDE HANDOFF', 'SWEEP HANDOFF', 'COUNTER HANDOFF', 'DELAYED HANDOFF']) {
      const c = play(['run'], name);
      const rb = c.sim.designedRunner()!;
      expect(c.sim.runnerId, name).toBe(rb.id);
      expect(c.sim.controlledId).toBe(rb.id);
      expect((c as unknown as { tutorial: { justDone: string | null } }).tutorial.justDone).toBe('RUNNING PLAYS');
    }
  });

  it('DOUBLE QB: pick it, snap, the QB passes back to the 2ND QB by himself', () => {
    const c = play(['dqb'], 'DOUBLE QB');
    expect(c.sim.carrier()).toBe(c.sim.secondQb());
    expect(c.sim.controlledId).toBe(c.sim.secondQb()!.id);
    expect((c as unknown as { tutorial: { justDone: string | null } }).tutorial.justDone).toBe('DOUBLE QB');
  });
});
