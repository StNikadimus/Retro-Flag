import type { AttrKey, LineupRole } from './config';
import type { CoachProgress, Staff } from './coaching/coach';
import type { CoachRole, SpecialtyId } from './coaching/schema';

export type CareerStage = 'starters' | 'tutorial' | 'league' | 'draft' | 'draftSummary' | 'season';

/** Career-owned progress for one library player. The player record itself stays in the pool. */
export interface PlayerProgress {
  playerId: string;
  acquired: 'starter' | 'draft';
  /** Draft stage index for drafted players. */
  draftStage: number | null;
  /** Contract salary in millions, fixed when the player joined. */
  salary: number;
  xp: number;
  level: number;
  points: number;
  /** Points spent per attribute (+1 each); added to the library value, never above its max. */
  upgrades: Partial<Record<AttrKey, number>>;
  /** +1s earned through coaching (focused training). Counted like upgrades, never above the max. */
  trained?: Partial<Record<AttrKey, number>>;
  /** Focused-training progress toward the next +1, per attribute. */
  trainingProgress?: Partial<Record<AttrKey, number>>;
  history: { at: string; text: string }[];
}

export interface DraftPickRecord {
  stage: number;
  /** 'you' or the CPU team that picked. */
  by: string;
  playerId: string;
  pickNo: number;
}

export interface DraftState {
  /** Index into CAREER_CONFIG.draft.stages. */
  stage: number;
  /** Players offered in each stage, fixed when the draft starts so reopening shows the same board. */
  boards: string[][];
  picks: DraftPickRecord[];
  /** Players traded away for extra picks during this draft (one pick each). Missing on older saves. */
  traded?: string[];
  done: boolean;
}

export interface MatchRecord {
  id: string;
  at: string;
  opponent: string;
  score: [number, number];
  result: 'W' | 'L' | 'T';
  /** XP each player earned. */
  xp: Record<string, number>;
  /** Readable stat line per player. */
  lines: Record<string, string>;
  /** XP breakdown and level change per player, for the post-match screen. */
  parts: Record<string, { label: string; xp: number }[]>;
  levels: Record<string, { before: number; after: number; xpBefore: number; xpAfter: number; pointsAfter: number }>;
  /** Coaching effects of this match (missing on matches played before coaching existed). */
  coaching?: MatchCoachingRecord;
}

export interface MatchCoachingRecord {
  chemistry: number;
  /** Bonus XP per player, by coach and attribute, and the +1s training produced. */
  players: Record<string, { lines: { role: CoachRole; coachId: string; specialty: SpecialtyId; attr: AttrKey; xp: number }[]; gained: Partial<Record<AttrKey, number>> }>;
  coaches: Record<string, { roles: CoachRole[]; xp: number; levelBefore: number; levelAfter: number; starsBefore: number; starsAfter: number; notes: string[] }>;
  /** What the coordinators did: calls made, good reads, stops. */
  summary: string[];
}

export interface Career {
  format: 'retro-flag-career';
  version: 1;
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Name shown on the save selector (defaults to the team name). Missing on old saves. */
  careerName?: string;
  teamName: string;
  teamAbbr: string;
  teamColor: string;
  /** Kit id last picked on the pre-game screen. */
  kit?: string;
  stage: CareerStage;
  /** The free starting players, in the order they were given. */
  starters: string[];
  /** Every player the career owns (starters and drafted), by library id. */
  roster: string[];
  /** Library id per lineup spot. */
  lineup: Partial<Record<LineupRole, string>>;
  progress: Record<string, PlayerProgress>;
  salaryCap: number;
  tutorial: { done: boolean; skipped: boolean; lessons: string[] };
  league: { season: string; champion: string; table: { team: string; w: number; l: number; pf: number; pa: number }[] } | null;
  draft: DraftState | null;
  matches: MatchRecord[];
  /** Post-match screen waiting to be seen (survives closing the app). */
  pendingReport: string | null;
  /** Players still to see on the after-game upgrade screen, in order. Missing on older saves. */
  pendingUpgrades?: string[];
  /** Players that were in the career but are missing from the current pool file. */
  missing: string[];
  /** Coaching staff by role (Coach Library ids; one coach may hold several roles). Missing on old saves. */
  staff?: Staff;
  /** Career progress per coach ever employed, keyed by Coach Library id. */
  coaches?: Record<string, CoachProgress>;
}
