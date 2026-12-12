import { describe, expect, it } from 'vitest';
import { autoLineup, fittedValues, fitFactor, libraryDefense, newCareer, opponentDefense, roleFitIndex, simOffense } from '../src/game/career/career';
import { ATTR_KEYS, POSITION_FIT } from '../src/game/career/config';
import { startDraft, stageFor } from '../src/game/career/draft';
import { parsePool } from '../src/game/career/pool';
import { AWAY_DEFENSE } from '../src/game/sim/teams';

const player = (id: string, position: string, extra: Partial<{ positions: string[]; firstName: string; lastName: string; v: number }> = {}) => ({
  id,
  firstName: extra.firstName ?? 'T',
  lastName: extra.lastName ?? id.toUpperCase(),
  number: 10,
  position,
  positions: extra.positions,
  potential: 70,
  attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, { cur: extra.v ?? 60, max: 80 }])),
});
const pool = (players: unknown[], draftTiers?: unknown) => parsePool({ format: 'retro-flag-player-pool', players, teams: [], draftTiers });

describe('player names', () => {
  it('splits a whole name typed into the first-name field', () => {
    const p = pool([player('a', 'QB', { firstName: 'Max Koncilj', lastName: '' })]).players[0];
    expect(p.firstName).toBe('Max');
    expect(p.lastName).toBe('Koncilj');
  });
  it('uses the first name when there is no last name, never a stand-in', () => {
    const p = pool([player('a', 'QB', { firstName: 'Bruno', lastName: '' })]).players[0];
    expect(p.lastName).toBe('Bruno');
  });
});

describe('positions', () => {
  it('reads extra positions, main position first', () => {
    const p = pool([player('a', 'WR', { positions: ['wr', 'cb', 'S'] })]).players[0];
    expect(p.positions).toEqual(['WR', 'CB', 'S']);
  });
  it('a player fits every spot one of his positions fits', () => {
    const p = pool([player('a', 'CB', { positions: ['WR'] })]).players[0];
    expect(roleFitIndex(p, 'X')).toBe(0);
    expect(roleFitIndex(p, 'QB')).toBe(-1);
  });
  it('out-of-position players perform worse, speed unchanged', () => {
    const v = Object.fromEntries(ATTR_KEYS.map((k) => [k, 80])) as Record<(typeof ATTR_KEYS)[number], number>;
    const out = fittedValues(v, fitFactor(-1));
    expect(out.catching).toBe(Math.round(80 * POSITION_FIT.outOfPosition));
    expect(out.speed).toBe(80);
  });
  it('fills the lineup even when nobody fits a spot, with that player weaker there', () => {
    const pl = pool(['a', 'b', 'c', 'd', 'e'].map((id) => player(id, 'CB')));
    const c = newCareer(pl, { name: 'T', abbr: 'T', color: '#fff' }, 1);
    c.lineup = autoLineup(c, pl);
    const off = simOffense(c, pl)!;
    expect(off).not.toBeNull();
    const qb = off.entries.find((e) => e.role === 'QB')!;
    expect(qb.attrs.catching).toBeCloseTo(Math.round(60 * POSITION_FIT.outOfPosition) / 100, 5);
  });
});

describe('opponents from the Player Library', () => {
  const pl = pool([player('q', 'QB'), player('w', 'WR'), player('c1', 'CB', { lastName: 'Lock' }), player('s1', 'S', { lastName: 'Safe' }), player('l1', 'LB', { lastName: 'Backer' }), player('r1', 'R', { lastName: 'Rush' })]);
  it('uses free library players with their names, not built-in ones', () => {
    const d = opponentDefense(0.5, pl, ['q', 'w'], 'Comets');
    const builtIn = AWAY_DEFENSE.map((e) => e.name);
    expect(d.every((e) => !builtIn.includes(e.name))).toBe(true);
    expect(d.find((e) => e.role === 'R')!.name).toBe('Rush');
    expect(d.find((e) => e.role === 'LB')!.name).toBe('Backer');
  });
  it('never uses your own players', () => {
    const d = libraryDefense(pl, ['c1', 's1', 'l1', 'r1'], 'x')!;
    expect(d.every((e) => e.name === 'Q' || e.name === 'W')).toBe(true);
  });
  it('falls back to the built-in defense only with no free players', () => {
    expect(libraryDefense(pl, pl.players.map((p) => p.id), 'x')).toBeNull();
    expect(opponentDefense(0.5, pl, pl.players.map((p) => p.id)).map((e) => e.name)).toEqual(AWAY_DEFENSE.map((e) => e.name));
  });
});

describe('draft tiers from the studio', () => {
  it('uses the exported borders', () => {
    const pl = pool([player('a', 'WR', { v: 62 }), player('b', 'WR', { v: 50 }), player('c', 'WR', { v: 30 })], { elite: 60, competitive: 45 });
    expect(pl.players.map((p) => stageFor(p, pl))).toEqual([0, 1, 2]);
    const c = startDraft({ ...newCareer(pl, { name: 'T', abbr: 'T', color: '#fff' }, 1), roster: [] }, pl);
    expect(c.draft!.boards[0]).toContain('a');
  });
  it('keeps elite above competitive even if exported the wrong way round', () => {
    const pl = pool([player('a', 'WR')], { elite: 50, competitive: 60 });
    expect(pl.draftTiers!.elite).toBeGreaterThan(pl.draftTiers!.competitive);
  });
});

describe('draft stage chosen in the studio', () => {
  it('overrides the overall-based stage', () => {
    const pl = pool([player('a', 'WR', { v: 30 }), player('b', 'WR', { v: 90 })]);
    (pl.players[0] as { draftStage: number | null }).draftStage = null;
    const raw = pool([{ ...player('a', 'WR', { v: 30 }), draftStage: 1 }, { ...player('b', 'WR', { v: 90 }), draftStage: 3 }]);
    expect(raw.players.map((p) => stageFor(p, raw))).toEqual([0, 2]);
    expect(pl.players.map((p) => stageFor(p, pl))).toEqual([2, 0]);
  });
  it('ignores invalid values', () => {
    const raw = pool([{ ...player('a', 'WR'), draftStage: 7 }]);
    expect(raw.players[0].draftStage).toBeNull();
  });
  it('a player set to elite is never a free starter', () => {
    const raw = pool(['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ ...player(id, i === 0 ? 'QB' : 'WR', { v: 40 }), draftStage: i === 0 ? 1 : null })));
    for (let seed = 1; seed < 20; seed++) expect(newCareer(raw, { name: 'T', abbr: 'T', color: '#fff' }, seed).roster).not.toContain('a');
  });
});

describe('male and female players', () => {
  it('reads presentation, defaulting to male', () => {
    const raw = pool([{ ...player('a', 'WR'), presentation: 'female' }, player('b', 'WR'), { ...player('c', 'WR'), presentation: 'x' }]);
    expect(raw.players.map((p) => p.presentation)).toEqual(['female', 'male', 'male']);
  });
});
