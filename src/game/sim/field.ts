import type { RulesConfig } from '../config/rules';
import type { TeamSide } from './types';

/**
 * Field geometry. World x runs from 0 (back of the home end zone) to `length`
 * (back of the away end zone). World y runs from 0 (top sideline on screen) to `width`.
 * Home attacks toward +x when `homeDir` is 1 and toward -x when it is -1 (the teams
 * switch ends at halftime, and the coin toss can start a game either way).
 */
export class Field {
  readonly width: number;
  readonly endZone: number;
  readonly playLength: number;
  readonly length: number;
  readonly noRunDepth: number;
  /** The direction home attacks in world x. */
  homeDir: 1 | -1 = 1;

  constructor(r: RulesConfig) {
    this.width = r.fieldWidth;
    this.endZone = r.endZoneDepth;
    this.playLength = r.fieldLength;
    this.length = r.fieldLength + 2 * r.endZoneDepth;
    this.noRunDepth = r.noRunZoneDepth;
  }

  get midfield(): number {
    return this.endZone + this.playLength / 2;
  }
  dir(team: TeamSide): 1 | -1 {
    return team === 'home' ? this.homeDir : this.homeDir === 1 ? -1 : 1;
  }
  attackGoal(team: TeamSide): number {
    return this.dir(team) > 0 ? this.endZone + this.playLength : this.endZone;
  }
  ownGoal(team: TeamSide): number {
    return this.dir(team) > 0 ? this.endZone : this.endZone + this.playLength;
  }
  toWorldX(team: TeamSide, yardsFromOwnGoal: number): number {
    return this.ownGoal(team) + this.dir(team) * yardsFromOwnGoal;
  }
  yardsFromOwnGoal(team: TeamSide, x: number): number {
    return (x - this.ownGoal(team)) * this.dir(team);
  }
  /** True when x is in (or past) the end zone `team` is attacking. */
  inScoringEndZone(team: TeamSide, x: number): boolean {
    return (x - this.attackGoal(team)) * this.dir(team) >= 0;
  }
  /** True when x is in the end zone `team` is defending (behind its own goal line). */
  inOwnEndZone(team: TeamSide, x: number): boolean {
    return (x - this.ownGoal(team)) * this.dir(team) < 0;
  }
  /** World-x ranges of the no-run zones for an offense attacking with `team`. */
  noRunZones(team: TeamSide): [number, number][] {
    const d = this.dir(team);
    const zone = (line: number): [number, number] => {
      const a = line - d * this.noRunDepth;
      return [Math.min(a, line), Math.max(a, line)];
    };
    return [zone(this.midfield), zone(this.attackGoal(team))];
  }
}
