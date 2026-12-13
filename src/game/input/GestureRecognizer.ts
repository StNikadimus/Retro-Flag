/**
 * Touch gesture recognizer for RETRO FLAG. Pure logic (no DOM / Phaser), unit-tested.
 *
 * One finger, anywhere on the screen:
 *   quick tap                         -> tap (snap the ball pre-snap)
 *   fast swipe up / down              -> lateral move
 *   fast swipe forward (screen right) -> spin move
 *   touch and hold still              -> dip (until released)
 *   touch, then drag slowly           -> QB: aim a pass (release throws)
 *                                        ball carrier: continuous steering
 *   hold (dip), then drag             -> QB: switches from dipping to aiming
 *                                        ball carrier: dip while steering
 * A second finger can swipe (lateral / spin) while the first one dips.
 *
 * Disambiguation: nothing is decided before `holdDelayMs` unless the finger is
 * released (so a swipe is never mistaken for a hold), and a fast-moving finger
 * keeps the gesture open until `swipeMaxMs` so a long swipe never becomes an aim.
 */
export interface GestureConfig {
  /** Movement below this (px) still counts as "holding still". */
  slopPx: number;
  holdDelayMs: number;
  swipeMinDistPx: number;
  swipeMaxMs: number;
  /** px per ms */
  swipeMinSpeed: number;
  /** Forward swipe needs |dx| >= |dy| * this. */
  forwardDominance: number;
  /** Drag distance from a dip hold that turns it into an aim. */
  aimStartPx: number;
  /** Releasing an aim closer than this to its start cancels the throw. */
  aimCancelPx: number;
  /** +1 if the offense attacks toward the right of the screen. */
  forwardSign: 1 | -1;
}

export const DEFAULT_GESTURES: GestureConfig = {
  slopPx: 10,
  holdDelayMs: 170,
  swipeMinDistPx: 26,
  swipeMaxMs: 300,
  swipeMinSpeed: 0.3,
  forwardDominance: 1.2,
  aimStartPx: 16,
  aimCancelPx: 20,
  forwardSign: 1,
};

export type GestureEvent =
  | { type: 'tap'; x: number; y: number }
  | { type: 'lateral'; dy: number }
  | { type: 'spin' }
  | { type: 'dipStart' }
  | { type: 'dipEnd' }
  | { type: 'aimStart' }
  | { type: 'aimUpdate'; dx: number; dy: number }
  | { type: 'aimRelease'; dx: number; dy: number }
  | { type: 'aimCancel' }
  | { type: 'steerStart' }
  | { type: 'steer'; dy: number }
  | { type: 'steerEnd' };

type State = 'idle' | 'pending' | 'dip' | 'aim' | 'steer';

interface Touch {
  id: number;
  sx: number;
  sy: number;
  st: number;
  x: number;
  y: number;
  lastT: number;
  speed: number;
}

export class GestureRecognizer {
  private state: State = 'idle';
  private primary: Touch | null = null;
  private secondary: Touch | null = null;
  private dipSteering = false;
  /** Screen direction your offense attacks (1 = right). A forward swipe goes this way. */
  attackSign: 1 | -1 = 1;

  constructor(
    private readonly emit: (e: GestureEvent) => void,
    private readonly canPass: () => boolean,
    readonly cfg: GestureConfig = DEFAULT_GESTURES,
  ) {}

  get current(): State {
    return this.state;
  }

  down(id: number, x: number, y: number, t: number): void {
    const touch: Touch = { id, sx: x, sy: y, st: t, x, y, lastT: t, speed: 0 };
    if (!this.primary) {
      this.primary = touch;
      this.state = 'pending';
    } else if (!this.secondary) {
      this.secondary = touch;
    }
  }

  move(id: number, x: number, y: number, t: number): void {
    const touch = this.touch(id);
    if (!touch) return;
    const dt = Math.max(1, t - touch.lastT);
    const inst = Math.hypot(x - touch.x, y - touch.y) / dt;
    touch.speed = touch.speed * 0.5 + inst * 0.5;
    touch.x = x;
    touch.y = y;
    touch.lastT = t;
    if (touch !== this.primary) return;

    switch (this.state) {
      case 'pending':
        this.evaluatePending(t);
        break;
      case 'dip': {
        const d = Math.hypot(x - touch.sx, y - touch.sy);
        if (d > this.cfg.aimStartPx) {
          if (this.canPass()) {
            this.emit({ type: 'dipEnd' });
            this.state = 'aim';
            this.emit({ type: 'aimStart' });
            this.emitAim('aimUpdate');
          } else {
            if (!this.dipSteering) {
              this.dipSteering = true;
              this.emit({ type: 'steerStart' });
            }
            this.emit({ type: 'steer', dy: y - touch.sy });
          }
        } else if (this.dipSteering) {
          this.emit({ type: 'steer', dy: y - touch.sy });
        }
        break;
      }
      case 'aim':
        this.emitAim('aimUpdate');
        break;
      case 'steer':
        this.emit({ type: 'steer', dy: y - touch.sy });
        break;
    }
  }

  up(id: number, x: number, y: number, t: number): void {
    const touch = this.touch(id);
    if (!touch) return;
    touch.x = x;
    touch.y = y;
    if (touch === this.secondary) {
      this.secondary = null;
      this.classifySwipe(touch, t, false);
      return;
    }
    switch (this.state) {
      case 'pending':
        this.classifySwipe(touch, t, true);
        break;
      case 'dip':
        if (this.dipSteering) this.emit({ type: 'steerEnd' });
        this.emit({ type: 'dipEnd' });
        break;
      case 'aim': {
        const d = Math.hypot(x - touch.sx, y - touch.sy);
        if (d < this.cfg.aimCancelPx || !this.canPass()) this.emit({ type: 'aimCancel' });
        else this.emitAim('aimRelease');
        break;
      }
      case 'steer':
        this.emit({ type: 'steerEnd' });
        break;
    }
    this.primary = null;
    this.state = 'idle';
    this.dipSteering = false;
  }

  /** Call every frame: detects holds even when the finger does not move. */
  update(t: number): void {
    if (this.state === 'pending') this.evaluatePending(t);
  }

  /** Ends every gesture (e.g. when the play ends). Emits closing events. */
  reset(): void {
    if (this.state === 'dip') {
      if (this.dipSteering) this.emit({ type: 'steerEnd' });
      this.emit({ type: 'dipEnd' });
    } else if (this.state === 'aim') this.emit({ type: 'aimCancel' });
    else if (this.state === 'steer') this.emit({ type: 'steerEnd' });
    this.state = 'idle';
    this.primary = null;
    this.secondary = null;
    this.dipSteering = false;
  }

  private touch(id: number): Touch | null {
    if (this.primary?.id === id) return this.primary;
    if (this.secondary?.id === id) return this.secondary;
    return null;
  }

  private evaluatePending(t: number): void {
    const p = this.primary!;
    const el = t - p.st;
    if (el < this.cfg.holdDelayMs) return;
    const d = Math.hypot(p.x - p.sx, p.y - p.sy);
    if (d <= this.cfg.slopPx) {
      this.state = 'dip';
      this.emit({ type: 'dipStart' });
      return;
    }
    const recentSpeed = t - p.lastT > 100 ? 0 : p.speed;
    if (el < this.cfg.swipeMaxMs && recentSpeed >= this.cfg.swipeMinSpeed) return; // still swiping
    if (this.canPass()) {
      this.state = 'aim';
      this.emit({ type: 'aimStart' });
      this.emitAim('aimUpdate');
    } else {
      this.state = 'steer';
      this.emit({ type: 'steerStart' });
      this.emit({ type: 'steer', dy: p.y - p.sy });
    }
  }

  private classifySwipe(touch: Touch, t: number, allowTap: boolean): void {
    const dx = (touch.x - touch.sx) * this.cfg.forwardSign * this.attackSign;
    const dy = touch.y - touch.sy;
    const d = Math.hypot(dx, dy);
    const el = t - touch.st;
    if (d >= this.cfg.swipeMinDistPx && el <= this.cfg.swipeMaxMs) {
      if (dx > 0 && dx >= Math.abs(dy) * this.cfg.forwardDominance) this.emit({ type: 'spin' });
      else if (Math.abs(dy) >= Math.abs(dx)) this.emit({ type: 'lateral', dy });
      return;
    }
    if (allowTap && d <= this.cfg.slopPx * 1.5) this.emit({ type: 'tap', x: touch.x, y: touch.y });
    else if (d >= this.cfg.swipeMinDistPx && Math.abs(dy) > Math.abs(dx)) this.emit({ type: 'lateral', dy });
  }

  private emitAim(type: 'aimUpdate' | 'aimRelease'): void {
    const p = this.primary!;
    this.emit({ type, dx: p.x - p.sx, dy: p.y - p.sy });
  }
}
