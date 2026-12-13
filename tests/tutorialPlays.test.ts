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
