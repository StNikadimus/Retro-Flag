/**
 * One source of truth for the screen size the UI may use, shared by the game and the Studio.
 *
 * Phone browsers make CSS `vh` the height with their toolbars hidden, so a layout sized in `vh`
 * is taller than what is visible while the bars show, and its bottom buttons are cut off. This
 * measures the area that is actually visible (the visual viewport, which follows the browser
 * bars, rotation and the keyboard) and publishes it as CSS variables on <html>:
 *
 *   --app-w / --app-h  the visible width and height, in px
 *   --vw / --vh        1% of those (use `calc(var(--vh) * 3)` where you would write `3vh`)
 *   --rf-scale         a UI scale: 1 on a typical landscape phone (844 x 390), smaller on very
 *                      small screens, larger on tablets and desktops (0.8 .. 1.6)
 *   --hud-scale        the in-game HUD's scale: 1 from a typical phone up (desktop unchanged),
 *                      down to 0.75 on small phones so the HUD keeps its share of the screen
 *
 * and size classes for layouts that reorganise instead of shrinking:
 *
 *   vp-short (height < 400), vp-tiny (height < 330), vp-narrow (width < 640), vp-portrait
 *
 * Safe areas (notch, Dynamic Island, home bar) stay with CSS `env(safe-area-inset-*)`.
 */

const BASE_W = 844;
const BASE_H = 390;

export interface ViewportSize {
  width: number;
  height: number;
  scale: number;
  hud: number;
}

let current: ViewportSize = { width: 0, height: 0, scale: 1, hud: 1 };
const listeners = new Set<(v: ViewportSize) => void>();

/** The visible area now (falls back to the window where visualViewport is missing). */
export function measureViewport(): ViewportSize {
  const vv = window.visualViewport;
  // Pinch zoom changes the visual viewport too; the UI follows the unzoomed size.
  const zoom = vv && vv.scale > 1 ? vv.scale : 1;
  const width = Math.round((vv?.width ?? window.innerWidth) * zoom);
  const height = Math.round((vv?.height ?? window.innerHeight) * zoom);
  const fit = Math.min(width / BASE_W, height / BASE_H);
  const scale = Math.min(1.6, Math.max(0.8, fit));
  const hud = Math.min(1, Math.max(0.75, fit));
  return { width, height, scale: Math.round(scale * 100) / 100, hud: Math.round(hud * 100) / 100 };
}

function apply(): void {
  const v = measureViewport();
  if (v.width <= 0 || v.height <= 0) return;
  if (v.width === current.width && v.height === current.height) return;
  current = v;
  const root = document.documentElement;
  root.style.setProperty('--app-w', `${v.width}px`);
  root.style.setProperty('--app-h', `${v.height}px`);
  root.style.setProperty('--vw', `${v.width / 100}px`);
  root.style.setProperty('--vh', `${v.height / 100}px`);
  root.style.setProperty('--rf-scale', String(v.scale));
  root.style.setProperty('--hud-scale', String(v.hud));
  const c = root.classList;
  c.toggle('vp-short', v.height < 400);
  c.toggle('vp-tiny', v.height < 330);
  c.toggle('vp-narrow', v.width < 640);
  c.toggle('vp-portrait', v.height > v.width);
  for (const l of listeners) l(v);
}

let started = false;

/** Starts tracking the viewport (safe to call more than once). Call before the first render. */
export function startViewport(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  apply();
  let raf = 0;
  const schedule = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(apply);
  };
  window.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  // iOS reports the new size a moment after a rotation; measure again once it has settled.
  window.addEventListener('orientationchange', () => {
    schedule();
    setTimeout(schedule, 250);
    setTimeout(schedule, 600);
  });
  // Coming back to the tab (bars may have changed while away).
  document.addEventListener('visibilitychange', schedule);
}

/** The last measured size, and changes to it. */
export function viewport(): ViewportSize {
  return current;
}
export function onViewport(fn: (v: ViewportSize) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
