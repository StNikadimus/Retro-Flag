import type { AttrKey } from '../config';

/**
 * Coach records: the shape the studio's Coach Library writes and the game reads.
 * Shared by both so the two never disagree. Pure data, no game imports.
 */

/** Player groups a specialty is built for (others still get a small share). */
export type PositionGroup = 'passer' | 'receiver' | 'defender';

export const COACH_ROLES = ['HC', 'OC', 'DC'] as const;
export type CoachRole = (typeof COACH_ROLES)[number];
export const COACH_ROLE_NAMES: Record<CoachRole, string> = { HC: 'Head Coach', OC: 'Offensive Coordinator', DC: 'Defensive Coordinator' };

export type Presentation = 'male' | 'female';

export const OFFENSE_STYLES = {
  balanced: { name: 'Balanced', blurb: 'Takes what the defense gives. No strong lean.' },
  deep: { name: 'Deep-pass specialist', blurb: 'Loves shots downfield, even when a short throw is there.' },
  short: { name: 'Short-pass specialist', blurb: 'Quick, safe throws that move the chains.' },
  pass: { name: 'Pass-focused', blurb: 'Attacks every level with full route concepts.' },
  creative: { name: 'Creative', blurb: 'Unpredictable. Rarely calls the same thing twice.' },
  ground: { name: 'Run-focused', blurb: 'Wants to run the ball. The engine has no run plays yet, so this coach calls quick throws built for yards after the catch.' },
} as const;
export type OffenseStyle = keyof typeof OFFENSE_STYLES;

export const DEFENSE_STYLES = {
  balanced: { name: 'Balanced', blurb: 'Mixes man and zone by the situation.' },
  man: { name: 'Man coverage', blurb: 'Tight man-to-man on every receiver.' },
  zone: { name: 'Zone coverage', blurb: 'Keeps everything in front and rallies to the ball.' },
  aggressive: { name: 'Aggressive', blurb: 'Brings pressure. Big stops, big risks.' },
  ballhawk: { name: 'Interception-focused', blurb: 'Baits throws and jumps routes.' },
} as const;
export type DefenseStyle = keyof typeof DEFENSE_STYLES;

export const PHILOSOPHIES = {
  offense: 'Offensive-minded',
  defense: 'Defensive-minded',
  balanced: 'Balanced',
} as const;
export type Philosophy = keyof typeof PHILOSOPHIES;

export const TRAITS = {
  motivator: { name: 'Motivator', blurb: 'Gets more out of players in training.' },
  analytical: { name: 'Analytical', blurb: 'Reads tendencies faster than most.' },
  disciplinarian: { name: 'Disciplinarian', blurb: 'Consistent, few wild calls.' },
  playersCoach: { name: "Players' coach", blurb: 'Easy to work with. Gets along with most staff.' },
  innovator: { name: 'Innovator', blurb: 'Learns new ideas quickly, likes variety.' },
  oldSchool: { name: 'Old school', blurb: 'Sticks to what works. Slow to change.' },
  fiery: { name: 'Fiery', blurb: 'Intense. Clashes with other strong personalities.' },
  calm: { name: 'Calm', blurb: 'Steady under pressure. Balances out fiery staff.' },
} as const;
export type Trait = keyof typeof TRAITS;

export type Growth = 'slow' | 'normal' | 'fast';

/**
 * Training specialties. `role` is the staff job that uses it: a coach only
 * trains with a specialty while holding that role. `attrs` are the game's own
 * attributes it develops, with their share.
 */
export const SPECIALTIES = {
  // OC
  qbDevelopment: { name: 'Quarterback development', role: 'OC', for: ['passer'], attrs: { throwing: 0.4, throwPower: 0.3, awareness: 0.3 } },
  passingAccuracy: { name: 'Passing accuracy', role: 'OC', for: ['passer'], attrs: { throwing: 1 } },
  throwingPower: { name: 'Throwing power', role: 'OC', for: ['passer'], attrs: { throwPower: 1 } },
  routeRunning: { name: 'Route running', role: 'OC', for: ['receiver'], attrs: { agility: 0.5, acceleration: 0.5 } },
  catching: { name: 'Catching', role: 'OC', for: ['receiver'], attrs: { catching: 1 } },
  offensiveAwareness: { name: 'Offensive awareness', role: 'OC', for: ['passer', 'receiver'], attrs: { awareness: 0.7, dipping: 0.3 } },
  agilityMovement: { name: 'Agility and movement', role: 'OC', for: ['receiver'], attrs: { agility: 0.6, dipping: 0.4 } },
  // DC
  defensiveAwareness: { name: 'Defensive awareness', role: 'DC', for: ['defender'], attrs: { awareness: 1 } },
  flagPulling: { name: 'Flag pulling', role: 'DC', for: ['defender'], attrs: { flagPulling: 1 } },
  interceptions: { name: 'Interceptions', role: 'DC', for: ['defender'], attrs: { catching: 0.6, awareness: 0.4 } },
  coverage: { name: 'Coverage', role: 'DC', for: ['defender'], attrs: { speed: 0.5, agility: 0.5 } },
  reactionSpeed: { name: 'Reaction speed', role: 'DC', for: ['defender'], attrs: { acceleration: 1 } },
  defensivePositioning: { name: 'Defensive positioning', role: 'DC', for: ['defender'], attrs: { awareness: 0.6, speed: 0.4 } },
  // HC
  overallDevelopment: { name: 'Overall player development', role: 'HC', for: ['passer', 'receiver', 'defender'], attrs: { speed: 0.1, acceleration: 0.1, agility: 0.1, catching: 0.1, throwing: 0.1, throwPower: 0.1, awareness: 0.1, flagPulling: 0.1, stamina: 0.1, dipping: 0.1 } },
  physicalConditioning: { name: 'Physical conditioning', role: 'HC', for: ['passer', 'receiver', 'defender'], attrs: { stamina: 0.5, speed: 0.25, acceleration: 0.25 } },
  mentalDevelopment: { name: 'Mental development', role: 'HC', for: ['passer', 'receiver', 'defender'], attrs: { awareness: 1 } },
  leadership: { name: 'Leadership', role: 'HC', for: ['passer', 'receiver', 'defender'], attrs: { awareness: 0.5, stamina: 0.5 } },
  teamDiscipline: { name: 'Team discipline', role: 'HC', for: ['passer', 'receiver', 'defender'], attrs: { awareness: 0.4, catching: 0.3, flagPulling: 0.3 } },
  balancedTraining: { name: 'Balanced training', role: 'HC', for: ['passer', 'receiver', 'defender'], attrs: { speed: 0.2, agility: 0.2, catching: 0.2, awareness: 0.2, flagPulling: 0.2 } },
} as const satisfies Record<string, { name: string; role: CoachRole; for: readonly PositionGroup[]; attrs: Partial<Record<AttrKey, number>> }>;
export type SpecialtyId = keyof typeof SPECIALTIES;
export const SPECIALTY_IDS = Object.keys(SPECIALTIES) as SpecialtyId[];
export const MAX_SPECIALTY_LEVEL = 5;
export const MAX_SPECIALTIES = 3;

/** Placeholder appearance until the artist's coach art exists. */
export interface CoachLook {
  skin: string;
  hair: string;
  hairStyle: 'short' | 'long' | 'bun' | 'bald' | 'curly' | 'ponytail' | 'bob' | 'buzz';
  facialHair: 'none' | 'stubble' | 'beard' | 'moustache';
  outfit: string;
  accessory: 'none' | 'cap' | 'headset' | 'glasses' | 'whistle' | 'earrings';
}

export interface Coach {
  id: string;
  firstName: string;
  lastName: string;
  nickname: string;
  presentation: Presentation;
  nationality: string;
  bio: string;
  look: CoachLook;
  /** Exported portrait image (artist's art), served path; null = placeholder bust. */
  portrait: string | null;
  /** Jobs this coach can do. Career setup picks the actual job. */
  roles: CoachRole[];
  /** Starting rating, 1-5 stars. */
  stars: number;
  /** Highest rating this coach can grow to. */
  ceiling: number;
  growth: Growth;
  philosophy: Philosophy;
  traits: Trait[];
  offenseStyle: OffenseStyle;
  defenseStyle: DefenseStyle;
  specialties: { id: SpecialtyId; level: number }[];
  /** Studio only: present while the coach is still being made in the wizard. Never exported. */
  unfinished?: { step: number };
}

/** Appearance choices per presentation. Male and female coaches get their own sets; the final art replaces the placeholders. */
export const LOOK_OPTIONS: Record<Coach['presentation'], { hair: CoachLook['hairStyle'][]; facial: CoachLook['facialHair'][]; accessory: CoachLook['accessory'][] }> = {
  male: { hair: ['short', 'buzz', 'curly', 'long', 'bald'], facial: ['none', 'stubble', 'moustache', 'beard'], accessory: ['none', 'whistle', 'cap', 'headset', 'glasses'] },
  female: { hair: ['long', 'ponytail', 'bun', 'bob', 'curly', 'short'], facial: ['none'], accessory: ['none', 'whistle', 'cap', 'headset', 'glasses', 'earrings'] },
};
export const LOOK_LABELS: Record<string, string> = {
  short: 'Short', buzz: 'Buzz cut', curly: 'Curly', long: 'Long', bald: 'Bald', ponytail: 'Ponytail', bun: 'Bun', bob: 'Bob',
  none: 'None', stubble: 'Stubble', moustache: 'Moustache', beard: 'Beard', whistle: 'Whistle', cap: 'Cap', headset: 'Headset', glasses: 'Glasses', earrings: 'Earrings',
};

/** Makes a look valid for a presentation (used when switching between male and female). */
export function fitLook(look: CoachLook, presentation: Coach['presentation']): CoachLook {
  const o = LOOK_OPTIONS[presentation];
  return {
    ...look,
    hairStyle: o.hair.includes(look.hairStyle) ? look.hairStyle : o.hair[0],
    facialHair: o.facial.includes(look.facialHair) ? look.facialHair : 'none',
    accessory: o.accessory.includes(look.accessory) ? look.accessory : 'none',
  };
}

export const DEFAULT_LOOK: CoachLook = { skin: '#c68a5c', hair: '#2b1d14', hairStyle: 'short', facialHair: 'none', outfit: '#24324a', accessory: 'whistle' };

const clampInt = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : d;
  return Math.max(lo, Math.min(hi, n));
};
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const oneOf = <T extends string>(v: unknown, keys: readonly T[], d: T): T => (keys.includes(v as T) ? (v as T) : d);

/** Repairs a coach record from any source (old export, hand edit). Returns null if unusable. */
export function sanitizeCoach(raw: unknown): Coach | null {
  const r = raw as Partial<Coach> | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) return null;
  const stars = clampInt(r.stars, 1, 5, 2);
  const lookIn = (r.look ?? {}) as Partial<CoachLook>;
  const roles = (Array.isArray(r.roles) ? r.roles : []).filter((x): x is CoachRole => (COACH_ROLES as readonly string[]).includes(x));
  const seen = new Set<string>();
  const specialties = (Array.isArray(r.specialties) ? r.specialties : [])
    .filter((s) => s && (SPECIALTY_IDS as string[]).includes(s.id) && !seen.has(s.id) && seen.add(s.id))
    .slice(0, MAX_SPECIALTIES)
    .map((s) => ({ id: s.id, level: clampInt(s.level, 1, MAX_SPECIALTY_LEVEL, 1) }));
  return {
    id: r.id,
    firstName: str(r.firstName, 'Coach'),
    lastName: str(r.lastName),
    nickname: str(r.nickname),
    presentation: r.presentation === 'female' ? 'female' : 'male',
    nationality: str(r.nationality),
    bio: str(r.bio),
    look: {
      skin: str(lookIn.skin, DEFAULT_LOOK.skin),
      hair: str(lookIn.hair, DEFAULT_LOOK.hair),
      hairStyle: oneOf(lookIn.hairStyle, ['short', 'long', 'bun', 'bald', 'curly', 'ponytail', 'bob', 'buzz'], 'short'),
      facialHair: oneOf(lookIn.facialHair, ['none', 'stubble', 'beard', 'moustache'], 'none'),
      outfit: str(lookIn.outfit, DEFAULT_LOOK.outfit),
      accessory: oneOf(lookIn.accessory, ['none', 'cap', 'headset', 'glasses', 'whistle', 'earrings'], 'none'),
    },
    portrait: typeof r.portrait === 'string' && r.portrait ? r.portrait : null,
    roles: roles.length ? [...new Set(roles)] : ['HC', 'OC', 'DC'],
    stars,
    ceiling: Math.max(stars, clampInt(r.ceiling, 1, 5, Math.min(5, stars + 1))),
    growth: oneOf(r.growth, ['slow', 'normal', 'fast'], 'normal'),
    philosophy: oneOf(r.philosophy, Object.keys(PHILOSOPHIES) as Philosophy[], 'balanced'),
    traits: [...new Set((Array.isArray(r.traits) ? r.traits : []).filter((t): t is Trait => t in TRAITS))].slice(0, 2),
    offenseStyle: oneOf(r.offenseStyle, Object.keys(OFFENSE_STYLES) as OffenseStyle[], 'balanced'),
    defenseStyle: oneOf(r.defenseStyle, Object.keys(DEFENSE_STYLES) as DefenseStyle[], 'balanced'),
    specialties,
  };
}

export const coachName = (c: Pick<Coach, 'firstName' | 'lastName'>): string => `${c.firstName} ${c.lastName}`.trim();

export interface CoachLibraryFile {
  format: 'retro-flag-coach-library';
  version: 1;
  exportedAt: string;
  coaches: Coach[];
}
