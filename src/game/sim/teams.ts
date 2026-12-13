import type { Attributes, DefenseRole, OffenseRole, TeamSide } from './types';

export interface TeamInfo {
  side: TeamSide;
  name: string;
  abbr: string;
  /** Placeholder colors (used until final sprites are drawn). */
  jersey: string;
  trim: string;
  shorts: string;
  flag: string;
}

export const TEAMS: Record<TeamSide, TeamInfo> = {
  home: { side: 'home', name: 'Harbor Hawks', abbr: 'HAW', jersey: '#e8702a', trim: '#ffffff', shorts: '#f4f1e8', flag: '#ffd23f' },
  away: { side: 'away', name: 'Canyon Comets', abbr: 'CAN', jersey: '#1f8a8a', trim: '#0d2b3a', shorts: '#14324a', flag: '#ff4f6d' },
};

export interface RosterEntry<R> {
  role: R;
  number: number;
  name: string;
  attrs: Attributes;
  /** Player Library id, for drawing the player's own look (career). */
  look?: string;
}

export const HOME_OFFENSE: RosterEntry<OffenseRole>[] = [
  { role: 'QB', number: 7, name: 'Vance', attrs: { speed: 6.8, accel: 22, catching: 0.6, pulling: 0.5, awareness: 0.8 } },
  { role: 'C', number: 55, name: 'Okafor', attrs: { speed: 6.9, accel: 22, catching: 0.82, pulling: 0.5, awareness: 0.6 } },
  { role: 'X', number: 11, name: 'Pike', attrs: { speed: 7.4, accel: 24, catching: 0.88, pulling: 0.5, awareness: 0.6 } },
  { role: 'Y', number: 3, name: 'Dorsey', attrs: { speed: 7.2, accel: 26, catching: 0.92, pulling: 0.5, awareness: 0.6 } },
  { role: 'Z', number: 18, name: 'Moreau', attrs: { speed: 7.5, accel: 23, catching: 0.85, pulling: 0.5, awareness: 0.6 } },
];

export const AWAY_DEFENSE: RosterEntry<DefenseRole>[] = [
  { role: 'R', number: 94, name: 'Briggs', attrs: { speed: 6.2, accel: 22, catching: 0.4, pulling: 0.85, awareness: 0.7 } },
  { role: 'CB1', number: 21, name: 'Lund', attrs: { speed: 7.0, accel: 24, catching: 0.6, pulling: 0.8, awareness: 0.7 } },
  { role: 'CB2', number: 24, name: 'Asante', attrs: { speed: 7.0, accel: 24, catching: 0.55, pulling: 0.8, awareness: 0.65 } },
  { role: 'S', number: 32, name: 'Kowal', attrs: { speed: 6.8, accel: 22, catching: 0.65, pulling: 0.85, awareness: 0.8 } },
  { role: 'LB', number: 50, name: 'Reyes', attrs: { speed: 6.7, accel: 22, catching: 0.5, pulling: 0.9, awareness: 0.7 } },
];
