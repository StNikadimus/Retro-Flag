import { Rng } from '../sim/rng';
import { AWAY_DEFENSE, type RosterEntry } from '../sim/teams';
import type { Attributes, DefenseRole, OffenseRole } from '../sim/types';
import { ATTR_KEYS, CAREER_CONFIG, LINEUP_ROLES, ROLE_FIT, type AttrKey } from './config';
import { baseOverall, ceilingOverall, overallFrom, playerName, type PlayerPool, type PoolPlayer } from './pool';
import type { Career, PlayerProgress } from './types';

/**
 * Career rules that do not depend on the UI: who you own, what they cost, what
 * they are worth on the field. Every function takes the pool and the career and
 * returns new values; callers save the result.
 */

const round1 = (n: number) => Math.round(n * 10) / 10;
export const money = (m: number): string => `$${round1(m).toFixed(1)}M`;

/** Contract demand in millions: rating now plus room to grow. */
export function salaryFor(p: PoolPlayer): number {
  const s = CAREER_CONFIG.salary;
  const ovr = baseOverall(p);
  const growth = Math.max(0, ceilingOverall(p) - ovr);
  const v = s.base + s.perOverall * Math.max(0, ovr - s.floor) + s.perPotential * growth;
  return round1(Math.max(s.min, Math.min(s.max, v)));
}

export function newProgress(p: PoolPlayer, acquired: PlayerProgress['acquired'], draftStage: number | null = null): PlayerProgress {
  return {
    playerId: p.id,
    acquired,
    draftStage,
    salary: salaryFor(p),
    xp: 0,
    level: 1,
    points: 0,
    upgrades: {},
    history: [{ at: new Date().toISOString(), text: acquired === 'starter' ? 'Joined as a free starting player' : `Drafted in stage ${(draftStage ?? 0) + 1}` }],
  };
}

/** Attribute value with career upgrades, never above the player's maximum. */
export function attrValue(p: PoolPlayer, prog: PlayerProgress | undefined, k: AttrKey): number {
  const a = p.attrs[k];
  return Math.min(a.max, a.cur + Math.max(0, prog?.upgrades[k] ?? 0) + Math.max(0, prog?.trained?.[k] ?? 0));
}
export function attrValues(p: PoolPlayer, prog: PlayerProgress | undefined): Record<AttrKey, number> {
  return Object.fromEntries(ATTR_KEYS.map((k) => [k, attrValue(p, prog, k)])) as Record<AttrKey, number>;
}
export const careerOverall = (p: PoolPlayer, prog: PlayerProgress | undefined): number => overallFrom(p.position, attrValues(p, prog));

export const findPlayer = (pool: PlayerPool, id: string): PoolPlayer | undefined => pool.players.find((p) => p.id === id);

/** Owned players that still exist in the pool file. */
export function ownedPlayers(c: Career, pool: PlayerPool): PoolPlayer[] {
  return c.roster.map((id) => findPlayer(pool, id)).filter((p): p is PoolPlayer => !!p);
}

export interface CapInfo {
  cap: number;
  total: number;
  remaining: number;
}
/** TOTAL SALARY = sum of every owned player's salary. REMAINING = CAP - TOTAL. */
export function capInfo(c: Career): CapInfo {
  const total = round1(c.roster.reduce((s, id) => s + (c.progress[id]?.salary ?? 0), 0));
  return { cap: c.salaryCap, total, remaining: round1(c.salaryCap - total) };
}

/** Best spot-by-spot lineup from the owned players. */
export function autoLineup(c: Career, pool: PlayerPool): Career['lineup'] {
  const owned = ownedPlayers(c, pool);
  const used = new Set<string>();
  const lineup: Career['lineup'] = {};
  for (const role of LINEUP_ROLES) {
    const fit = ROLE_FIT[role];
    const ranked = owned
      .filter((p) => !used.has(p.id))
      .map((p) => {
        const idx = fit.indexOf(p.position);
        const fitScore = idx < 0 ? 0 : 30 - idx * 6;
        return { p, score: fitScore + careerOverall(p, c.progress[p.id]) };
      })
      .sort((a, b) => b.score - a.score);
    if (ranked[0]) {
      lineup[role] = ranked[0].p.id;
      used.add(ranked[0].p.id);
    }
  }
  return lineup;
}

export const lineupFilled = (c: Career, pool: PlayerPool): boolean => LINEUP_ROLES.every((r) => !!c.lineup[r] && !!findPlayer(pool, c.lineup[r]!));

/** 1..99 ratings to the simulation's units. Upgraded values change these, so upgrades change real play. */
export function toSimAttributes(v: Record<AttrKey, number>): Attributes {
  const u = (x: number) => Math.max(0.01, Math.min(1, x / 100));
  return {
    speed: 5 + 3 * u(v.speed),
    accel: 16 + 12 * u(v.acceleration),
    catching: u(v.catching),
    pulling: u(v.flagPulling),
    awareness: u(v.awareness),
    agility: u(v.agility),
    throwAccuracy: u(v.throwing),
    throwPower: u(v.throwPower),
    stamina: u(v.stamina),
    dipSkill: u(v.dipping),
  };
}

/** The lineup as the simulation plays it, or null if a spot is empty. */
export function simOffense(c: Career, pool: PlayerPool): { entries: RosterEntry<OffenseRole>[]; roleToId: Record<string, string> } | null {
  if (!lineupFilled(c, pool)) return null;
  const roleToId: Record<string, string> = {};
  const entries = LINEUP_ROLES.map((role) => {
    const p = findPlayer(pool, c.lineup[role]!)!;
    roleToId[role] = p.id;
    return { role, number: p.number, name: p.lastName, attrs: toSimAttributes(attrValues(p, c.progress[p.id])) };
  });
  return { entries, roleToId };
}

/**
 * Five free players from the library. They come from below the elite range so
 * the best players stay in the draft, and the first pick is a quarterback when
 * one exists. Never invents players: with fewer eligible, fewer are given.
 */
export function chooseStarters(pool: PlayerPool, seed: number): PoolPlayer[] {
  const cfg = CAREER_CONFIG;
  const rng = new Rng(seed);
  const shuffled = [...pool.players].map((p) => ({ p, k: rng.next() })).sort((a, b) => a.k - b.k).map((x) => x.p);
  const eligible = shuffled.filter((p) => baseOverall(p) <= cfg.startingMaxOverall);
  // Not enough below the limit: fill from the lowest-rated of the rest.
  const rest = shuffled.filter((p) => baseOverall(p) > cfg.startingMaxOverall).sort((a, b) => baseOverall(a) - baseOverall(b));
  const candidates = [...eligible, ...rest];
  const out: PoolPlayer[] = [];
  for (const role of LINEUP_ROLES) {
    if (out.length >= cfg.startingPlayers) break;
    const pick = ROLE_FIT[role].map((pos) => candidates.find((p) => p.position === pos && !out.includes(p))).find(Boolean);
    if (pick) out.push(pick);
  }
  for (const p of candidates) {
    if (out.length >= cfg.startingPlayers) break;
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

const uid = () => `car_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function newCareer(pool: PlayerPool, team: { name: string; abbr: string; color: string }, seed = Date.now()): Career {
  const starters = chooseStarters(pool, seed);
  const now = new Date().toISOString();
  const c: Career = {
    format: 'retro-flag-career',
    version: 1,
    id: uid(),
    createdAt: now,
    updatedAt: now,
    teamName: team.name.trim() || 'My Team',
    teamAbbr: (team.abbr.trim() || team.name.trim().slice(0, 3) || 'YOU').toUpperCase().slice(0, 4),
    teamColor: team.color,
    stage: 'starters',
    starters: starters.map((p) => p.id),
    roster: starters.map((p) => p.id),
    lineup: {},
    progress: Object.fromEntries(starters.map((p) => [p.id, newProgress(p, 'starter')])),
    salaryCap: CAREER_CONFIG.salary.cap,
    tutorial: { done: false, skipped: false, lessons: [] },
    league: null,
    draft: null,
    matches: [],
    pendingReport: null,
    missing: [],
  };
  c.lineup = autoLineup(c, pool);
  return c;
}

/**
 * Brings a saved career in line with the current pool file: players deleted
 * from the library are listed as missing and taken out of the lineup (their
 * progress is kept, so they return if the player comes back).
 */
export function reconcile(c: Career, pool: PlayerPool): Career {
  if (!pool.players.length) return c;
  const missing = c.roster.filter((id) => !findPlayer(pool, id));
  const lineup = { ...c.lineup };
  let changed = missing.join() !== c.missing.join();
  for (const r of LINEUP_ROLES) {
    if (lineup[r] && !findPlayer(pool, lineup[r]!)) {
      delete lineup[r];
      changed = true;
    }
  }
  return changed ? { ...c, missing, lineup } : c;
}

export function describePlayer(p: PoolPlayer): string {
  return `${playerName(p)} (${p.position})`;
}

/** Strengths and weaknesses: the player's best and worst attributes for display. */
export function strengths(p: PoolPlayer, prog?: PlayerProgress): { best: AttrKey[]; worst: AttrKey[] } {
  const v = attrValues(p, prog);
  const sorted = [...ATTR_KEYS].sort((a, b) => v[b] - v[a]);
  return { best: sorted.slice(0, 2), worst: sorted.slice(-2).reverse() };
}

/**
 * Opponent defense for a career game or the tutorial: the game's built-in
 * defenders scaled by opponent strength (0..1). 0.5 plays like an exhibition game.
 */
export function opponentDefense(strength: number): RosterEntry<DefenseRole>[] {
  const f = 0.8 + 0.4 * Math.max(0, Math.min(1, strength));
  return AWAY_DEFENSE.map((e) => ({
    ...e,
    attrs: { ...e.attrs, speed: e.attrs.speed * (0.9 + 0.1 * f), pulling: Math.min(1, e.attrs.pulling * f), awareness: Math.min(1, e.attrs.awareness * f) },
  }));
}

/** Tutorial opponents: slower defenders with weak flag pulls, so every lesson can be learned. */
export function trainingDefense(): RosterEntry<DefenseRole>[] {
  return AWAY_DEFENSE.map((e) => ({ ...e, attrs: { ...e.attrs, speed: e.attrs.speed * 0.78, accel: e.attrs.accel * 0.8, pulling: e.attrs.pulling * 0.45, awareness: e.attrs.awareness * 0.4 } }));
}
