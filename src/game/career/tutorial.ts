/**
 * Guided tutorial on the real game: each lesson is finished by doing the move
 * in a live play. The GameController reports signals; this class only tracks
 * which lesson is current.
 */

export type TutorialSignal = 'move' | 'dip' | 'spin' | 'throw' | 'catch' | 'yac' | 'playEnd' | 'touchdown';

export interface Lesson {
  id: string;
  title: string;
  text: string;
  done: TutorialSignal[];
  /** Start the play this many yards from the opponent's goal line (default: normal drive start). */
  yardsToGoal?: number;
}

export const LESSONS: Lesson[] = [
  { id: 'move', title: 'MOVE', text: 'Touch to snap, then swipe up or down to move your player.', done: ['move'] },
  { id: 'pass', title: 'PASS', text: 'As the QB, pull your finger back to aim, then let go to throw.', done: ['throw'] },
  { id: 'catch', title: 'CATCH', text: 'Throw to an open receiver. They catch it when the ball reaches them.', done: ['catch'] },
  { id: 'dip', title: 'DIP', text: 'Hold your finger down to dip. Dipping protects your flags but uses energy.', done: ['dip'] },
  { id: 'spin', title: 'SPIN MOVE', text: 'Swipe forward (right) for a spin move. It shakes off a defender.', done: ['spin'] },
  { id: 'yac', title: 'RUN AFTER THE CATCH', text: 'After a catch you control the receiver. Drag up or down to steer, spin and dip past defenders to gain 3+ yards.', done: ['yac'] },
  { id: 'flags', title: 'FLAG PULLING', text: 'A play ends when a defender pulls the carrier\'s flag. On defense your team pulls flags for you. Run one more play.', done: ['playEnd'] },
  { id: 'td', title: 'TOUCHDOWN', text: 'You are close to the end zone. Get the ball across the goal line!', done: ['touchdown'], yardsToGoal: 10 },
];

export class Tutorial {
  index = 0;
  completed: string[] = [];
  /** Set when a lesson was just finished, cleared when the next play starts. */
  justDone: string | null = null;

  get lesson(): Lesson | null {
    return LESSONS[this.index] ?? null;
  }
  get finished(): boolean {
    return this.index >= LESSONS.length;
  }

  signal(s: TutorialSignal): boolean {
    const l = this.lesson;
    if (!l || this.justDone || !l.done.includes(s)) return false;
    this.completed.push(l.id);
    this.justDone = l.title;
    return true;
  }

  /** Called before each new play: moves on from a finished lesson. */
  nextPlay(): void {
    if (this.justDone) {
      this.index++;
      this.justDone = null;
    }
  }
}
