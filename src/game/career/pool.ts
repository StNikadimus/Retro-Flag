import { ATTR_KEYS, OVERALL_WEIGHTS, POSITION_GROUP, type AttrKey } from './config';

/**
 * The global Player Library as the game sees it: the file RETRO FLAG STUDIO
 * exports (assets/data/player_pool.json). The game never edits it; careers
 * refer to its players by id.
 */
export interface PoolPlayer {
  id: string;
  firstName: string;
  lastName: string;
  number: number;
  /** Male or female (set in the studio). */
  presentation: 'male' | 'female';
  /** Main position. */
  position: string;
  /** Every position the player can play, main position first (set in the studio). */
  positions: string[];
  /** Draft stage chosen in the studio (0 elite, 1 competitive, 2 development), or null to go by overall. */
  draftStage: number | null;
  archetype: string;
  /** 1..99 */
  potential: number;
  attrs: Record<AttrKey, { cur: number; max: number }>;
  /** Portrait image path under public/, or null for the placeholder bust. */
  portrait: string | null;
}

export interface PoolTeam {
  id: string;
  name: string;
  abbr: string;
  colors: { primary: string; secondary: string };
}

export interface PlayerPool {
  players: PoolPlayer[];
  teams: PoolTeam[];
  /** Why the pool is empty or partial, for the career screens. */
  problem: string | null;
  /** Draft tier borders by overall, set in the studio. Missing: the CAREER_CONFIG defaults. */
  draftTiers?: DraftTiers;
}

/** Lowest overall for the elite and the competitive draft stages; everything below is development. */
export interface DraftTiers {
  elite: number;
  competitive: number;
}

export const POOL_PATH = 'assets/data/player_pool.json';

const clampRating = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(1, Math.min(99, Math.round(n)));
};

/** Validates one exported player. Returns null when the record is unusable. */
export function sanitizePlayer(raw: unknown): PoolPlayer | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id) return null;
  const rawAttrs = (r.attrs ?? {}) as Record<string, { cur?: unknown; max?: unknown }>;
  const attrs = {} as PoolPlayer['attrs'];
  for (const k of ATTR_KEYS) {
    const a = rawAttrs[k] ?? {};
    const cur = clampRating(a.cur, 50);
    attrs[k] = { cur, max: Math.max(cur, clampRating(a.max, cur)) };
  }
  // A whole name typed into the first-name field ("Max Koncilj") is split, so the game never shows a stand-in name.
  let first = typeof r.firstName === 'string' ? r.firstName.trim() : '';
  let last = typeof r.lastName === 'string' ? r.lastName.trim() : '';
  if (!last && first.includes(' ')) {
    const i = first.lastIndexOf(' ');
    last = first.slice(i + 1);
    first = first.slice(0, i);
  } else if (!last) {
    last = first || 'Player';
    first = '';
  }
  const position = typeof r.position === 'string' && r.position ? r.position.toUpperCase() : 'WR';
  const extra = Array.isArray(r.positions) ? r.positions.filter((x): x is string => typeof x === 'string' && !!x).map((x) => x.toUpperCase()) : [];
  return {
    id: r.id,
    firstName: first,
    lastName: last,
    number: Math.max(0, Math.min(99, Math.round(Number(r.number) || 0))),
    presentation: r.presentation === 'female' ? 'female' : 'male',
    position,
    positions: [...new Set([position, ...extra])],
    // Exported as 1..3; kept 0-based like the draft's stage index.
    draftStage: r.draftStage === 1 || r.draftStage === 2 || r.draftStage === 3 ? r.draftStage - 1 : null,
    archetype: typeof r.archetype === 'string' ? r.archetype : '',
    potential: clampRating(r.potential, 60),
    attrs,
    portrait: typeof r.portrait === 'string' ? r.portrait : null,
  };
}

/** Reads a pool file's JSON. Duplicate ids keep the first record. */
export function parsePool(json: unknown): PlayerPool {
  const j = (json ?? {}) as { format?: string; players?: unknown[]; teams?: unknown[]; draftTiers?: Partial<DraftTiers> };
  if (j.format !== 'retro-flag-player-pool') return { players: [], teams: [], problem: 'The player pool file has an unknown format. Export it again from RETRO FLAG STUDIO.' };
  const seen = new Set<string>();
  const players: PoolPlayer[] = [];
  for (const raw of j.players ?? []) {
    const p = sanitizePlayer(raw);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      players.push(p);
    }
  }
  const teams: PoolTeam[] = [];
  for (const raw of j.teams ?? []) {
    const t = raw as Partial<PoolTeam>;
    if (typeof t?.name === 'string' && t.name)
      teams.push({
        id: typeof t.id === 'string' ? t.id : t.name,
        name: t.name,
        abbr: typeof t.abbr === 'string' && t.abbr ? t.abbr.slice(0, 4).toUpperCase() : t.name.slice(0, 3).toUpperCase(),
        colors: { primary: t.colors?.primary ?? '#e8702a', secondary: t.colors?.secondary ?? '#ffffff' },
      });
  }
  const tiers = j.draftTiers;
  const elite = tiers && typeof tiers.elite === 'number' ? clampRating(tiers.elite, 72) : null;
  const comp = tiers && typeof tiers.competitive === 'number' ? clampRating(tiers.competitive, 58) : null;
  const draftTiers = elite && comp ? { elite: Math.max(elite, comp + 1), competitive: Math.min(comp, elite - 1) } : undefined;
  return { players, teams, draftTiers, problem: players.length ? null : 'The player pool file has no players. Create players in RETRO FLAG STUDIO and export the Player Library.' };
}

export async function loadPool(): Promise<PlayerPool> {
  const base = import.meta.env.BASE_URL ?? './';
  try {
    const res = await fetch(base + POOL_PATH, { cache: 'no-store' });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.includes('json')) throw new Error('missing');
    return parsePool(await res.json());
  } catch {
    return {
      players: [],
      teams: [],
      problem: 'No player pool yet. In RETRO FLAG STUDIO open Export Center, turn on "Player Library for career mode" and write the files.',
    };
  }
}

export const playerName = (p: { firstName: string; lastName: string }): string => (p.firstName ? `${p.firstName[0]}. ${p.lastName}` : p.lastName);

/** Overall rating (1..99) from a set of attribute values, weighted by position. */
export function overallFrom(position: string, values: Record<AttrKey, number>): number {
  const w = OVERALL_WEIGHTS[POSITION_GROUP[position] ?? 'receiver'];
  let sum = 0;
  let total = 0;
  for (const [k, weight] of Object.entries(w) as [AttrKey, number][]) {
    sum += values[k] * weight;
    total += weight;
  }
  return Math.max(1, Math.min(99, Math.round(sum / (total || 1))));
}

export const curValues = (p: PoolPlayer): Record<AttrKey, number> =>
  Object.fromEntries(ATTR_KEYS.map((k) => [k, p.attrs[k].cur])) as Record<AttrKey, number>;
export const maxValues = (p: PoolPlayer): Record<AttrKey, number> =>
  Object.fromEntries(ATTR_KEYS.map((k) => [k, p.attrs[k].max])) as Record<AttrKey, number>;

/** Base overall from the library values (before any career upgrades). */
export const baseOverall = (p: PoolPlayer): number => overallFrom(p.position, curValues(p));
/** The overall this player reaches with every attribute at its maximum. */
export const ceilingOverall = (p: PoolPlayer): number => overallFrom(p.position, maxValues(p));
