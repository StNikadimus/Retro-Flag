/**
 * Guided tutorial on the real game: each lesson is finished by doing the move
 * in a live play. The GameController reports signals; this class only tracks
 * which lesson is current.
 */

export type TutorialSignal =
  | 'move'
  | 'dip'
  | 'spin'
  | 'throw'
  | 'catch'
  | 'yac'
  | 'playEnd'
  | 'touchdown'
  /** Steering while running with the ball (not a receiver after a catch). */
  | 'runSteer'
  /** A run (no forward pass) that gained 3+ yards. */
  | 'runGain'
  | 'handoff'
  /** The QB's pass caught by the second QB. */
  | 'toQb2'
  /** The second QB's forward pass caught by a receiver. */
  | 'qb2Catch'
  /** The second QB's pass back caught by the QB. */
  | 'backToQb1'
  /** The rules blocked a pass (second forward pass, or from past the line). */
  | 'illegalBlocked';

export interface Lesson {
  id: string;
  title: string;
  text: string;
  /** Every one of these must happen, in the same play unless `acrossPlays`. */
  done: TutorialSignal[];
  /** Start the play this many yards from the opponent's goal line (default: normal drive start). */
  yardsToGoal?: number;
  /** The play called for this lesson (default: a pass play or a handoff run). */
  play?: string;
  /** The signals may come from different plays. */
  acrossPlays?: boolean;
}

export const LESSONS: Lesson[] = [
  { id: 'move', title: 'MOVE', text: 'Touch to snap. Swipe up or down to move.', done: ['move'] },
  { id: 'pass', title: 'PASS', text: 'Pull back to aim, let go to throw.', done: ['throw'] },
  { id: 'catch', title: 'CATCH', text: 'Throw to an open receiver to get a catch.', done: ['catch'] },
  { id: 'dip', title: 'DIP', text: 'Hold your finger down to dip. It protects your flags.', done: ['dip'] },
  { id: 'spin', title: 'SPIN MOVE', text: 'Swipe right to spin past a defender.', done: ['spin'] },
  { id: 'yac', title: 'RUN AFTER THE CATCH', text: 'After a catch, steer the receiver and gain 3+ yards.', done: ['yac'] },
  { id: 'flags', title: 'FLAG PULLING', text: 'A play ends when a flag is pulled. Run one more play.', done: ['playEnd'] },
  { id: 'td', title: 'TOUCHDOWN', text: 'Get the ball across the goal line!', done: ['touchdown'], yardsToGoal: 10 },
  // Running plays.
  { id: 'run', title: 'RUNNING', text: 'QB RUN: you run from the snap. Swipe to dodge, gain 3+ yards.', done: ['runSteer', 'runGain'], play: 'QB RUN' },
  { id: 'handoff', title: 'HANDOFF', text: 'Tap the arrow over your running back to hand off.', done: ['handoff'], play: 'RB HANDOFF' },
  { id: 'lane', title: 'FIND THE LANE', text: 'Hand off, then steer through a gap. Gain 3+ yards.', done: ['handoff', 'runGain'], play: 'INSIDE RUN' },
  // Double QB.
  { id: 'dqb', title: 'DOUBLE QB', text: 'Your 2ND QB drops back. Tap his arrow to pass to him.', done: ['toQb2'], play: 'DOUBLE QB' },
  { id: 'dqbPass', title: '2ND QB THROWS', text: 'Pass to the 2ND QB, then pull back and throw forward.', done: ['toQb2', 'qb2Catch'], play: 'DOUBLE QB' },
  { id: 'dqbBack', title: 'PASS IT BACK', text: 'Pass to the 2ND QB, then tap your QB\'s arrow. Backward passes are always legal.', done: ['toQb2', 'backToQb1'], play: 'DOUBLE QB' },
  { id: 'oneForward', title: 'ONE FORWARD PASS', text: 'Throw FORWARD to the 2ND QB as he steps up, then try a second forward pass.', done: ['illegalBlocked'], play: 'DOUBLE QB' },
  { id: 'challenge', title: 'CHALLENGE', text: 'Score! Hand off once and use the double QB once on the way.', done: ['handoff', 'toQb2', 'touchdown'], acrossPlays: true, yardsToGoal: 14 },
];

export class Tutorial {
  index = 0;
  completed: string[] = [];
  /** Set when a lesson was just finished, cleared when the next play starts. */
  justDone: string | null = null;
  /** Signals of the current lesson already seen (this play, or the whole lesson with `acrossPlays`). */
  progress = new Set<TutorialSignal>();
  readonly lessons: Lesson[];

  /** `only`: replay just these lessons (by id); default every lesson. */
  constructor(only?: string[]) {
    this.lessons = only?.length ? LESSONS.filter((l) => only.includes(l.id)) : LESSONS;
  }

  get lesson(): Lesson | null {
    return this.lessons[this.index] ?? null;
  }
  get finished(): boolean {
    return this.index >= this.lessons.length;
  }

  /** Records a signal; true when it counted (a step done or the lesson finished). */
  signal(s: TutorialSignal): boolean {
    const l = this.lesson;
    if (!l || this.justDone || !l.done.includes(s) || this.progress.has(s)) return false;
    this.progress.add(s);
    if (l.done.some((x) => !this.progress.has(x))) return true;
    this.completed.push(l.id);
    this.justDone = l.title;
    return true;
  }

  /** Called before each new play: moves on from a finished lesson; unfinished steps start over unless the lesson spans plays. */
  nextPlay(): void {
    if (this.justDone) {
      this.index++;
      this.justDone = null;
      this.progress.clear();
    } else if (!this.lesson?.acrossPlays) this.progress.clear();
  }
}
