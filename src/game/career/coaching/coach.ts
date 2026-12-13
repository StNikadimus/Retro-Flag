import { CUSTOM_PLAYS, customPlaysAt, customUnlockLevel, isCustomPlay } from '../../customPlays';
import { ALL_COVERAGES, COACHING_CONFIG, PLAY_PROFILES, type CpuCoverage } from './config';
import { COACH_ROLES, MAX_SPECIALTY_LEVEL, SPECIALTIES, type Coach, type CoachRole, type SpecialtyId, type Trait } from './schema';

/**
 * A coach's career-owned progress. The coach record itself stays in the Coach
 * Library; a career keeps one of these per coach it has employed, so the same
 * coach in two roles is still one record with one XP bar.
 */
export interface CoachProgress {
  coachId: string;
  xp: number;
  level: number;
  /** Specialty proficiency grown in this career (starts at the library level). */
  specialties: Partial<Record<SpecialtyId, { level: number; xp: number }>>;
  matches: number;
  history: { at: string; text: string }[];
}

export type Staff = Record<CoachRole, string | null>;
export const emptyStaff = (): Staff => ({ HC: null, OC: null, DC: null });

const L = COACHING_CONFIG.levels;

export function coachXpToNext(level: number): number {
  if (level >= L.maxLevel) return 0;
  return Math.round(L.base * Math.pow(L.growth, level - 1));
}

/** Highest level a coach can reach: the last level before the star above his ceiling. */
export function levelCap(c: Coach): number {
  return c.ceiling >= 5 ? L.maxLevel : L.starLevels[c.ceiling] - 1;
}

export function newCoachProgress(c: Coach): CoachProgress {
  const specialties: CoachProgress['specialties'] = {};
  for (const s of c.specialties) specialties[s.id] = { level: s.level, xp: 0 };
  return { coachId: c.id, xp: 0, level: L.starLevels[c.stars - 1], specialties, matches: 0, history: [] };
}

/** Current stars from level, never below the library rating or above the ceiling. */
export function coachStars(c: Coach, prog?: CoachProgress): number {
  const level = prog?.level ?? L.starLevels[c.stars - 1];
  let s = 1;
  L.starLevels.forEach((lv, i) => {
    if (level >= lv) s = i + 1;
  });
  return Math.max(c.stars, Math.min(c.ceiling, s));
}

/** 0..1 decision skill: mostly stars, a little from level inside the star band. */
export function coachSkill(c: Coach, prog?: CoachProgress): number {
  const stars = coachStars(c, prog);
  const level = prog?.level ?? L.starLevels[c.stars - 1];
  return Math.min(1, ((stars - 1) / 4) * 0.85 + (level / L.maxLevel) * 0.15);
}

export function traitSum(c: Coach | null | undefined, key: 'read' | 'noise' | 'learn' | 'adapt' | 'repeat' | 'training'): number {
  if (!c) return 0;
  return c.traits.reduce((a, t: Trait) => a + (COACHING_CONFIG.traits[t]?.[key] ?? 0), 0);
}

export function specialtyLevel(c: Coach, prog: CoachProgress | undefined, id: SpecialtyId): number {
  const own = c.specialties.find((s) => s.id === id);
  if (!own) return 0;
  return Math.max(own.level, prog?.specialties[id]?.level ?? own.level);
}

export interface CoachXpResult {
  prog: CoachProgress;
  earned: number;
  levelBefore: number;
  levelAfter: number;
  starsBefore: number;
  starsAfter: number;
}

/** Adds coach XP (scaled by the coach's growth rate and traits) up to his level cap. */
export function addCoachXp(c: Coach, prog: CoachProgress, raw: number, note?: string): CoachXpResult {
  const rate = L.growthRate[c.growth] * (1 + traitSum(c, 'learn'));
  const earned = Math.max(0, Math.round(raw * rate));
  const cap = levelCap(c);
  const levelBefore = prog.level;
  const starsBefore = coachStars(c, prog);
  let { xp, level } = prog;
  xp += earned;
  while (level < cap && xp >= coachXpToNext(level)) {
    xp -= coachXpToNext(level);
    level++;
  }
  if (level >= cap) xp = Math.min(xp, Math.max(0, coachXpToNext(level) - 1));
  const next: CoachProgress = { ...prog, xp, level, matches: prog.matches + 1 };
  const starsAfter = coachStars(c, next);
  const history = [...prog.history];
  if (note) history.push({ at: new Date().toISOString(), text: note });
  if (level > levelBefore) history.push({ at: new Date().toISOString(), text: `Reached coach level ${level}` });
  if (starsAfter > starsBefore) history.push({ at: new Date().toISOString(), text: `Promoted to ${starsAfter} stars` });
  next.history = history.slice(-30);
  return { prog: next, earned, levelBefore, levelAfter: level, starsBefore, starsAfter };
}

/** Grows one specialty. Returns the new progress and how many levels it gained. */
export function addSpecialtyXp(c: Coach, prog: CoachProgress, id: SpecialtyId, raw: number): { prog: CoachProgress; ups: number } {
  const cur = specialtyLevel(c, prog, id);
  if (!cur) return { prog, ups: 0 };
  const rate = L.growthRate[c.growth] * (1 + traitSum(c, 'learn'));
  let level = cur;
  let xp = (prog.specialties[id]?.xp ?? 0) + Math.max(0, raw * rate);
  const need = COACHING_CONFIG.specialty.xpPerLevel;
  let ups = 0;
  while (level < MAX_SPECIALTY_LEVEL && xp >= need[level - 1]) {
    xp -= need[level - 1];
    level++;
    ups++;
  }
  if (level >= MAX_SPECIALTY_LEVEL) xp = 0;
  const history = ups ? [...prog.history, { at: new Date().toISOString(), text: `${SPECIALTIES[id].name} improved to level ${level}` }].slice(-30) : prog.history;
  return { prog: { ...prog, specialties: { ...prog.specialties, [id]: { level, xp: Math.round(xp * 10) / 10 } }, history }, ups };
}

/** Offensive plays this coach knows: his style's core plays, then more as he levels up. */
export function knownPlays(c: Coach, prog?: CoachProgress): string[] {
  const core = COACHING_CONFIG.offenseStyles[c.offenseStyle].core.filter((n) => n in PLAY_PROFILES);
  const rest = Object.keys(PLAY_PROFILES).filter((n) => !core.includes(n) && !isCustomPlay(n));
  const level = prog?.level ?? L.starLevels[c.stars - 1];
  const unlocked = COACHING_CONFIG.playcalling.unlockLevels.filter((lv) => level >= lv).length;
  // Plays drawn in the studio: unlocked by level, harder ones by better coaches.
  return [...core, ...rest.slice(0, unlocked), ...customPlaysAt(level, ['pass'])];
}
/** Runs and double QB plays the coach has in his playbook: the first of his style's run book, more with more stars. */
export function knownRunPlays(c: Coach, prog?: CoachProgress): string[] {
  const book = COACHING_CONFIG.offenseStyles[c.offenseStyle].runBook;
  const level = prog?.level ?? L.starLevels[c.stars - 1];
  return [...book.slice(0, COACHING_CONFIG.playcalling.runPlaysBase + coachStars(c, prog)), ...customPlaysAt(level, ['run', 'doubleQb'])];
}

export function nextPlayUnlock(c: Coach, prog?: CoachProgress): { level: number; play: string } | null {
  const core = COACHING_CONFIG.offenseStyles[c.offenseStyle].core;
  const rest = Object.keys(PLAY_PROFILES).filter((n) => !core.includes(n) && !isCustomPlay(n));
  const level = prog?.level ?? L.starLevels[c.stars - 1];
  const lv = COACHING_CONFIG.playcalling.unlockLevels.findIndex((x) => level < x);
  const options = lv >= 0 && rest[lv] ? [{ level: COACHING_CONFIG.playcalling.unlockLevels[lv], play: rest[lv] }] : [];
  for (const p of CUSTOM_PLAYS) {
    const at = customUnlockLevel(p);
    if (at > level) options.push({ level: at, play: p.name });
  }
  return options.sort((a, b) => a.level - b.level)[0] ?? null;
}

export function knownCoverages(c: Coach, prog?: CoachProgress): CpuCoverage[] {
  const core = COACHING_CONFIG.defenseStyles[c.defenseStyle].core;
  const rest = ALL_COVERAGES.filter((n) => !core.includes(n));
  const level = prog?.level ?? L.starLevels[c.stars - 1];
  const unlocked = COACHING_CONFIG.playcalling.unlockLevels.filter((lv) => level >= lv).length;
  return [...core, ...rest.slice(0, unlocked)];
}

/** Roles one coach holds on a staff (the same coach may hold several). */
export function rolesOf(staff: Staff, coachId: string): CoachRole[] {
  return COACH_ROLES.filter((r) => staff[r] === coachId);
}
