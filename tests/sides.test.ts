import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/game/config/rules';
import { GameController, type CareerGameSetup } from '../src/game/GameController';
import { Field } from '../src/game/sim/field';
import { Match } from '../src/game/sim/Match';
import { ALL_CALLS, PLAY_CALLS } from '../src/game/sim/playbook';
import { Rng } from '../src/game/sim/rng';
import { Simulation } from '../src/game/sim/Simulation';
import { HOME_OFFENSE } from '../src/game/sim/teams';
import { botPlay } from './helpers';

describe('attacking either end', () => {
  it('a flipped field swaps the goals', () => {
    const f = new Field(DEFAULT_RULES);
    const right = f.attackGoal('home');
    f.homeDir = -1;
    expect(f.dir('home')).toBe(-1);
    expect(f.dir('away')).toBe(1);
    expect(f.attackGoal('home')).toBe(f.ownGoal('away'));
    expect(f.ownGoal('home')).toBe(right);
  });

  it('plays go forward both ways', () => {
    const gained = (dir: 1 | -1) => {
      const rng = new Rng(3);
      const m = new Match(DEFAULT_RULES, rng);
      m.setKickoff(true, dir);
      let yards = 0;
      for (let i = 0; i < 80; i++) {
        m.startHomeDrive();
        const sim = new Simulation(DEFAULT_RULES, m.setupFor(PLAY_CALLS[i % PLAY_CALLS.length], i + 1));
        botPlay(sim, rng);
        expect(sim.result).not.toBeNull();
        yards += (sim.result!.spotX - sim.setup.los) * dir;
      }
      return yards / 80;
    };
    const right = gained(1);
    const left = gained(-1);
    expect(left).toBeGreaterThan(1.5);
    expect(Math.abs(left - right)).toBeLessThan(Math.max(3, right * 0.5));
  });

  it('downs, gains and tries count the right way when attacking left', () => {
    const m = new Match(DEFAULT_RULES, new Rng(1));
    m.setKickoff(true, -1);
    const start = m.los;
    expect(m.downText()).toBe(`1ST & ${Math.ceil((start - m.lineToGain))}`);
    // A 6-yard gain toward the left end zone.
    const out = m.resolve({ kind: 'flag', team: 'home', spotX: start - 6, completed: true, intercepted: false, carrierName: 'A', defenderName: 'B' });
    expect(out.title).toBe('+6 YARDS');
    expect(m.los).toBeCloseTo(start - 6, 5);
    expect(m.down).toBe(2);
    m.startConversion(DEFAULT_RULES.conversions[0]);
    expect(m.los).toBeCloseTo(m.field.attackGoal('home') + DEFAULT_RULES.conversions[0].distance, 5);
  });

  it('the teams switch ends at halftime', () => {
    const m = new Match(DEFAULT_RULES, new Rng(1));
    m.setKickoff(false, 1);
    m.startSecondHalf();
    expect(m.field.dir('home')).toBe(-1);
    // Your drive starts at your own end, which is now on the right.
    expect(m.los).toBeGreaterThan(m.field.midfield);
    expect(m.setupFor(PLAY_CALLS[0], 1).homeDir).toBe(-1);
  });
});

describe('coin toss', () => {
  const toss = (seed: number) => {
    const c = new GameController(undefined, seed);
    c.startExhibition();
    expect(c.currentScreen).toBe('coinToss');
    c.callCoin('heads');
    return c;
  };

  it('the winner picks the half, the loser picks the end', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 40; seed++) {
      const c = toss(seed);
      const coin = c.store.get().coin!;
      expect(coin.result === 'heads').toBe(coin.won);
      if (coin.won) {
        c.decideCoin({ dir: -1 });
        expect(c.currentScreen).toBe('coinToss'); // a winner picks the half, not the end
        c.decideCoin({ ballFirst: false });
        expect(c.currentScreen).toBe('cpuDrive');
        expect(c.match.homeBallFirst).toBe(false);
        expect(c.match.field.homeDir).toBe(coin.cpuDir);
      } else {
        c.decideCoin({ dir: -1 });
        expect(c.match.field.homeDir).toBe(-1);
        expect(c.match.homeBallFirst).toBe(!coin.cpuBallFirst);
        expect(c.currentScreen).toBe(coin.cpuBallFirst ? 'cpuDrive' : 'presnap');
        if (!coin.cpuBallFirst) expect(c.gestures.attackSign).toBe(-1);
      }
      seen.add(coin.won ? 'won' : 'lost');
    }
    expect(seen.size).toBe(2);
  });

  it('the tutorial skips the toss', () => {
    const c = new GameController(undefined, 2);
    c.startTutorial({ offense: HOME_OFFENSE, roleToId: {}, defenseWeights: {}, home: { name: 'T', abbr: 'TT' }, away: { name: 'O', abbr: 'OO', strength: 0 } });
    expect(c.currentScreen).toBe('presnap');
  });
});

describe('double QB: the second-best QB plays the 2ND QB spot', () => {
  const lineup = HOME_OFFENSE.map((e, i) => ({ ...e, look: `p${i}` }));
  const setup = (qb2Look: string, bench = false): CareerGameSetup => ({
    offense: lineup,
    qb2: bench ? { role: 'Y', number: 99, name: 'Backup', look: qb2Look, attrs: { ...lineup[0].attrs } } : { ...lineup.find((e) => e.look === qb2Look)! },
    roleToId: Object.fromEntries(lineup.map((e) => [e.role, e.look!])),
    defenseWeights: {},
    home: { name: 'T', abbr: 'TT' },
    away: { name: 'O', abbr: 'OO', strength: 0.5 },
  });
  const atPresnap = (s: CareerGameSetup) => {
    const c = new GameController(undefined, 11);
    c.startCareerGame(s);
    c.callCoin('heads');
    const coin = c.store.get().coin!;
    c.decideCoin(coin.won ? { ballFirst: true } : { dir: 1 });
    if (c.currentScreen === 'cpuDrive') c.continueSummary();
    expect(c.currentScreen).toBe('presnap');
    return c;
  };
  const dqb = ALL_CALLS.findIndex((p) => p.name === 'DOUBLE QB');
  const wide = ALL_CALLS.findIndex((p) => p.name === 'DOUBLE QB WIDE');

  it('a starter swaps spots with the 2ND QB spot', () => {
    // p1 is the C: picking DOUBLE QB (2ND QB at Y) moves him to Y and the Y to C.
    const c = atPresnap(setup('p1'));
    const yLook = lineup.find((e) => e.role === 'Y')!.look;
    expect(c.selectPlay(dqb)).toBe(true);
    expect(c.sim.secondQb()!.look).toBe('p1');
    expect(c.sim.players.find((p) => p.team === 'home' && p.role === 'C')!.look).toBe(yLook);
    // Back to a normal pass play: everyone returns to his own spot.
    expect(c.selectPlay(ALL_CALLS.findIndex((p) => !p.qb2 && !p.run))).toBe(true);
    expect(c.sim.players.find((p) => p.team === 'home' && p.role === 'C')!.look).toBe('p1');
  });

  it('a bench QB comes on for the player in the 2ND QB spot', () => {
    const c = atPresnap(setup('bench', true));
    expect(c.selectPlay(wide)).toBe(true);
    const q2 = c.sim.secondQb()!;
    expect(q2.role).toBe('Z');
    expect(q2.look).toBe('bench');
    expect(q2.number).toBe(99);
    expect(c.sim.players.filter((p) => p.team === 'home')).toHaveLength(5);
  });
});
