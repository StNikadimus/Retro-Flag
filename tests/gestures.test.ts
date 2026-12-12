import { describe, expect, it } from 'vitest';
import { GestureRecognizer, type GestureEvent } from '../src/game/input/GestureRecognizer';

function setup(canPass = true) {
  const events: GestureEvent[] = [];
  const g = new GestureRecognizer((e) => events.push(e), () => canPass);
  return { g, events, types: () => events.map((e) => e.type) };
}

/** Simulates a finger path: points [x, y, t]. */
function drag(g: GestureRecognizer, id: number, pts: [number, number, number][], release = true) {
  const [x0, y0, t0] = pts[0];
  g.down(id, x0, y0, t0);
  for (const [x, y, t] of pts.slice(1)) {
    g.update(t);
    g.move(id, x, y, t);
  }
  if (release) {
    const [x, y, t] = pts[pts.length - 1];
    g.up(id, x, y, t + 5);
  }
}

describe('GestureRecognizer', () => {
  it('quick tap', () => {
    const { g, types } = setup();
    drag(g, 1, [[100, 100, 0], [102, 101, 60]]);
    expect(types()).toEqual(['tap']);
  });

  it('fast upward swipe is a lateral move up', () => {
    const { g, events } = setup();
    drag(g, 1, [[100, 200, 0], [101, 170, 40], [102, 130, 80], [103, 100, 120]]);
    expect(events).toEqual([{ type: 'lateral', dy: -100 }]);
  });

  it('fast downward swipe is a lateral move down', () => {
    const { g, events } = setup();
    drag(g, 1, [[100, 100, 0], [100, 150, 60], [100, 190, 110]]);
    expect(events[0]).toMatchObject({ type: 'lateral' });
    expect((events[0] as { dy: number }).dy).toBeGreaterThan(0);
  });

  it('fast forward swipe is a spin, even when the QB can pass', () => {
    const { g, types } = setup(true);
    drag(g, 1, [[100, 100, 0], [140, 104, 50], [190, 108, 100]]);
    expect(types()).toEqual(['spin']);
  });

  it('a long fast swipe that lasts past the hold delay is still a swipe, not an aim', () => {
    const { g, types } = setup(true);
    drag(g, 1, [[100, 300, 0], [100, 260, 60], [100, 220, 120], [100, 180, 180], [100, 140, 240]]);
    expect(types()).toEqual(['lateral']);
  });

  it('backward swipe does nothing', () => {
    const { g, types } = setup();
    drag(g, 1, [[300, 100, 0], [250, 100, 50], [200, 100, 100]]);
    expect(types()).toEqual([]);
  });

  it('holding still anywhere starts dipping until release', () => {
    const { g, types } = setup(false);
    g.down(1, 600, 50, 0);
    g.update(100);
    expect(types()).toEqual([]);
    g.update(200);
    expect(types()).toEqual(['dipStart']);
    g.move(1, 603, 52, 400);
    g.up(1, 603, 52, 800);
    expect(types()).toEqual(['dipStart', 'dipEnd']);
  });

  it('QB: hold then drag switches from dip to aim, release throws', () => {
    const { g, events, types } = setup(true);
    g.down(1, 200, 200, 0);
    g.update(200);
    g.move(1, 230, 190, 300);
    g.move(1, 320, 170, 400);
    g.up(1, 320, 170, 450);
    expect(types()).toEqual(['dipStart', 'dipEnd', 'aimStart', 'aimUpdate', 'aimUpdate', 'aimRelease']);
    expect(events[events.length - 1]).toEqual({ type: 'aimRelease', dx: 120, dy: -30 });
  });

  it('QB: slow drag from the start becomes an aim (no dip)', () => {
    const { g, types } = setup(true);
    drag(g, 1, [[200, 200, 0], [208, 198, 80], [216, 196, 160], [240, 190, 260], [300, 180, 400]]);
    expect(types()[0]).toBe('aimStart');
    expect(types()).toContain('aimRelease');
    expect(types()).not.toContain('dipStart');
  });

  it('aim released near its start is cancelled', () => {
    const { g, types } = setup(true);
    drag(g, 1, [[200, 200, 0], [215, 200, 200], [260, 200, 300], [205, 200, 400]]);
    expect(types()).toContain('aimCancel');
    expect(types()).not.toContain('aimRelease');
  });

  it('ball carrier: slow drag steers instead of aiming', () => {
    const { g, types } = setup(false);
    drag(g, 1, [[200, 200, 0], [202, 215, 100], [204, 228, 200], [205, 250, 350]]);
    expect(types()[0]).toBe('steerStart');
    expect(types()).toContain('steer');
    expect(types()[types().length - 1]).toBe('steerEnd');
  });

  it('ball carrier: dip and steer at the same time', () => {
    const { g, types } = setup(false);
    g.down(1, 200, 200, 0);
    g.update(200);
    g.move(1, 200, 240, 400);
    g.up(1, 200, 240, 500);
    expect(types()).toEqual(['dipStart', 'steerStart', 'steer', 'steerEnd', 'dipEnd']);
  });

  it('second finger can swipe while the first one dips', () => {
    const { g, types } = setup(false);
    g.down(1, 100, 300, 0);
    g.update(200);
    g.down(2, 500, 200, 300);
    g.move(2, 500, 150, 340);
    g.move(2, 500, 110, 380);
    g.up(2, 500, 110, 390);
    expect(types()).toEqual(['dipStart', 'lateral']);
    g.up(1, 100, 300, 600);
    expect(types()).toEqual(['dipStart', 'lateral', 'dipEnd']);
  });

  it('reset closes an active dip', () => {
    const { g, types } = setup(false);
    g.down(1, 100, 100, 0);
    g.update(300);
    g.reset();
    expect(types()).toEqual(['dipStart', 'dipEnd']);
  });
});
