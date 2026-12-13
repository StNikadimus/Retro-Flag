import { attrValue } from './career';
import { ATTR_KEYS, OVERALL_WEIGHTS, POSITION_GROUP } from './config';
import { CAREER_CONFIG, type AttrKey } from './config';
import type { Career } from './types';
import type { PlayerPool } from './pool';
import type { PoolPlayer } from './pool';
import type { PlayerStats } from './stats';
import type { PlayerProgress } from './types';

/** XP needed to go from `level` to `level + 1` (0 at the max level). */
export function xpToNext(level: number): number {
  const l = CAREER_CONFIG.levels;
  if (level >= l.maxLevel) return 0;
  return Math.round(l.base * Math.pow(l.growth, level - 1));
}

export interface XpGain {
  before: { xp: number; level: number; points: number };
  after: { xp: number; level: number; points: number };
  earned: number;
  levelsGained: number;
}

/** Adds XP, levelling up as many times as it covers. At the max level XP stops counting. */
export function addXp(prog: PlayerProgress, earned: number): { prog: PlayerProgress; gain: XpGain } {
  const before = { xp: prog.xp, level: prog.level, points: prog.points };
  let { xp, level, points } = before;
  const gainXp = Math.max(0, Math.round(earned));
  xp += gainXp;
  let levelsGained = 0;
  while (level < CAREER_CONFIG.levels.maxLevel && xp >= xpToNext(level)) {
    xp -= xpToNext(level);
    level++;
    levelsGained++;
    points += CAREER_CONFIG.levels.pointsPerLevel;
  }
  if (level >= CAREER_CONFIG.levels.maxLevel) xp = 0;
  const history = levelsGained ? [...prog.history, { at: new Date().toISOString(), text: `Reached level ${level}` }] : prog.history;
  return { prog: { ...prog, xp, level, points, history }, gain: { before, after: { xp, level, points }, earned: gainXp, levelsGained } };
}

/**
 * XP from one game's stats. Each stat type is capped so one repeated action
 * cannot farm XP, and the whole game is capped per player.
 */
export function xpFromStats(s: PlayerStats, won: boolean): { total: number; parts: { label: string; xp: number }[] } {
  const x = CAREER_CONFIG.xp;
  const cap = (v: number) => Math.max(-x.capPerStat, Math.min(x.capPerStat, v));
  const parts = [
    { label: 'Played', xp: x.perGamePlayed },
    { label: 'Completions', xp: cap(s.completions * x.perCompletion) },
    { label: 'Passing yards', xp: cap(s.passYards * x.perPassYard) },
    { label: 'Passing TDs', xp: cap(s.passTd * x.perPassTd) },
    { label: 'Interceptions thrown', xp: cap(s.intThrown * x.perInterceptionThrown) },
    { label: 'Catches', xp: cap(s.catches * x.perCatch) },
    { label: 'Receiving yards', xp: cap(s.recYards * x.perReceivingYard) },
    { label: 'Yards after catch', xp: cap(s.yac * x.perYardAfterCatch) },
    { label: 'Rushing yards', xp: cap((s.rushYards ?? 0) * x.perRushYard) },
    { label: 'Touchdowns', xp: cap(s.td * x.perTouchdown) },
    { label: 'Flag grabs dodged', xp: cap(s.dodges * x.perFlagDodge) },
    { label: 'Flag pulls', xp: cap(s.flagPulls * x.perFlagPull) },
    { label: 'Interceptions', xp: cap(s.ints * x.perInterception) },
    { label: 'Team win', xp: won ? x.winBonus : 0 },
  ]
    .map((p) => ({ ...p, xp: Math.round(p.xp) }))
    .filter((p) => p.xp !== 0);
  const total = Math.max(0, Math.min(x.capPerGame, parts.reduce((a, p) => a + p.xp, 0)));
  return { total, parts };
}

export function upgradeCost(current: number): number {
  const u = CAREER_CONFIG.upgrade;
  return current >= u.expensiveFrom ? u.expensiveCost : u.cost;
}

export type UpgradeCheck = { ok: true; cost: number; from: number; to: number } | { ok: false; reason: string };

export function canUpgrade(p: PoolPlayer, prog: PlayerProgress | undefined, k: AttrKey): UpgradeCheck {
  if (!prog) return { ok: false, reason: 'Not on your roster.' };
  const from = attrValue(p, prog, k);
  if (from >= p.attrs[k].max) return { ok: false, reason: `At its maximum (${p.attrs[k].max}).` };
  const cost = upgradeCost(from);
  if (prog.points < cost) return { ok: false, reason: `Needs ${cost} point${cost > 1 ? 's' : ''}; you have ${prog.points}.` };
  return { ok: true, cost, from, to: from + 1 };
}

/** Spends points for +1. Throws when the upgrade is not allowed. */
export function applyUpgrade(p: PoolPlayer, prog: PlayerProgress, k: AttrKey): PlayerProgress {
  const c = canUpgrade(p, prog, k);
  if (!c.ok) throw new Error(c.reason);
  return { ...prog, points: prog.points - c.cost, upgrades: { ...prog.upgrades, [k]: (prog.upgrades[k] ?? 0) + 1 } };
}

/** True when the player can spend points on at least one attribute right now. */
export function canUpgradeAny(p: PoolPlayer, prog: PlayerProgress | undefined): boolean {
  return ATTR_KEYS.some((k) => canUpgrade(p, prog, k).ok);
}

/** Roster players who can be upgraded, lineup first: the after-game upgrade screen shows them in this order. */
export function upgradeQueue(c: Career, pool: PlayerPool): string[] {
  const inLineup = new Set(Object.values(c.lineup));
  return c.roster
    .filter((id) => {
      const p = pool.players.find((x) => x.id === id);
      return !!p && canUpgradeAny(p, c.progress[id]);
    })
    .sort((a, b) => Number(inLineup.has(b)) - Number(inLineup.has(a)));
}

/** The attributes that matter most for a player's position, most important first. */
export function keyAttributes(p: PoolPlayer, count = 4): AttrKey[] {
  const w = OVERALL_WEIGHTS[POSITION_GROUP[p.position] ?? 'receiver'];
  return (Object.keys(w) as AttrKey[]).sort((a, b) => (w[b] ?? 0) - (w[a] ?? 0)).slice(0, count);
}
