import { describe, expect, it } from 'vitest';
import { attrValue, newCareer } from '../src/game/career/career';
import { ATTR_KEYS } from '../src/game/career/config';
import { parsePool, type PlayerPool } from '../src/game/career/pool';
import { applyMatch } from '../src/game/career/season';
import { emptyStats, type PlayerStats } from '../src/game/career/stats';
import { addCoachXp, addSpecialtyXp, coachStars, knownCoverages, knownPlays, knownRunPlays, newCoachProgress, specialtyLevel } from '../src/game/career/coaching/coach';
import { pairChemistry, staffChemistry } from '../src/game/career/coaching/chemistry';
import { COACHING_CONFIG, RUN_PROFILES } from '../src/game/career/coaching/config';
import { chooseCoverage, chooseOffensePlay, MatchCoaching, recommendPlays, type CoachingLog, type PlayContext } from '../src/game/career/coaching/playcalling';
import { sanitizeCoach, type Coach } from '../src/game/career/coaching/schema';
import { assignCoach, careerChemistry, coachingContext, type CoachLibrary } from '../src/game/career/coaching/staff';
import { applyTraining, coachingBonus, positionFit, trainingSources } from '../src/game/career/coaching/training';
import { Match } from '../src/game/sim/Match';
import { Rng } from '../src/game/sim/rng';
import { DEFAULT_RULES } from '../src/game/config/rules';

const coach = (over: Partial<Coach> & { id: string }): Coach => sanitizeCoach({ firstName: 'Test', lastName: over.id, ...over })!;

function pool(): PlayerPool {
  const pos = ['QB', 'WR', 'WR', 'SLOT', 'C', 'CB', 'S', 'LB'];
  const players = pos.map((p, i) => ({
    id: `p${i}`,
    firstName: 'T',
    lastName: `P${i}`,
    number: i,
    position: p,
    potential: 70,
    presentation: i % 2 ? 'female' : 'male',
    attrs: Object.fromEntries(ATTR_KEYS.map((k) => [k, { cur: 60, max: 70 }])),
  }));
  return parsePool({ format: 'retro-flag-player-pool', players, teams: [] });
}
const team = { name: 'Test Team', abbr: 'TST', color: '#fff' };
const ctx: PlayContext = { down: 1, toGo: 8, toGoal: 30, clock: 200, half: 1, scoreDiff: 0, conversion: false };
const personnel = { speed: 0.6, catching: 0.6, agility: 0.6, accuracy: 0.6, power: 0.6 };
const neutralChem = { overall: 50, offense: 50, defense: 50, pairs: [] };

/** Share of snaps where the OC picks the best play against the actual defense. */
function bestCallRate(c: Coach, chemistry = 50, n = 3000): number {
  const rng = new Rng(7);
  let good = 0;
  for (let i = 0; i < n; i++) {
    const defense = rng.chance(0.5) ? 'man' : 'cover2';
    const d = chooseOffensePlay({ coach: c, prog: newCoachProgress(c) }, ctx, defense, { man: 3, zone: 3 }, personnel, {}, null, chemistry, rng, Object.keys(PLAY_VS));
    const best = Object.keys(d.scores).sort((a, b) => PLAY_VS[b][defense] - PLAY_VS[a][defense])[0];
    if (PLAY_VS[d.play][defense] >= PLAY_VS[best][defense] - 0.05) good++;
  }
  return good / n;
}
import { PLAY_PROFILES } from '../src/game/career/coaching/config';
const PLAY_VS = Object.fromEntries(Object.entries(PLAY_PROFILES).map(([k, v]) => [k, v.vs]));

describe('coach rating and progression', () => {
  it('starts at the level of its star rating and grows into new stars up to the ceiling', () => {
    const c = coach({ id: 'a', stars: 2, ceiling: 3 });
    let p = newCoachProgress(c);
    expect(coachStars(c, p)).toBe(2);
    for (let i = 0; i < 60; i++) p = addCoachXp(c, p, 140).prog;
    expect(coachStars(c, p)).toBe(3);
    expect(p.level).toBe(COACHING_CONFIG.levels.starLevels[3] - 1);
  });

  it('grows at different speeds by growth rate', () => {
    const slow = coach({ id: 's', growth: 'slow', stars: 1, ceiling: 5 });
    const fast = coach({ id: 'f', growth: 'fast', stars: 1, ceiling: 5 });
    let ps = newCoachProgress(slow);
    let pf = newCoachProgress(fast);
    for (let i = 0; i < 10; i++) {
      ps = addCoachXp(slow, ps, 100).prog;
      pf = addCoachXp(fast, pf, 100).prog;
    }
    expect(pf.level).toBeGreaterThan(ps.level);
  });

  it('improves specialties with experience, up to level 5', () => {
    const c = coach({ id: 'a', specialties: [{ id: 'routeRunning', level: 1 }] });
    let p = newCoachProgress(c);
    p = addSpecialtyXp(c, p, 'routeRunning', 130).prog;
    expect(specialtyLevel(c, p, 'routeRunning')).toBe(2);
    for (let i = 0; i < 50; i++) p = addSpecialtyXp(c, p, 'routeRunning', 500).prog;
    expect(specialtyLevel(c, p, 'routeRunning')).toBe(5);
  });

  it('unlocks more plays with level but keeps the style core', () => {
    const c = coach({ id: 'a', stars: 1, ceiling: 5, offenseStyle: 'deep' });
    expect(knownPlays(c)).toEqual(['VERTS', 'SMASH', 'SLANTS']);
    let p = newCoachProgress(c);
    for (let i = 0; i < 40; i++) p = addCoachXp(c, p, 140).prog;
    expect(knownPlays(c, p)).toHaveLength(5);
    expect(knownCoverages(coach({ id: 'd', defenseStyle: 'zone', stars: 1 }))).toEqual(['zone', 'robber']);
  });
});

describe('play calling', () => {
  it('a 5-star OC makes the right call more often than a 1-star OC, but neither is perfect', () => {
    const low = bestCallRate(coach({ id: 'l', stars: 1, ceiling: 1, offenseStyle: 'balanced' }));
    const high = bestCallRate(coach({ id: 'h', stars: 5, ceiling: 5, offenseStyle: 'balanced' }));
    expect(high).toBeGreaterThan(low + 0.1);
    expect(high).toBeLessThan(1);
    expect(low).toBeGreaterThan(0.1);
  });

  it('different offensive styles call different plays', () => {
    const count = (style: Coach['offenseStyle']) => {
      const c = coach({ id: style, stars: 3, offenseStyle: style });
      const rng = new Rng(3);
      const tally: Record<string, number> = {};
      for (let i = 0; i < 600; i++) {
        const d = chooseOffensePlay({ coach: c }, ctx, i % 2 ? 'man' : 'cover2', { man: 0, zone: 0 }, personnel, {}, null, 50, rng);
        tally[d.play] = (tally[d.play] ?? 0) + 1;
      }
      return tally;
    };
    const deep = count('deep');
    const short = count('short');
    expect(deep.VERTS ?? 0).toBeGreaterThan(100);
    expect(short.VERTS ?? 0).toBeLessThan(20);
    expect(short['CURL-FLAT'] ?? 0).toBeGreaterThan(deep['CURL-FLAT'] ?? 0);
  });

  it('defensive styles prefer different coverages, and a 5-star DC reads the offense better', () => {
    const tally = (c: Coach) => {
      const rng = new Rng(5);
      const t: Record<string, number> = {};
      let right = 0;
      for (let i = 0; i < 2000; i++) {
        const concept = (['quick', 'intermediate', 'deep'] as const)[i % 3];
        const r = chooseCoverage({ coach: c }, concept, { quick: 2, intermediate: 2, deep: 2 }, 50, rng);
        t[r.coverage] = (t[r.coverage] ?? 0) + 1;
        if (r.read) right++;
      }
      return { t, right };
    };
    const man = tally(coach({ id: 'm', stars: 3, defenseStyle: 'man' }));
    const zone = tally(coach({ id: 'z', stars: 3, defenseStyle: 'zone' }));
    expect(man.t.man ?? 0).toBeGreaterThan(zone.t.man ?? 0);
    expect(zone.t.zone ?? 0).toBeGreaterThan(man.t.zone ?? 0);
    const one = tally(coach({ id: 'o', stars: 1, ceiling: 1 }));
    const five = tally(coach({ id: 'f', stars: 5, ceiling: 5 }));
    expect(five.right).toBeGreaterThan(one.right * 2);
  });

  it('a 5-star DC allows fewer points than a 1-star DC over many simulated drives, without guaranteeing stops', () => {
    const points = (c: Coach | null) => {
      const m = new Match(DEFAULT_RULES, new Rng(11));
      const mc = new MatchCoaching(null, c ? { coach: c } : null, neutralChem, { name: 'Celje Storm', strength: 0.5 }, personnel, 9);
      let tds = 0;
      for (let i = 0; i < 1500; i++) {
        m.clock = 9999;
        if (m.simulateCpuDrive(mc).outcome === 'td') tds++;
      }
      return { tds, log: mc.log };
    };
    const one = points(coach({ id: 'o', stars: 1, ceiling: 1, defenseStyle: 'balanced' }));
    const five = points(coach({ id: 'f', stars: 5, ceiling: 5, defenseStyle: 'balanced' }));
    expect(five.tds).toBeLessThan(one.tds);
    expect(five.tds).toBeGreaterThan(0);
    expect(five.log.dcGoodCalls / five.log.dcPlays).toBeGreaterThan(one.log.dcGoodCalls / one.log.dcPlays);
  });

  it('without coaches a CPU drive is simulated exactly as before', () => {
    const a = new Match(DEFAULT_RULES, new Rng(4));
    const b = new Match(DEFAULT_RULES, new Rng(4));
    const mc = new MatchCoaching(null, null, neutralChem, { name: 'X', strength: 0.5 }, personnel, 1);
    for (let i = 0; i < 20; i++) expect(b.simulateCpuDrive(mc)).toEqual(a.simulateCpuDrive());
  });
});

describe('coaching chemistry', () => {
  it('rates compatible staff higher than clashing staff, and complementary styles are not punished', () => {
    const fieryOff = coach({ id: 'a', philosophy: 'offense', traits: ['fiery'], specialties: [{ id: 'catching', level: 1 }] });
    const fieryDef = coach({ id: 'b', philosophy: 'defense', traits: ['fiery'], specialties: [{ id: 'catching', level: 1 }] });
    const calmOff = coach({ id: 'c', philosophy: 'offense', traits: ['calm'], specialties: [{ id: 'flagPulling', level: 1 }] });
    const low = pairChemistry(fieryOff, fieryDef).score;
    const high = pairChemistry(fieryOff, calmOff).score;
    expect(high).toBeGreaterThan(low + 15);
    const balancedDef = coach({ id: 'd', philosophy: 'balanced', traits: ['calm'], specialties: [{ id: 'flagPulling', level: 1 }] });
    expect(pairChemistry(fieryOff, balancedDef).score).toBeGreaterThanOrEqual(50);
  });

  it('handles one coach in several roles', () => {
    const a = coach({ id: 'a' });
    const chem = staffChemistry({ HC: 'a', OC: 'a', DC: 'a' }, () => a);
    expect(chem.overall).toBe(COACHING_CONFIG.chemistry.selfPair);
  });

  it('high chemistry improves the OC read chance a little', () => {
    const c = coach({ id: 'a', stars: 3, offenseStyle: 'balanced' });
    expect(bestCallRate(c, 100)).toBeGreaterThan(bestCallRate(c, 0));
  });
});

describe('training specialties', () => {
  const pl = pool();
  const qb = pl.players.find((p) => p.position === 'QB')!;
  const wr = pl.players.find((p) => p.position === 'WR')!;
  const cb = pl.players.find((p) => p.position === 'CB')!;
  const lib: CoachLibrary = {
    coaches: [
      coach({ id: 'oc', stars: 4, specialties: [{ id: 'routeRunning', level: 3 }, { id: 'passingAccuracy', level: 3 }] }),
      coach({ id: 'dc', stars: 4, specialties: [{ id: 'flagPulling', level: 3 }] }),
      coach({ id: 'hc', stars: 3, specialties: [{ id: 'physicalConditioning', level: 2 }] }),
      coach({ id: 'weak', stars: 1, ceiling: 1, specialties: [{ id: 'routeRunning', level: 1 }] }),
    ],
  };
  const staffed = (ids: { HC?: string; OC?: string; DC?: string }) => {
    let c = newCareer(pl, team, 1);
    for (const [r, id] of Object.entries(ids)) c = assignCoach(c, lib, r as 'HC', id!);
    return c;
  };

  it('position decides who benefits: route running helps receivers more than the QB', () => {
    expect(positionFit('WR', 'agility')).toBeGreaterThan(positionFit('QB', 'agility'));
    const src = trainingSources(coachingContext(staffed({ OC: 'oc' }), lib));
    const wrLines = coachingBonus(wr, 100, src).lines.filter((l) => l.specialty === 'routeRunning');
    const qbLines = coachingBonus(qb, 100, src).lines.filter((l) => l.specialty === 'routeRunning');
    const sum = (ls: { xp: number }[]) => ls.reduce((a, l) => a + l.xp, 0);
    expect(sum(wrLines)).toBeGreaterThan(sum(qbLines) * 1.5);
    // And passing accuracy helps the QB, not the receiver.
    const acc = (p: typeof qb) => sum(coachingBonus(p, 100, src).lines.filter((l) => l.attr === 'throwing'));
    expect(acc(qb)).toBeGreaterThan(acc(wr) * 3);
  });

  it('OC specialties only count for the OC role; DC specialties help defenders; HC helps everyone a bit', () => {
    const ocAsDc = trainingSources(coachingContext(staffed({ DC: 'oc' }), lib));
    expect(ocAsDc).toHaveLength(0);
    const dc = trainingSources(coachingContext(staffed({ DC: 'dc' }), lib));
    const pulls = (p: typeof qb) => coachingBonus(p, 100, dc).lines.filter((l) => l.attr === 'flagPulling').reduce((a, l) => a + l.xp, 0);
    expect(pulls(cb)).toBeGreaterThan(pulls(wr) * 2);
    const hc = trainingSources(coachingContext(staffed({ HC: 'hc' }), lib));
    expect(coachingBonus(qb, 100, hc).total).toBeGreaterThan(0);
    expect(coachingBonus(cb, 100, hc).total).toBeGreaterThan(0);
  });

  it('DC drills are built for defenders: interception training helps a CB far more than a receiver', () => {
    const l2: CoachLibrary = { coaches: [coach({ id: 'ih', stars: 3, specialties: [{ id: 'interceptions', level: 3 }] })] };
    let c = newCareer(pl, team, 1);
    c = assignCoach(c, l2, 'DC', 'ih');
    const src = trainingSources(coachingContext(c, l2));
    expect(coachingBonus(cb, 1000, src).total).toBeGreaterThan(coachingBonus(wr, 1000, src).total * 2);
  });

  it('a better coach gives more, and the bonus is capped', () => {
    const good = trainingSources(coachingContext(staffed({ OC: 'oc' }), lib));
    const weak = trainingSources(coachingContext(staffed({ OC: 'weak' }), lib));
    expect(coachingBonus(wr, 100, good).total).toBeGreaterThan(coachingBonus(wr, 100, weak).total);
    const many = [...good, ...good, ...good, ...good, ...good];
    expect(coachingBonus(wr, 100, many).total).toBeLessThanOrEqual(100 * COACHING_CONFIG.training.maxBonusShare + 1);
    expect(coachingBonus(wr, 0, good).total).toBe(0);
  });

  it('training never pushes an attribute past its maximum', () => {
    const c = newCareer(pl, team, 1);
    const prog = c.progress[c.roster[0]] ?? { ...Object.values(c.progress)[0] };
    const p = pl.players.find((x) => x.id === prog.playerId)!;
    const lines = [{ role: 'OC' as const, coachId: 'oc', specialty: 'catching' as const, attr: 'catching' as const, xp: 5000 }];
    const r = applyTraining(p, prog, lines, attrValue);
    expect(attrValue(p, r.prog, 'catching')).toBe(p.attrs.catching.max);
    expect(r.gained.catching).toBe(p.attrs.catching.max - p.attrs.catching.cur);
    expect(r.prog.trainingProgress?.catching).toBe(0);
  });

  it('one coach in three roles is credited once, at less than three times the XP', () => {
    const c = staffed({ HC: 'oc', OC: 'oc', DC: 'oc' });
    const log: CoachingLog = { calls: 20, reads: 8, goodCalls: 10, touchdowns: 2, explosive: 2, byPlay: {}, dcPlays: 12, dcReads: 3, dcGoodCalls: 6, stops: 2, interceptions: 1, tdAllowed: 1, byCoverage: {} };
    const stats: Record<string, PlayerStats> = Object.fromEntries(c.roster.map((id) => [id, { ...emptyStats(), catches: 3, recYards: 30 }]));
    const after = applyMatch(c, pl, { opponent: 'X', home: 21, away: 7, stats, coaching: log }, lib);
    const rec = after.matches[0].coaching!;
    expect(Object.keys(rec.coaches)).toEqual(['oc']);
    expect(rec.coaches.oc.roles).toEqual(['HC', 'OC', 'DC']);
    expect(rec.coaches.oc.xp).toBeLessThanOrEqual(COACHING_CONFIG.xp.capPerMatch * 1.3 + 1);
    // Players got coaching XP, shown as its own line.
    const anyId = c.roster[1];
    expect(after.matches[0].parts[anyId].some((p) => p.label.startsWith('Coaching'))).toBe(true);
  });

  it('coaches gain XP after matches and everything survives a save/load round trip', () => {
    let c = staffed({ HC: 'hc', OC: 'oc', DC: 'dc' });
    expect(careerChemistry(c, lib).overall).toBeGreaterThan(0);
    const log: CoachingLog = { calls: 20, reads: 8, goodCalls: 10, touchdowns: 2, explosive: 2, byPlay: {}, dcPlays: 12, dcReads: 3, dcGoodCalls: 6, stops: 2, interceptions: 1, tdAllowed: 1, byCoverage: {} };
    const stats: Record<string, PlayerStats> = Object.fromEntries(c.roster.map((id) => [id, { ...emptyStats(), catches: 3, recYards: 30 }]));
    c = applyMatch(c, pl, { opponent: 'X', home: 21, away: 7, stats, coaching: log }, lib);
    for (const id of ['hc', 'oc', 'dc']) expect(c.matches[0].coaching!.coaches[id].xp).toBeGreaterThan(0);
    const reloaded = JSON.parse(JSON.stringify(c));
    expect(reloaded.coaches).toEqual(c.coaches);
    expect(reloaded.staff).toEqual({ HC: 'hc', OC: 'oc', DC: 'dc' });
    expect(reloaded.progress).toEqual(c.progress);
    const again = applyMatch(reloaded, pl, { opponent: 'Y', home: 7, away: 14, stats, coaching: log }, lib);
    expect(again.coaches!.oc.xp + again.coaches!.oc.level * 1000).toBeGreaterThan(c.coaches!.oc.xp + c.coaches!.oc.level * 1000);
  });

  it('a save from before coaching still plays a match', () => {
    const c = newCareer(pl, team, 1);
    const stats = Object.fromEntries(c.roster.map((id) => [id, emptyStats()]));
    const after = applyMatch(c, pl, { opponent: 'X', home: 7, away: 0, stats });
    expect(after.matches[0].coaching).toBeUndefined();
  });
});

describe('OC runs and double QB plays', () => {
  const runShare = (style: Coach['offenseStyle'], c2: PlayContext = ctx, n = 1500) => {
    const c = coach({ id: `oc-${style}`, offenseStyle: style, stars: 3 });
    const rng = new Rng(3);
    let runs = 0;
    for (let i = 0; i < n; i++) {
      const d = chooseOffensePlay({ coach: c, prog: newCoachProgress(c) }, c2, rng.chance(0.5) ? 'man' : 'cover2', { man: 3, zone: 3 }, personnel, {}, null, 50, rng);
      if (d.play in RUN_PROFILES && RUN_PROFILES[d.play].kind === 'run') runs++;
    }
    return runs / n;
  };

  it('the OC knows a style-based set of runs (more with stars) and calls them at a sensible rate', () => {
    const c = coach({ id: 'g1', offenseStyle: 'ground', stars: 1 });
    const c5 = coach({ id: 'g5', offenseStyle: 'ground', stars: 5 });
    expect(knownRunPlays(c).length).toBeLessThan(knownRunPlays(c5).length);
    expect(knownRunPlays(c)[0]).toBe(COACHING_CONFIG.offenseStyles.ground.runBook[0]);
    const balanced = runShare('balanced');
    expect(balanced).toBeGreaterThan(0.15);
    expect(balanced).toBeLessThan(0.6);
    expect(runShare('ground')).toBeGreaterThan(runShare('deep'));
    // Third and long: fewer runs than first and ten.
    expect(runShare('balanced', { ...ctx, down: 3, toGo: 14 })).toBeLessThan(balanced);
  });

  it('never calls a play that is not available, and recommends plays that fit the lineup', () => {
    const c = coach({ id: 'cr', offenseStyle: 'creative', stars: 5 });
    const rng = new Rng(5);
    for (let i = 0; i < 300; i++) {
      const d = chooseOffensePlay({ coach: c }, ctx, 'man', { man: 1, zone: 1 }, personnel, {}, null, 50, rng, ['VERTS', 'SLANTS']);
      expect(['VERTS', 'SLANTS']).toContain(d.play);
    }
    const fastRb = recommendPlays({ coach: c }, { ...personnel, qb2Arm: 0.2, speed: 0.95, agility: 0.2 });
    expect(RUN_PROFILES[fastRb[0].play].needs).toBe('speed');
    const shiftyRb = recommendPlays({ coach: c }, { ...personnel, qb2Arm: 0.2, speed: 0.2, agility: 0.95 });
    expect(RUN_PROFILES[shiftyRb[0].play].needs).toBe('agility');
    const armedWr = recommendPlays({ coach: c }, { ...personnel, qb2Arm: 0.95, speed: 0.3, agility: 0.3 });
    expect(RUN_PROFILES[armedWr[0].play].needs).toBe('qb2Arm');
  });
});
