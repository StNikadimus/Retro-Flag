import { describe, expect, it } from 'vitest';
import { attrValue, capInfo, chooseStarters, newCareer, reconcile, salaryFor, simOffense, toSimAttributes } from '../src/game/career/career';
import { ATTR_KEYS, CAREER_CONFIG } from '../src/game/career/config';
import { available, canDraft, canTrade, draftPlayer, finishBlock, nextStage, picksLeft, startDraft, tradeForPick } from '../src/game/career/draft';
import { introLeague } from '../src/game/career/league';
import { baseOverall, parsePool, type PlayerPool } from '../src/game/career/pool';
import { addXp, applyUpgrade, canUpgrade, xpFromStats, xpToNext } from '../src/game/career/progression';
import { applyMatch } from '../src/game/career/season';
import { emptyStats } from '../src/game/career/stats';

const POS = ['QB', 'C', 'WR', 'SLOT', 'WR', 'RB', 'TE', 'CB', 'S', 'LB'];

/** Test-only pool: `n` players with ratings spread from 40 to 90. */
function pool(n: number): PlayerPool {
  const players = Array.from({ length: n }, (_, i) => {
    const r = 40 + Math.round((i / Math.max(1, n - 1)) * 50);
    return {
      id: `p${i}`,
      firstName: 'T',
      lastName: `Player${i}`,
      number: i,
      position: POS[i % POS.length],
      potential: 70,
      attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, { cur: r, max: Math.min(99, r + 12) }])),
    };
  });
  return parsePool({ format: 'retro-flag-player-pool', players, teams: [{ id: 't', name: 'Domžale Tigers', abbr: 'DOM' }] });
}
const team = { name: 'Test Team', abbr: 'TST', color: '#fff' };

describe('career start', () => {
  it('gives five starting players from the library without duplicates', () => {
    const pl = pool(40);
    const c = newCareer(pl, team, 1);
    expect(c.starters).toHaveLength(5);
    expect(new Set(c.starters).size).toBe(5);
    expect(c.roster).toEqual(c.starters);
    for (const id of c.starters) expect(pl.players.some((p) => p.id === id)).toBe(true);
    // A quarterback first, and nobody from the elite range.
    expect(pl.players.find((p) => p.id === c.starters[0])!.position).toBe('QB');
    for (const id of c.starters) expect(baseOverall(pl.players.find((p) => p.id === id)!)).toBeLessThanOrEqual(CAREER_CONFIG.startingMaxOverall);
    expect(simOffense(c, pl)).not.toBeNull();
  });

  it('gives fewer players when the library is small and never invents any', () => {
    const pl = pool(3);
    expect(chooseStarters(pl, 1)).toHaveLength(3);
    const c = newCareer(pl, team, 1);
    expect(c.roster).toHaveLength(3);
    expect(simOffense(c, pl)).toBeNull();
  });

  it('salaries count against the cap', () => {
    const pl = pool(40);
    const c = newCareer(pl, team, 1);
    const cap = capInfo(c);
    expect(cap.total).toBeCloseTo(c.starters.reduce((s, id) => s + c.progress[id].salary, 0), 5);
    expect(cap.remaining).toBeCloseTo(cap.cap - cap.total, 5);
  });

  it('better players ask for more money', () => {
    const pl = pool(40);
    expect(salaryFor(pl.players[39])).toBeGreaterThan(salaryFor(pl.players[0]));
  });
});

describe('draft', () => {
  const pl = pool(40);
  const base = startDraft(newCareer(pl, team, 1), pl);

  it('splits the library into stages by rating and leaves owned players out', () => {
    const d = base.draft!;
    expect(d.boards).toHaveLength(CAREER_CONFIG.draft.stages.length);
    const all = d.boards.flat();
    expect(new Set(all).size).toBe(all.length);
    for (const id of base.roster) expect(all).not.toContain(id);
    for (const [i, b] of d.boards.entries())
      for (const id of b) {
        const o = baseOverall(pl.players.find((p) => p.id === id)!);
        expect(o).toBeGreaterThanOrEqual(CAREER_CONFIG.draft.stages[i].minOverall);
        expect(o).toBeLessThanOrEqual(CAREER_CONFIG.draft.stages[i].maxOverall);
      }
  });

  it('adds a pick to the roster and the cap, and refuses picking him again', () => {
    const target = available(base, pl).find((p) => canDraft(base, pl, p.id).ok)!;
    const before = capInfo(base);
    const c = draftPlayer(base, pl, target.id, ['CPU A']);
    expect(c.roster).toContain(target.id);
    expect(capInfo(c).total).toBeCloseTo(before.total + salaryFor(target), 5);
    expect(canDraft(c, pl, target.id).ok).toBe(false);
    expect(() => draftPlayer(c, pl, target.id, [])).toThrow();
    // Every pick in the draft is a different player.
    const ids = c.draft!.picks.map((p) => p.playerId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('refuses a player whose salary is over the remaining cap', () => {
    const tight = { ...base, salaryCap: capInfo(base).total + 0.5 };
    const p = available(tight, pl)[0];
    const r = canDraft(tight, pl, p.id);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/remaining cap/);
    expect(() => draftPlayer(tight, pl, p.id, [])).toThrow(/remaining cap/);
  });

  it('runs through every stage and never goes over the cap', () => {
    let c = base;
    for (let s = 0; s < CAREER_CONFIG.draft.stages.length; s++) {
      while (picksLeft(c) > 0) {
        const next = available(c, pl).find((p) => canDraft(c, pl, p.id).ok);
        if (!next) break;
        c = draftPlayer(c, pl, next.id, ['CPU A', 'CPU B']);
        expect(capInfo(c).remaining).toBeGreaterThanOrEqual(0);
      }
      c = nextStage(c, pl);
    }
    expect(c.draft!.done).toBe(true);
    expect(c.stage).toBe('draftSummary');
    // The best drafted players make the lineup.
    const drafted = c.draft!.picks.filter((p) => p.by === 'you').map((p) => p.playerId);
    expect(Object.values(c.lineup).some((id) => drafted.includes(id!))).toBe(true);
  });

  it('gives one pick for the whole draft, used in any stage', () => {
    expect(picksLeft(base)).toBe(1);
    const c = nextStage(base, pl);
    const p = available(c, pl).find((x) => canDraft(c, pl, x.id).ok)!;
    const after = draftPlayer(c, pl, p.id, ['CPU A']);
    expect(picksLeft(after)).toBe(0);
    const other = available(after, pl)[0];
    expect(canDraft(after, pl, other.id).ok).toBe(false);
  });

  it('trading a roster player gives one more pick and frees his salary', () => {
    const out = base.roster[0];
    const cap = capInfo(base).remaining;
    const c = tradeForPick(base, out);
    expect(c.roster).not.toContain(out);
    expect(Object.values(c.lineup)).not.toContain(out);
    expect(picksLeft(c)).toBe(2);
    expect(capInfo(c).remaining).toBeGreaterThan(cap);
    // A player you just drafted cannot be traded straight back.
    const p = available(c, pl).find((x) => canDraft(c, pl, x.id).ok)!;
    const d = draftPlayer(c, pl, p.id, []);
    expect(canTrade(d, p.id).ok).toBe(false);
    // Trades only happen during the draft.
    expect(canTrade({ ...base, stage: 'season' }, base.roster[1]).ok).toBe(false);
  });

  it('will not finish the draft short of a full lineup while someone can be drafted', () => {
    let c = tradeForPick(base, base.roster[0]);
    c = nextStage(nextStage(c, pl), pl);
    expect(finishBlock(c, pl)).toMatch(/more player/);
    expect(nextStage(c, pl).draft!.done).toBe(false);
    const p = available(c, pl).find((x) => canDraft(c, pl, x.id).ok)!;
    c = draftPlayer(c, pl, p.id, []);
    expect(finishBlock(c, pl)).toBeNull();
    expect(nextStage(c, pl).draft!.done).toBe(true);
  });

  it('copes with a stage that has no players', () => {
    const small = pool(6);
    const c = startDraft(newCareer(small, team, 1), small);
    // 6 players, 5 given away: one left for the whole draft, so two stages are empty.
    expect(c.draft!.boards.flat()).toHaveLength(1);
    expect(c.draft!.boards.filter((b) => b.length === 0)).toHaveLength(2);
    const moved = nextStage(nextStage(nextStage(c, small), small), small);
    expect(moved.draft!.done).toBe(true);
  });
});

describe('progression', () => {
  it('levels up with growing XP needs and stops at the max level', () => {
    expect(xpToNext(2)).toBeGreaterThan(xpToNext(1));
    const c = newCareer(pool(40), team, 1);
    const prog = c.progress[c.starters[0]];
    const { prog: up, gain } = addXp(prog, xpToNext(1) + 1);
    expect(up.level).toBe(2);
    expect(up.points).toBe(CAREER_CONFIG.levels.pointsPerLevel);
    expect(gain.levelsGained).toBe(1);
    const max = addXp({ ...prog, level: CAREER_CONFIG.levels.maxLevel }, 5000).prog;
    expect(max.level).toBe(CAREER_CONFIG.levels.maxLevel);
    expect(max.xp).toBe(0);
  });

  it('upgrades change the gameplay attributes and stop at the maximum', () => {
    const pl = pool(40);
    const c = newCareer(pl, team, 1);
    const id = c.starters[1];
    const p = pl.players.find((x) => x.id === id)!;
    let prog = { ...c.progress[id], points: 100 };
    const before = toSimAttributes({ ...Object.fromEntries(ATTR_KEYS.map((k) => [k, attrValue(p, prog, k)])) } as never).speed;
    prog = applyUpgrade(p, prog, 'speed');
    expect(attrValue(p, prog, 'speed')).toBe(p.attrs.speed.cur + 1);
    const after = toSimAttributes({ ...Object.fromEntries(ATTR_KEYS.map((k) => [k, attrValue(p, prog, k)])) } as never).speed;
    expect(after).toBeGreaterThan(before);
    const c2 = { ...c, progress: { ...c.progress, [id]: prog } };
    expect(simOffense(c2, pl)!.entries.find((e) => e.name === p.lastName)!.attrs.speed).toBeCloseTo(after, 5);
    while (canUpgrade(p, prog, 'speed').ok) prog = applyUpgrade(p, prog, 'speed');
    expect(attrValue(p, prog, 'speed')).toBe(p.attrs.speed.max);
    const r = canUpgrade(p, prog, 'speed');
    expect(r.ok).toBe(false);
    expect(() => applyUpgrade(p, prog, 'speed')).toThrow(/maximum/);
  });

  it('refuses an upgrade without points', () => {
    const pl = pool(40);
    const c = newCareer(pl, team, 1);
    const p = pl.players.find((x) => x.id === c.starters[0])!;
    expect(canUpgrade(p, c.progress[p.id], 'speed').ok).toBe(false);
  });

  it('XP follows individual stats, is capped per stat, and an empty game still counts', () => {
    const none = xpFromStats(emptyStats(), false);
    expect(none.total).toBe(CAREER_CONFIG.xp.perGamePlayed);
    const catcher = xpFromStats({ ...emptyStats(), catches: 5, recYards: 60, td: 1 }, false);
    expect(catcher.total).toBeGreaterThan(none.total);
    const farm = xpFromStats({ ...emptyStats(), catches: 500 }, false);
    expect(farm.total).toBeLessThanOrEqual(CAREER_CONFIG.xp.perGamePlayed + CAREER_CONFIG.xp.capPerStat);
  });

  it('a finished game gives each player XP and a pending report', () => {
    const pl = pool(40);
    const c = newCareer(pl, team, 1);
    const stats = Object.fromEntries(c.starters.map((id, i) => [id, { ...emptyStats(), catches: i }]));
    const after = applyMatch(c, pl, { opponent: 'Celje Storm', home: 14, away: 7, stats });
    expect(after.matches).toHaveLength(1);
    expect(after.pendingReport).toBe(after.matches[0].id);
    for (const id of c.starters) expect(after.matches[0].xp[id]).toBeGreaterThan(0);
  });
});

describe('save safety', () => {
  it('lists players deleted from the library and clears their lineup spots', () => {
    const pl = pool(40);
    const c = newCareer(pl, team, 1);
    const gone = c.lineup.QB!;
    const smaller = { ...pl, players: pl.players.filter((p) => p.id !== gone) };
    const r = reconcile(c, smaller);
    expect(r.missing).toEqual([gone]);
    expect(r.lineup.QB).toBeUndefined();
    expect(r.progress[gone]).toBeDefined();
  });

  it('the intro league always crowns the configured champion', () => {
    const lg = introLeague(pool(10), 'Test Team');
    expect(lg.table[0].team).toBe(CAREER_CONFIG.introLeague.champion);
    expect(lg.table.some((r) => r.team === 'Domžale Tigers')).toBe(true);
  });
});
