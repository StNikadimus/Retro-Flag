import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { uid } from '../../core/images';
import { store } from '../../core/store';
import { COACHING_CONFIG } from '../../../src/game/career/coaching/config';
import {
  ALL_ROLES,
  BUILT_IN_NAMES,
  checkCustomPlay,
  customUnlockLevel,
  DRAW,
  fromBuiltIn,
  lostChance,
  newCustomPlay,
  ROUTE_ROLES,
  routePath,
  type CustomPlay,
  type RouteEnd,
  type RouteRole,
} from '../../../src/game/customPlays';
import { ALL_CALLS, type PlayKind } from '../../../src/game/sim/playbook';
import type { OffenseRole } from '../../../src/game/sim/types';
import { useCurrent } from '../common';
import { sendPlaysToGame } from '../coachExport';
import { Button, confirmDialog, Field, Section, Segmented, Select, Slider, TextInput, Toggle } from '../kit';

/** Field shown in the editor, in yards: 12 behind the line to 32 past it, sideline to sideline. */
const VIEW = { x0: -12, x1: 32, y0: 0, y1: DRAW.width };
const ROLE_COLOR: Record<OffenseRole, string> = { C: '#a9b4c6', QB: '#f4f6fa', X: '#5ab0ff', Y: '#f2b134', Z: '#4fc98a' };
const ROLE_NAME: Record<OffenseRole, string> = { C: 'Center', QB: 'Quarterback', X: 'X receiver', Y: 'Y receiver', Z: 'Z receiver' };
const KIND_LABEL: Record<PlayKind, string> = { pass: 'Pass', run: 'Handoff', doubleQb: 'Double QB' };
const END_LABEL: Record<RouteEnd, string> = { continue: 'Keep running', sit: 'Stop and wait', screen: 'Block for the runner' };
/** Preview running speed (yards per second): a rough feel for timing, not the game's physics. */
const PREVIEW_SPEED = 7;
const PREVIEW_TIME = 4;

const snap = (v: number, on: boolean) => (on ? Math.round(v * 2) / 2 : Math.round(v * 10) / 10);
const BUILT_INS = ALL_CALLS.slice(0, BUILT_IN_NAMES.length);

/** Unique name: NEW PLAY, NEW PLAY 2, ... */
function freeName(base: string, plays: CustomPlay[]): string {
  const taken = new Set([...BUILT_IN_NAMES, ...plays.map((p) => p.name)]);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const n = `${base.slice(0, DRAW.nameMax - 3)} ${i}`;
    if (!taken.has(n)) return n;
  }
}

/** Where a role is after `t` seconds of the preview, running his drawn path. */
function previewSpot(play: CustomPlay, role: OffenseRole, t: number): [number, number] {
  const [back, y] = play.formation[role];
  if (role === 'QB') return [-back - Math.min(t, 1) * 1.5, y];
  const path = routePath(play, role as RouteRole);
  let d = t * (role === 'C' ? PREVIEW_SPEED * 0.85 : PREVIEW_SPEED);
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
  if (play.routes[role as RouteRole].after !== 'continue' && !isRunner) return end;
  const seg = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1;
  const dx = isRunner ? 1 : (end[0] - prev[0]) / seg;
  const dy = isRunner ? 0 : (end[1] - prev[1]) / seg;
  return [end[0] + dx * d, Math.min(VIEW.y1 - DRAW.margin, Math.max(DRAW.margin, end[1] + dy * d))];
}

/** Small read-only drawing of a play, for the play list. */
function PlayDiagram({ play }: { play: CustomPlay }) {
  return (
    <svg className="pm-mini" viewBox={`${VIEW.x0} ${VIEW.y0} ${VIEW.x1 - VIEW.x0} ${VIEW.y1 - VIEW.y0}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
      <rect x={VIEW.x0} y={VIEW.y0} width={VIEW.x1 - VIEW.x0} height={VIEW.y1} className="pm-turf" />
      <line x1={0} x2={0} y1={0} y2={VIEW.y1} className="pm-los" />
      {ROUTE_ROLES.map((r) => (
        <polyline key={r} points={routePath(play, r).map((p) => p.join(',')).join(' ')} fill="none" stroke={ROLE_COLOR[r]} strokeWidth={0.6} strokeDasharray={play.carrier === r && play.kind === 'run' ? '1.2 0.8' : undefined} />
      ))}
      {ALL_ROLES.map((r) => (
        <circle key={r} cx={-play.formation[r][0]} cy={play.formation[r][1]} r={1.1} fill={ROLE_COLOR[r]} />
      ))}
    </svg>
  );
}

const Stars = ({ n }: { n: number }) => (
  <span className="coach-stars" aria-label={`Difficulty ${n} of 5`}>
    {'★'.repeat(n)}
    <span className="off">{'★'.repeat(5 - n)}</span>
  </span>
);

type Drag = { kind: 'player'; role: OffenseRole; moved: boolean } | { kind: 'point'; role: RouteRole; index: number };

/**
 * Play Maker: draw offensive plays (formation and routes), name them and set
 * how hard they are. The game adds them after its own plays; career coaches
 * unlock harder plays as they gain stars.
 */
export function PlayMaker() {
  const { p, ui } = useCurrent();
  const plays = p.plays;
  const sel = plays.find((x) => x.id === ui.playId) ?? plays[0] ?? null;
  const [role, setRole] = useState<OffenseRole | null>('X');
  const [grid, setGrid] = useState(true);
  const [t, setT] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);

  const set = (fn: (pl: CustomPlay) => void, merge?: string) => sel && store.update((d) => fn(d.plays.find((x) => x.id === sel.id)!), merge);
  const issues = useMemo(() => (sel ? checkCustomPlay(sel, plays) : []), [sel, plays]);
  const valid = useMemo(() => plays.filter((pl) => !checkCustomPlay(pl, plays).some((i) => i.level === 'error')), [plays]);

  // Preview: runs once, about 30 frames a second, and stops by itself.
  useEffect(() => {
    if (t === null) return;
    const start = performance.now() - t * 1000;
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
    // Only (re)starts when the preview is switched on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t === null]);

  const add = (play: CustomPlay) => {
    store.update((d) => void d.plays.push(play));
    store.setUi({ playId: play.id });
  };
  const addNew = () => add(newCustomPlay(uid('play_'), freeName('NEW PLAY', plays)));
  const addCopyOf = (name: string) => {
    const call = BUILT_INS.find((c) => c.name === name);
    if (!call) return;
    const pl = fromBuiltIn(call, uid('play_'));
    pl.name = freeName(pl.name, plays);
    add(pl);
  };
  const duplicate = () => sel && add({ ...structuredClone(sel), id: uid('play_'), name: freeName(sel.name, plays) });
  const remove = async () => {
    if (!sel) return;
    const ok = await confirmDialog(`Delete play "${sel.name}"?`, 'It leaves the Play Maker. The game drops it the next time you send plays to the game. You can undo this here.', 'Delete play', true);
    if (!ok) return;
    store.update((d) => void (d.plays = d.plays.filter((x) => x.id !== sel.id)));
    store.setUi({ playId: null });
  };
  const mirror = () =>
    set((pl) => {
      for (const r of ALL_ROLES) pl.formation[r][1] = DRAW.width - pl.formation[r][1];
      for (const r of ROUTE_ROLES) pl.routes[r].points = pl.routes[r].points.map(([f, l]) => [f, -l]);
    });

  const setKind = (kind: PlayKind) =>
    set((pl) => {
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
    });
  const setSpecial = (r: RouteRole) =>
    set((pl) => {
      if (pl.kind === 'run') pl.carrier = r;
      if (pl.kind === 'doubleQb') pl.qb2 = r;
    });

  /** Pointer position in field yards (line of scrimmage at x = 0). */
  const toField = (e: { clientX: number; clientY: number }): [number, number] | null => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [pt.x, pt.y];
  };

  const onFieldDown = (e: ReactPointerEvent<SVGElement>) => {
    if (!sel || e.button !== 0 || !role || role === 'QB') return;
    const at = toField(e);
    if (!at) return;
    const [back, y] = sel.formation[role];
    const pts = sel.routes[role].points;
    if (pts.length >= DRAW.maxPoints) return store.notify(`A route has at most ${DRAW.maxPoints} points.`, 'bad');
    const fwd = Math.max(-DRAW.maxBack, Math.min(DRAW.maxForward, snap(at[0], grid) + back));
    const lat = snap(Math.max(DRAW.margin, Math.min(DRAW.width - DRAW.margin, at[1])), grid) - y;
    set((pl) => void pl.routes[role].points.push([fwd, lat]));
    drag.current = { kind: 'point', role, index: pts.length };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPlayerDown = (e: ReactPointerEvent<SVGElement>, r: OffenseRole) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setRole(r);
    drag.current = { kind: 'player', role: r, moved: false };
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const onPointDown = (e: ReactPointerEvent<SVGElement>, r: RouteRole, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setRole(r);
    drag.current = { kind: 'point', role: r, index };
    svgRef.current?.setPointerCapture(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || !sel) return;
    const at = toField(e);
    if (!at) return;
    const y = snap(Math.max(DRAW.margin, Math.min(DRAW.width - DRAW.margin, at[1])), grid);
    if (d.kind === 'player') {
      const back = Math.max(0.3, Math.min(DRAW.maxBack, snap(-at[0], grid)));
      d.moved = true;
      set((pl) => void (pl.formation[d.role] = [back, y]), `pm-move-${sel.id}-${d.role}`);
    } else {
      const [back, y0] = sel.formation[d.role];
      const fwd = Math.max(-DRAW.maxBack, Math.min(DRAW.maxForward, snap(at[0], grid) + back));
      set((pl) => void (pl.routes[d.role].points[d.index] = [fwd, y - y0]), `pm-point-${sel.id}-${d.role}-${d.index}`);
    }
  };
  const onUp = () => {
    drag.current = null;
  };
  const removePoint = (r: RouteRole, index: number) => {
    if (!sel || sel.routes[r].points.length <= 1) return store.notify('A route needs at least one point. Drag it instead.', 'bad');
    set((pl) => {
      pl.routes[r].points.splice(index, 1);
      const m = pl.routes[r].meshAt;
      if (m !== undefined && m >= pl.routes[r].points.length) pl.routes[r].meshAt = pl.routes[r].points.length - 1;
    });
  };

  // Keyboard: Backspace removes the selected player's last point, Escape stops drawing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, select')) return;
      if (e.key === 'Escape') setRole(null);
      if ((e.key === 'Backspace' || e.key === 'Delete') && sel && role && role !== 'QB') {
        e.preventDefault();
        removePoint(role, sel.routes[role].points.length - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const unlock = sel ? customUnlockLevel(sel, valid.some((v) => v.id === sel.id) ? valid : [...valid, sel]) : 1;
  const unlockStars = COACHING_CONFIG.levels.starLevels.filter((l) => l <= unlock).length;
  const routeRole = role && role !== 'QB' ? (role as RouteRole) : null;
  const special = sel?.kind === 'run' ? sel.carrier : sel?.kind === 'doubleQb' ? sel.qb2 : undefined;

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-pad">
          <h1 className="page-title">Play Maker</h1>
          <p className="page-sub">Draw offensive plays for the game. They are added after the built-in plays; career coaches unlock harder ones as they gain stars.</p>
          <div className="btn-row">
            <Button icon="plus" kind="primary" onClick={addNew}>
              New play
            </Button>
            <Select value="" onChange={addCopyOf} options={[{ value: '', label: 'Copy a built-in play…' }, ...BUILT_INS.map((c) => ({ value: c.name, label: c.name }))]} />
            <Button icon="copy" onClick={duplicate} disabled={!sel}>
              Duplicate
            </Button>
            <Button icon="flip" onClick={mirror} disabled={!sel}>
              Mirror
            </Button>
            <Button icon="trash" kind="danger" onClick={() => void remove()} disabled={!sel}>
              Delete
            </Button>
            <Button kind="primary" icon="export" onClick={() => void sendPlaysToGame()}>
              Send plays to game
            </Button>
          </div>

          {plays.length === 0 ? (
            <div className="empty" style={{ marginTop: 24 }}>
              <div className="empty-title">No plays yet</div>
              <div className="empty-text">Start a new play or copy a built-in one, draw the routes, then send your plays to the game.</div>
            </div>
          ) : (
            <div className="pm-list">
              {plays.map((pl) => {
                const bad = !valid.includes(pl);
                return (
                  <button key={pl.id} type="button" className={`pm-card ${pl.id === sel?.id ? 'sel' : ''}`} onClick={() => store.setUi({ playId: pl.id })}>
                    <PlayDiagram play={pl} />
                    <span className="pm-card-text">
                      <strong>{pl.name}</strong>
                      <span className="muted">
                        {KIND_LABEL[pl.kind]} <Stars n={pl.difficulty} />
                      </span>
                      {bad && <span className="pm-bad">Has problems, stays out of the game</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {sel && (
            <>
              <div className="pm-toolbar">
                <span className="pm-roles" role="radiogroup" aria-label="Player to edit">
                  {ALL_ROLES.map((r) => (
                    <button key={r} type="button" role="radio" aria-checked={role === r} className={role === r ? 'on' : ''} style={{ '--role': ROLE_COLOR[r] } as CSSProperties} onClick={() => setRole(r)} data-tip={ROLE_NAME[r]}>
                      {r}
                      {special === r && <em>{sel.kind === 'run' ? 'RB' : '2QB'}</em>}
                    </button>
                  ))}
                </span>
                <Toggle value={grid} onChange={setGrid} label="Snap to half yards" />
                <Button icon={t === null ? 'play' : 'pause'} onClick={() => setT(t === null ? 0 : null)}>
                  {t === null ? 'Preview' : 'Stop'}
                </Button>
              </div>
              <p className="hint">
                {routeRole
                  ? `Drawing for ${ROLE_NAME[routeRole]}: click the field to add a point, drag points to move them, right-click a point to remove it. Drag any player to move his starting spot.`
                  : role === 'QB'
                    ? 'The QB has no route: he drops back and throws (or hands off). Drag him to move his starting spot.'
                    : 'Pick a player above or click one on the field to draw his route.'}
              </p>
              <svg
                ref={svgRef}
                className="pm-field"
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
                <rect x={VIEW.x0} y={VIEW.y0} width={VIEW.x1 - VIEW.x0} height={VIEW.y1} className="pm-turf" onPointerDown={onFieldDown} />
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
                {sel.kind === 'run' && <circle cx={-sel.formation.QB[0]} cy={sel.formation.QB[1]} r={3} className="pm-flick" />}

                {ROUTE_ROLES.map((r) => {
                  const path = routePath(sel, r);
                  const end = sel.routes[r].after;
                  const isRunner = sel.kind === 'run' && sel.carrier === r;
                  const last = path[path.length - 1];
                  const prev = path[path.length - 2];
                  const ang = Math.atan2(last[1] - prev[1], last[0] - prev[0]);
                  const dim = role && role !== r ? 0.45 : 1;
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
                      {role === r &&
                        path.slice(1).map((q, i) => (
                          <circle
                            key={i}
                            cx={q[0]}
                            cy={q[1]}
                            r={0.55}
                            className={`pm-point ${isRunner && sel.routes[r].meshAt === i ? 'mesh' : ''}`}
                            stroke={ROLE_COLOR[r]}
                            onPointerDown={(e) => onPointDown(e, r, i)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              removePoint(r, i);
                            }}
                          />
                        ))}
                    </g>
                  );
                })}

                {ALL_ROLES.map((r) => {
                  const [x, y] = t !== null ? previewSpot(sel, r, t) : [-sel.formation[r][0], sel.formation[r][1]];
                  return (
                    <g key={r} className={`pm-player ${role === r ? 'sel' : ''}`} transform={`translate(${x} ${y})`} onPointerDown={(e) => onPlayerDown(e, r)}>
                      <circle r={1.05} fill={ROLE_COLOR[r]} />
                      <text y={0.38} className="pm-player-label">
                        {r}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </>
          )}
        </div>
      </div>

      <div className="props">
        {sel ? (
          <>
            <Section title="Play">
              <Field label="Name" tip={`Shown in the game's play menu. Up to ${DRAW.nameMax} characters.`}>
                <TextInput value={sel.name} onChange={(v) => set((pl) => void (pl.name = v.toUpperCase().slice(0, DRAW.nameMax)), `pm-name-${sel.id}`)} />
              </Field>
              <Field label="Type">
                <Segmented
                  value={sel.kind}
                  onChange={setKind}
                  options={[
                    { value: 'pass', label: 'Pass' },
                    { value: 'run', label: 'Handoff', tip: 'A run: the QB hands the ball to the runner as he passes him.' },
                    { value: 'doubleQb', label: 'Double QB', tip: 'The QB throws backward to a 2nd QB, who can pass again. In career the second-best passer plays this spot.' },
                  ]}
                />
              </Field>
              {sel.kind !== 'pass' && (
                <Field label={sel.kind === 'run' ? 'Takes the handoff' : 'Second QB'}>
                  <Select value={(special ?? 'Y') as RouteRole} onChange={setSpecial} options={ROUTE_ROLES.map((r) => ({ value: r, label: ROLE_NAME[r] }))} />
                </Field>
              )}
              <Field label="Difficulty" tip="Harder plays unlock later in career and confuse players with low awareness more often.">
                <span className="pm-stars">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" className={n <= sel.difficulty ? 'on' : ''} aria-label={`Difficulty ${n}`} onClick={() => set((pl) => void (pl.difficulty = n))}>
                      ★
                    </button>
                  ))}
                </span>
              </Field>
              <p className="hint">
                {unlock <= 1 ? 'Every coach knows it from the start.' : `Coaches learn it at level ${unlock} (${unlockStars}-star coaches).`}{' '}
                {sel.difficulty > 1
                  ? `A receiver with 40 awareness forgets his route on ${Math.round(lostChance(sel.difficulty, 0.4) * 100)}% of snaps, one with 80 on ${Math.round(lostChance(sel.difficulty, 0.8) * 100)}%.`
                  : 'Nobody gets lost on it.'}
              </p>
            </Section>

            {routeRole && (
              <Section title={`${ROLE_NAME[routeRole]}'s route`}>
                <Field label="At the end">
                  <Select
                    value={sel.routes[routeRole].after}
                    onChange={(v) => set((pl) => void (pl.routes[routeRole].after = v))}
                    options={(['continue', 'sit', 'screen'] as RouteEnd[]).map((v) => ({ value: v, label: END_LABEL[v] }))}
                  />
                </Field>
                {sel.kind === 'run' && sel.carrier === routeRole && (
                  <Field label="Handoff from" tip="The QB flicks him the ball once he has passed this point and is within 3 yards (the ring around the QB).">
                    <Select
                      value={String(sel.routes[routeRole].meshAt ?? 0)}
                      onChange={(v) => set((pl) => void (pl.routes[routeRole].meshAt = Number(v)))}
                      options={sel.routes[routeRole].points.map((_, i) => ({ value: String(i), label: i === 0 ? 'The start' : `Point ${i}` }))}
                    />
                  </Field>
                )}
                <div className="btn-row">
                  <Button icon="undo" onClick={() => removePoint(routeRole, sel.routes[routeRole].points.length - 1)} disabled={sel.routes[routeRole].points.length <= 1}>
                    Remove last point
                  </Button>
                  <Button icon="trash" onClick={() => set((pl) => void (pl.routes[routeRole] = { points: [[4, 0]], after: 'sit' }))}>
                    Clear route
                  </Button>
                </div>
              </Section>
            )}

            <Section title="Coaching">
              <Field label="Against man" tip="How well the play beats man coverage. The OC calls it more when he reads man.">
                <Slider value={Math.round(sel.vsMan * 100)} min={0} max={100} onChange={(v) => set((pl) => void (pl.vsMan = v / 100), `pm-man-${sel.id}`)} />
              </Field>
              <Field label="Against zone" tip="How well the play beats zone coverage (cover 2).">
                <Slider value={Math.round(sel.vsZone * 100)} min={0} max={100} onChange={(v) => set((pl) => void (pl.vsZone = v / 100), `pm-zone-${sel.id}`)} />
              </Field>
              {sel.kind === 'pass' ? (
                <Field label="Depth" tip="Where the main reads are. Deep plays need fast receivers and a strong arm.">
                  <Segmented
                    value={sel.depth}
                    onChange={(v) => set((pl) => void (pl.depth = v))}
                    options={[
                      { value: 'short', label: 'Short' },
                      { value: 'medium', label: 'Medium' },
                      { value: 'deep', label: 'Deep' },
                    ]}
                  />
                </Field>
              ) : (
                <>
                  {sel.kind === 'run' && (
                    <Field label="Runner needs">
                      <Segmented
                        value={sel.needs}
                        onChange={(v) => set((pl) => void (pl.needs = v))}
                        options={[
                          { value: 'speed', label: 'Speed' },
                          { value: 'agility', label: 'Agility' },
                        ]}
                      />
                    </Field>
                  )}
                  <Field label="Short yardage" tip="How good it is when only a few yards are needed.">
                    <Slider value={Math.round(sel.short * 100)} min={0} max={100} onChange={(v) => set((pl) => void (pl.short = v / 100), `pm-short-${sel.id}`)} />
                  </Field>
                  <Field label="Long yardage" tip="How good it is when many yards are needed.">
                    <Slider value={Math.round(sel.long * 100)} min={0} max={100} onChange={(v) => set((pl) => void (pl.long = v / 100), `pm-long-${sel.id}`)} />
                  </Field>
                </>
              )}
            </Section>

            <Section title="Notes" open={false}>
              <Field label="Notes" wide>
                <textarea className="input" rows={3} value={sel.notes ?? ''} placeholder="Optional: how the play works" onChange={(e) => set((pl) => void (pl.notes = e.target.value), `pm-notes-${sel.id}`)} />
              </Field>
            </Section>

            <Section title={issues.length ? `Problems (${issues.length})` : 'Problems'}>
              {issues.length === 0 ? (
                <p className="hint">None. The play is ready for the game.</p>
              ) : (
                <ul className="pm-issues">
                  {issues.map((i) => (
                    <li key={i.text} className={i.level}>
                      {i.text}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </>
        ) : (
          <div className="page-pad">
            <p className="hint">Make a play to edit it here.</p>
          </div>
        )}
      </div>
    </div>
  );
}
