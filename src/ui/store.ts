import type { Tone } from '../game/sim/Match';

export type Screen = 'menu' | 'presnap' | 'live' | 'result' | 'conversion' | 'cpuDrive' | 'halftime' | 'final' | 'tutorialDone';
export type GameMode = 'exhibition' | 'career' | 'tutorial';

export interface UiState {
  screen: Screen;
  homeName: string;
  awayName: string;
  homeAbbr: string;
  awayAbbr: string;
  homeScore: number;
  awayScore: number;
  half: number;
  clockText: string;
  downText: string;
  ballOnText: string;
  playNames: string[];
  selectedPlay: number;
  /** Kind of each play (pass, run, doubleQb), and whether it may be called now (no runs in a no-run zone). */
  playKinds: string[];
  playAllowed: boolean[];
  /** The tutorial lesson fixes the play. */
  playLocked: boolean;
  /** Why the rules just blocked a pass (or a run), shown for a moment. */
  passNote: string | null;
  defenseLabel: string;
  isSet: boolean;
  isConversion: boolean;
  /** 0..100, quantized */
  energy: number;
  dipping: boolean;
  passClock: number | null;
  carrierLabel: string;
  result: { title: string; detail: string; tone: Tone } | null;
  summary: { title: string; lines: string[]; tone: Tone; button: string } | null;
  conversionOptions: string[];
  paused: boolean;
  mode: GameMode;
  /** Current tutorial lesson while mode is 'tutorial'. */
  tutorial: { step: number; total: number; title: string; text: string; done: string | null; steps?: string | null } | null;
  /** The tutorial replays chosen lessons (from the career hub). */
  tutorialReplay: boolean;
  /** Career games: what the OC saw when calling the play. */
  coachNote: string | null;
}

type Listener = () => void;

/** Minimal external store shared by the game (writer) and React (reader). */
export class Store {
  private state: UiState;
  private listeners = new Set<Listener>();

  constructor(initial: UiState) {
    this.state = initial;
  }

  get = (): UiState => this.state;

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  set(partial: Partial<UiState>): void {
    let changed = false;
    for (const k of Object.keys(partial) as (keyof UiState)[]) {
      if (this.state[k] !== partial[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((l) => l());
  }
}
