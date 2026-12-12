import { AWAY_DEFENSE, HOME_OFFENSE, TEAMS, type RosterEntry, type TeamInfo } from './teams';
import type { OffenseRole } from './types';

/**
 * Display view of the user's team, derived from the same roster the simulation
 * plays with (teams.ts). Nothing here is stored separately.
 */
export interface RosterRow {
  number: number;
  name: string;
  role: OffenseRole;
  position: string;
  positionName: string;
  overall: number;
  ratings: { label: string; value: number }[];
}

const POSITIONS: Record<OffenseRole, [string, string]> = {
  QB: ['QB', 'Quarterback'],
  C: ['C', 'Center'],
  X: ['WR', 'Wide receiver'],
  Y: ['SLOT', 'Slot receiver'],
  Z: ['WR', 'Wide receiver'],
};

const to99 = (v: number) => Math.max(1, Math.min(99, Math.round(v)));

/** Maps raw simulation attributes to 1..99 ratings. */
export function ratingsFor(e: RosterEntry<OffenseRole>) {
  const a = e.attrs;
  const speed = to99(((a.speed - 5) / 3) * 100);
  const agility = to99(((a.accel - 16) / 12) * 100);
  const hands = to99(a.catching * 100);
  const iq = to99(a.awareness * 100);
  const overall =
    e.role === 'QB'
      ? to99(iq * 0.6 + speed * 0.2 + agility * 0.2)
      : to99(hands * 0.45 + speed * 0.35 + agility * 0.2);
  return { speed, agility, hands, iq, overall };
}

export function homeRoster(): RosterRow[] {
  return HOME_OFFENSE.map((e) => {
    const r = ratingsFor(e);
    const [position, positionName] = POSITIONS[e.role];
    const ratings =
      e.role === 'QB'
        ? [
            { label: 'IQ', value: r.iq },
            { label: 'SPD', value: r.speed },
            { label: 'AGI', value: r.agility },
          ]
        : [
            { label: 'HND', value: r.hands },
            { label: 'SPD', value: r.speed },
            { label: 'AGI', value: r.agility },
          ];
    return { number: e.number, name: e.name, role: e.role, position, positionName, overall: r.overall, ratings };
  });
}

export function teamOverall(rows: RosterRow[]): number {
  return Math.round(rows.reduce((s, r) => s + r.overall, 0) / rows.length);
}

export function homeTeam(): TeamInfo {
  return TEAMS.home;
}

/** Opponent defense strength (1..99) from the same attributes the simulation uses. */
export function awayDefenseOverall(): number {
  const rows = AWAY_DEFENSE.map((e) => {
    const a = e.attrs;
    const speed = to99(((a.speed - 5) / 3) * 100);
    return to99(a.pulling * 100 * 0.5 + speed * 0.3 + a.awareness * 100 * 0.2);
  });
  return Math.round(rows.reduce((s, v) => s + v, 0) / rows.length);
}

/** Team averages for the menu's summary boxes. */
export function homeAverages(rows: RosterRow[]) {
  const avg = (label: string) => {
    const v = rows.flatMap((r) => r.ratings.filter((x) => x.label === label).map((x) => x.value));
    return Math.round(v.reduce((s, x) => s + x, 0) / Math.max(1, v.length));
  };
  return { speed: avg('SPD'), hands: avg('HND'), agility: avg('AGI') };
}
