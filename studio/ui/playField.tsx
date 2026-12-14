import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { store } from '../core/store';
import type { StudioPlay } from '../core/types';
import { COACHING_CONFIG } from '../../src/game/career/coaching/config';
import { ALL_ROLES, BUILT_IN_NAMES, checkCustomPlay, customUnlockLevel, DRAW, qbPathOf, ROUTE_ROLES, routePath, type CustomPlay, type RouteEnd, type RouteRole } from '../../src/game/customPlays';
import { ALL_CALLS, type PlayKind } from '../../src/game/sim/playbook';
import type { OffenseRole } from '../../src/game/sim/types';

/**
 * The Play Maker's drawing field and play helpers, shared by the Play Maker
 * page and the step-by-step play wizard.
 */

/** Field shown in the editor, in yards: 12 behind the line to 32 past it, sideline to sideline. */
export const VIEW = { x0: -12, x1: 32, y0: 0, y1: DRAW.width };
export const ROLE_COLOR: Record<OffenseRole, string> = { C: '#a9b4c6', QB: '#f4f6fa', X: '#5ab0ff', Y: '#f2b134', Z: '#4fc98a' };
export const ROLE_NAME: Record<OffenseRole, string> = { C: 'Center', QB: 'Quarterback', X: 'X receiver', Y: 'Y receiver', Z: 'Z receiver' };
export const KIND_LABEL: Record<PlayKind, string> = { pass: 'Pass', run: 'Handoff', doubleQb: 'Double QB' };
export const END_LABEL: Record<RouteEnd, string> = { continue: 'Keep running', sit: 'Stop and wait', screen: 'Block for the runner' };
export const DIFFICULTY_NAMES = ['Basic', 'Simple', 'Tricky', 'Advanced', 'Expert'];
/** Preview running speed (yards per second): a rough feel for timing, not the game's physics. */
const PREVIEW_SPEED = 7;
const PREVIEW_TIME = 4;

const snap = (v: number, on: boolean) => (on ? Math.round(v * 2) / 2 : Math.round(v * 10) / 10);
export const BUILT_INS = ALL_CALLS.slice(0, BUILT_IN_NAMES.length);

/** Unique name: NEW PLAY, NEW PLAY 2, ... */
export function freeName(base: string, plays: CustomPlay[]): string {
  const taken = new Set([...BUILT_IN_NAMES, ...plays.map((p) => p.name)]);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const n = `${base.slice(0, DRAW.nameMax - 3)} ${i}`;
    if (!taken.has(n)) return n;
  }
}

/** Changes a play inside the project (one undo step per merge key). */
export const updatePlay = (id: string, fn: (pl: StudioPlay) => void, merge?: string) => store.update((d) => fn(d.plays.find((x) => x.id === id)!), merge);

/** Plays that the game will take (no errors, finished). */
export const readyPlays = (plays: StudioPlay[]) => plays.filter((pl) => !pl.unfinished && !checkCustomPlay(pl, plays).some((i) => i.level === 'error'));

/** Switches the play type, setting up a runner or 2nd QB the first time. */
export function applyKind(pl: CustomPlay, kind: PlayKind): void {
  pl.kind = kind;
  if (kind !== 'run') delete pl.carrier;
  if (kind !== 'doubleQb') delete pl.qb2;
  if (kind === 'run' && !pl.carrier) {
    pl.carrier = 'Y';
    pl.formation.Y = [6.6, pl.formation.QB[1] - 2.4];
    pl.routes.Y = { points: [[1.4, 2.2], [4, 3]], after: 'continue', meshAt: 0 };
  }
  if (kind === 'doubleQb' && !pl.qb2) {
    pl.qb2 = 'Y';
    pl.routes.Y = { points: [[0.8, 0.5], [-7, 3]], after: 'sit' };
  }
}

export function mirrorPlay(pl: CustomPlay): void {
  for (const r of ALL_ROLES) pl.formation[r][1] = DRAW.width - pl.formation[r][1];
  for (const r of ROUTE_ROLES) pl.routes[r].points = pl.routes[r].points.map(([f, l]) => [f, -l]);
  if (pl.qbPath) pl.qbPath = pl.qbPath.map(([f, l]) => [f, -l]);
}

/** Removes one point of the QB's movement (he may have none: then he stays in the pocket). */
export function removeQbPoint(id: string, index: number): void {
  updatePlay(id, (pl) => {
    pl.qbPath?.splice(index, 1);
    if (!pl.qbPath?.length) delete pl.qbPath;
  });
}

/** Removes one route point (a route keeps at least one). */
export function removePoint(id: string, pts: number, r: RouteRole, index: number): void {
  if (pts <= 1) return store.notify('A route needs at least one point. Drag it instead.', 'bad');
  updatePlay(id, (pl) => {
    pl.routes[r].points.splice(index, 1);
    const m = pl.routes[r].meshAt;
    if (m !== undefined && m >= pl.routes[r].points.length) pl.routes[r].meshAt = pl.routes[r].points.length - 1;
  });
}

/** Coach level (and stars) that unlocks the play, counting it among the finished plays. */
export function unlockInfo(play: StudioPlay, plays: StudioPlay[]): { level: number; stars: number } {
  const ready = readyPlays(plays);
  const level = customUnlockLevel(play, ready.some((v) => v.id === play.id) ? ready : [...ready, play]);
  return { level, stars: COACHING_CONFIG.levels.starLevels.filter((l) => l <= level).length };
}

/** Where a role is after `t` seconds of the preview, running his drawn path. */
function previewSpot(play: CustomPlay, role: OffenseRole, t: number): [number, number] {
  const [back, y] = play.formation[role];
  if (role === 'QB' && !play.qbPath?.length) return [-back, y];
  const path = role === 'QB' ? qbPathOf(play) : routePath(play, role as RouteRole);
  let d = t * (role === 'C' ? PREVIEW_SPEED * 0.85 : role === 'QB' ? PREVIEW_SPEED * 0.7 : PREVIEW_SPEED);
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1];
    const [bx, by] = path[i];
    const seg = Math.hypot(bx - ax, by - ay);
    if (d <= seg) return [ax + ((bx - ax) * d) / Math.max(seg, 1e-6), ay + ((by - ay) * d) / Math.max(seg, 1e-6)];
    d -= seg;
  }
  const end = path[path.length - 1];
  const prev = path[path.length - 2] ?? end;
  const isRunner = play.kind === 'run' && play.carrier === role;
  if (role === 'QB' || (play.routes[role as RouteRole].after !== 'continue' && !isRunner)) return end;
  const seg = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1;
  const dx = isRunner ? 1 : (end[0] - prev[0]) / seg;
  const dy = isRunner ? 0 : (end[1] - prev[1]) / seg;
  return [end[0] + dx * d, Math.min(VIEW.y1 - DRAW.margin, Math.max(DRAW.margin, end[1] + dy * d))];
}

/** Preview clock: null when stopped. Runs once, about 30 frames a second, and stops by itself. */
export function usePreview(): [number | null, (on: boolean) => void] {
  const [t, setT] = useState<number | null>(null);
  const on = t !== null;
  useEffect(() => {
    if (!on) return;
    const start = performance.now();
    let last = 0;
    let raf = 0;
    const tick = (now: number) => {
      const s = (now - start) / 1000;
      if (s >= PREVIEW_TIME) return setT(null);
      if (now - last > 33) {
        last = now;
        setT(s);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on]);
  return [t, (v: boolean) => setT(v ? 0 : null)];
}

/** Small read-only drawing of a play, for lists. */
export function PlayDiagram({ play, className = 'pm-mini' }: { play: CustomPlay; className?: string }) {
  return (
    <svg className={className} viewBox={`${VIEW.x0} ${VIEW.y0} ${VIEW.x1 - VIEW.x0} ${VIEW.y1 - VIEW.y0}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
      <rect x={VIEW.x0} y={VIEW.y0} width={VIEW.x1 - VIEW.x0} height={VIEW.y1} className="pm-turf" />
      <line x1={0} x2={0} y1={0} y2={VIEW.y1} className="pm-los" />
      {ROUTE_ROLES.map((r) => (
        <polyline key={r} points={routePath(play, r).map((p) => p.join(',')).join(' ')} fill="none" stroke={ROLE_COLOR[r]} strokeWidth={0.6} strokeDasharray={play.carrier === r && play.kind === 'run' ? '1.2 0.8' : undefined} />
      ))}
      {!!play.qbPath?.length && <polyline points={qbPathOf(play).map((p) => p.join(',')).join(' ')} fill="none" stroke={ROLE_COLOR.QB} strokeWidth={0.6} strokeDasharray="0.8 0.8" />}
      {ALL_ROLES.map((r) => (
        <circle key={r} cx={-play.formation[r][0]} cy={play.formation[r][1]} r={1.1} fill={ROLE_COLOR[r]} />
      ))}
    </svg>
  );
}

export const Stars = ({ n }: { n: number }) => (
  <span className="coach-stars" aria-label={`Difficulty ${n} of 5`}>
    {'★'.repeat(n)}
    <span className="off">{'★'.repeat(5 - n)}</span>
  </span>
);

type Drag = { kind: 'player'; role: OffenseRole } | { kind: 'point'; role: RouteRole; index: number } | { kind: 'qb'; index: number };

/**
 * The drawing field. `mode`: 'all' moves players and draws routes, 'formation'
 * only moves players, 'routes' only draws routes, 'view' is read-only.
 */
export function PlayField({
  play,
  role,
  onRole,
  grid = true,
  t = null,
  mode = 'all',
}: {
  play: StudioPlay;
  role: OffenseRole | null;
  onRole: (r: OffenseRole | null) => void;
  grid?: boolean;
  t?: number | null;
  mode?: 'all' | 'formation' | 'routes' | 'view';
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const set = (fn: (pl: StudioPlay) => void, merge?: string) => updatePlay(play.id, fn, merge);
  const canMove = mode === 'all' || mode === 'formation';
  const canDraw = mode === 'all' || mode === 'routes';

  /** Pointer position in field yards (line of scrimmage at x = 0). */
  const toField = (e: { clientX: number; clientY: number }): [number, number] | null => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [pt.x, pt.y];
  };

  const onFieldDown = (e: ReactPointerEvent<SVGElement>) => {
    if (!canDraw || e.button !== 0 || !role) return;
    const at = toField(e);
    if (!at) return;
    const [back, y] = play.formation[role];
    if (role === 'QB') {
      const n = play.qbPath?.length ?? 0;
      if (n >= DRAW.maxPoints) return store.notify(`The QB's path has at most ${DRAW.maxPoints} points.`, 'bad');
      // He may not cross the line: points stop a yard short of it.
      const fwd = Math.max(-DRAW.maxBack, Math.min(back - 1, snap(at[0], grid) + back));
      const lat = snap(Math.max(DRAW.margin, Math.min(DRAW.width - DRAW.margin, at[1])), grid) - y;
      set((pl) => void (pl.qbPath = [...(pl.qbPath ?? []), [fwd, lat]]));
      drag.current = { kind: 'qb', index: n };
      svgRef.current?.setPointerCapture(e.pointerId);
      return;
    }
    const pts = play.routes[role].points;
    if (pts.length >= DRAW.maxPoints) return store.notify(`A route has at most ${DRAW.maxPoints} points.`, 'bad');
    const fwd = Math.max(-DRAW.maxBack, Math.min(DRAW.maxForward, snap(at[0], grid) + back));
    const lat = snap(Math.max(DRAW.margin, Math.min(DRAW.width - DRAW.margin, at[1])), grid) - y;
    set((pl) => void pl.routes[role].points.push([fwd, lat]));
    drag.current = { kind: 'point', role, index: pts.length };
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const onPlayerDown = (e: ReactPointerEvent<SVGElement>, r: OffenseRole) => {
    if (e.button !== 0 || mode === 'view') return;
    e.stopPropagation();
    onRole(r);
    if (!canMove) return;
    drag.current = { kind: 'player', role: r };
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const onPointDown = (e: ReactPointerEvent<SVGElement>, r: RouteRole, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    drag.current = { kind: 'point', role: r, index };
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const at = toField(e);
    if (!at) return;
    const y = snap(Math.max(DRAW.margin, Math.min(DRAW.width - DRAW.margin, at[1])), grid);
    if (d.kind === 'player') {
      const back = Math.max(0.3, Math.min(DRAW.maxBack, snap(-at[0], grid)));
      set((pl) => void (pl.formation[d.role] = [back, y]), `pm-move-${play.id}-${d.role}`);
    } else if (d.kind === 'qb') {
      const [back, y0] = play.formation.QB;
      const fwd = Math.max(-DRAW.maxBack, Math.min(back - 1, snap(at[0], grid) + back));
      set((pl) => void (pl.qbPath && (pl.qbPath[d.index] = [fwd, y - y0])), `pm-qb-${play.id}-${d.index}`);
    } else {
      const [back, y0] = play.formation[d.role];
      const fwd = Math.max(-DRAW.maxBack, Math.min(DRAW.maxForward, snap(at[0], grid) + back));
      set((pl) => void (pl.routes[d.role].points[d.index] = [fwd, y - y0]), `pm-point-${play.id}-${d.role}-${d.index}`);
    }
  };
  const onUp = () => void (drag.current = null);

  return (
    <svg
      ref={svgRef}
      className={`pm-field ${mode}`}
      viewBox={`${VIEW.x0} ${VIEW.y0 - 1} ${VIEW.x1 - VIEW.x0} ${VIEW.y1 - VIEW.y0 + 2}`}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <defs>
        {ALL_ROLES.map((r) => (
          <marker key={r} id={`pm-arrow-${r}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10Z" fill={ROLE_COLOR[r]} />
          </marker>
        ))}
      </defs>
      <rect x={VIEW.x0} y={VIEW.y0} width={VIEW.x1 - VIEW.x0} height={VIEW.y1} className={`pm-turf ${canDraw && role ? 'draw' : ''}`} onPointerDown={onFieldDown} />
      {Array.from({ length: Math.floor((VIEW.x1 - VIEW.x0) / 5) + 1 }, (_, i) => VIEW.x0 + 2 + i * 5).map((x) => (
        <line key={x} x1={x} x2={x} y1={0} y2={VIEW.y1} className="pm-yard" />
      ))}
      {[5, 10, 15, 20, 25, 30].map((x) => (
        <text key={x} x={x} y={-0.25} className="pm-yard-label">
          +{x}
        </text>
      ))}
      <line x1={0} x2={0} y1={0} y2={VIEW.y1} className="pm-los" />
      <text x={0.3} y={VIEW.y1 + 0.85} className="pm-yard-label">
        line of scrimmage
      </text>
      {play.kind === 'run' && <circle cx={-play.formation.QB[0]} cy={play.formation.QB[1]} r={3} className="pm-flick" />}

      {ROUTE_ROLES.map((r) => {
        const path = routePath(play, r);
        const end = play.routes[r].after;
        const isRunner = play.kind === 'run' && play.carrier === r;
        const last = path[path.length - 1];
        const prev = path[path.length - 2];
        const ang = Math.atan2(last[1] - prev[1], last[0] - prev[0]);
        const dim = mode === 'formation' ? 0.3 : role && role !== r ? 0.45 : 1;
        return (
          <g key={r} opacity={dim}>
            <polyline
              points={path.map((q) => q.join(',')).join(' ')}
              fill="none"
              stroke={ROLE_COLOR[r]}
              strokeWidth={isRunner ? 0.32 : 0.22}
              strokeDasharray={isRunner ? '0.8 0.5' : undefined}
              markerEnd={end === 'continue' && !isRunner ? `url(#pm-arrow-${r})` : undefined}
              className="pm-route"
            />
            {isRunner && <line x1={last[0]} y1={last[1]} x2={last[0] + 5} y2={last[1]} stroke={ROLE_COLOR[r]} strokeWidth={0.22} strokeDasharray="0.4 0.5" markerEnd={`url(#pm-arrow-${r})`} />}
            {end !== 'continue' && !isRunner && (
              <g transform={`translate(${last[0]} ${last[1]}) rotate(${(ang * 180) / Math.PI})`}>
                {end === 'sit' ? <line x1={0} y1={-0.8} x2={0} y2={0.8} stroke={ROLE_COLOR[r]} strokeWidth={0.3} /> : <rect x={-0.1} y={-0.9} width={0.5} height={1.8} fill={ROLE_COLOR[r]} />}
              </g>
            )}
            {canDraw &&
              role === r &&
              path.slice(1).map((q, i) => (
                <circle
                  key={i}
                  cx={q[0]}
                  cy={q[1]}
                  r={0.55}
                  className={`pm-point ${isRunner && play.routes[r].meshAt === i ? 'mesh' : ''}`}
                  stroke={ROLE_COLOR[r]}
                  onPointerDown={(e) => onPointDown(e, r, i)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    removePoint(play.id, play.routes[r].points.length, r, i);
                  }}
                />
              ))}
          </g>
        );
      })}

      {(!!play.qbPath?.length || (canDraw && role === 'QB')) && (
        <g opacity={mode === 'formation' ? 0.3 : role && role !== 'QB' ? 0.45 : 1}>
          <polyline points={qbPathOf(play).map((q) => q.join(',')).join(' ')} fill="none" stroke={ROLE_COLOR.QB} strokeWidth={0.22} strokeDasharray="0.5 0.4" markerEnd={play.qbPath?.length ? 'url(#pm-arrow-QB)' : undefined} className="pm-route" />
          {canDraw &&
            role === 'QB' &&
            qbPathOf(play)
              .slice(1)
              .map((q, i) => (
                <circle
                  key={i}
                  cx={q[0]}
                  cy={q[1]}
                  r={0.55}
                  className="pm-point"
                  stroke={ROLE_COLOR.QB}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    drag.current = { kind: 'qb', index: i };
                    svgRef.current?.setPointerCapture(e.pointerId);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    removeQbPoint(play.id, i);
                  }}
                />
              ))}
        </g>
      )}

      {ALL_ROLES.map((r) => {
        const [x, y] = t !== null ? previewSpot(play, r, t) : [-play.formation[r][0], play.formation[r][1]];
        return (
          <g key={r} className={`pm-player ${role === r ? 'sel' : ''} ${canMove ? 'movable' : ''}`} transform={`translate(${x} ${y})`} onPointerDown={(e) => onPlayerDown(e, r)}>
            <circle r={1.05} fill={ROLE_COLOR[r]} />
            <text y={0.38} className="pm-player-label">
              {r}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
