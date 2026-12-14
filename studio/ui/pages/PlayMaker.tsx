import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { uid } from '../../core/images';
import { store } from '../../core/store';
import type { StudioPlay } from '../../core/types';
import { ALL_ROLES, checkCustomPlay, DRAW, lostChance, ROUTE_ROLES, type RouteEnd, type RouteRole } from '../../../src/game/customPlays';
import type { OffenseRole } from '../../../src/game/sim/types';
import { useCurrent } from '../common';
import { sendPlaysToGame } from '../coachExport';
import { openPlay, startPlay } from '../creator/shared';
import { Button, confirmDialog, Field, Section, Segmented, Select, Slider, TextInput, Toggle } from '../kit';
import {
  applyKind,
  BUILT_INS,
  END_LABEL,
  freeName,
  KIND_LABEL,
  mirrorPlay,
  PlayDiagram,
  PlayField,
  readyPlays,
  removePoint,
  removeQbPoint,
  ROLE_COLOR,
  ROLE_NAME,
  Stars,
  unlockInfo,
  updatePlay,
  usePreview,
} from '../playField';

/**
 * Play Maker: draw offensive plays (formation and routes), name them and set
 * how hard they are. The game adds them after its own plays; career coaches
 * unlock harder plays as they gain stars. New plays go through the play wizard.
 */
export function PlayMaker() {
  const { p, ui } = useCurrent();
  const plays = p.plays;
  const sel = plays.find((x) => x.id === ui.playId) ?? plays[0] ?? null;
  const [role, setRole] = useState<OffenseRole | null>('X');
  const [grid, setGrid] = useState(true);
  const [t, preview] = usePreview();

  const set = (fn: (pl: StudioPlay) => void, merge?: string) => sel && updatePlay(sel.id, fn, merge);
  const issues = useMemo(() => (sel ? checkCustomPlay(sel, plays) : []), [sel, plays]);
  const ready = useMemo(() => readyPlays(plays), [plays]);

  const duplicate = () => {
    if (!sel) return;
    const copy: StudioPlay = { ...structuredClone(sel), id: uid('play_'), name: freeName(sel.name, plays) };
    store.update((d) => void d.plays.push(copy));
    store.setUi({ playId: copy.id });
  };
  const remove = async () => {
    if (!sel) return;
    const ok = await confirmDialog(`Delete play "${sel.name || 'New play'}"?`, 'It leaves the Play Maker. The game drops it the next time you send plays to the game. You can undo this here.', 'Delete play', true);
    if (!ok) return;
    store.update((d) => void (d.plays = d.plays.filter((x) => x.id !== sel.id)));
    store.setUi({ playId: null });
  };

  // Keyboard: Backspace removes the selected player's last point, Escape stops drawing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, select')) return;
      if (e.key === 'Escape') setRole(null);
      if ((e.key === 'Backspace' || e.key === 'Delete') && sel && role === 'QB' && sel.qbPath?.length) {
        e.preventDefault();
        removeQbPoint(sel.id, sel.qbPath.length - 1);
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && sel && role && role !== 'QB') {
        e.preventDefault();
        removePoint(sel.id, sel.routes[role].points.length, role, sel.routes[role].points.length - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const unlock = sel ? unlockInfo(sel, plays) : { level: 1, stars: 1 };
  const routeRole = role && role !== 'QB' ? (role as RouteRole) : null;
  const special = sel?.kind === 'run' ? sel.carrier : sel?.kind === 'doubleQb' ? sel.qb2 : undefined;

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-pad">
          <h1 className="page-title">Play Maker</h1>
          <p className="page-sub">Draw offensive plays for the game. They are added after the built-in plays; career coaches unlock harder ones as they gain stars.</p>
          <div className="btn-row">
            <Button icon="plus" kind="primary" onClick={() => startPlay()}>
              New play
            </Button>
            <Select value="" onChange={(n) => n && startPlay(n)} options={[{ value: '', label: 'Copy a built-in play…' }, ...BUILT_INS.map((c) => ({ value: c.name, label: c.name }))]} />
            <Button icon="pencil" onClick={() => sel && openPlay(sel, sel.unfinished ? undefined : 0)} disabled={!sel}>
              Step by step
            </Button>
            <Button icon="copy" onClick={duplicate} disabled={!sel}>
              Duplicate
            </Button>
            <Button icon="flip" onClick={() => set(mirrorPlay)} disabled={!sel}>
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
              <div className="empty-text">Start a new play or copy a built-in one: the play wizard walks you through the formation, routes and difficulty.</div>
            </div>
          ) : (
            <div className="pm-list">
              {plays.map((pl) => (
                <button key={pl.id} type="button" className={`pm-card ${pl.id === sel?.id ? 'sel' : ''}`} onClick={() => store.setUi({ playId: pl.id })} onDoubleClick={() => openPlay(pl)}>
                  <PlayDiagram play={pl} />
                  <span className="pm-card-text">
                    <strong>{pl.name || 'New play'}</strong>
                    <span className="muted">
                      {KIND_LABEL[pl.kind]} <Stars n={pl.difficulty} />
                    </span>
                    {pl.unfinished ? <span className="muted">Unfinished, not sent to the game</span> : !ready.includes(pl) && <span className="pm-bad">Has problems, stays out of the game</span>}
                  </span>
                </button>
              ))}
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
                <Button icon={t === null ? 'play' : 'pause'} onClick={() => preview(t === null)}>
                  {t === null ? 'Preview' : 'Stop'}
                </Button>
              </div>
              <p className="hint">
                {routeRole
                  ? `Drawing for ${ROLE_NAME[routeRole]}: click the field to add a point, drag points to move them, right-click a point to remove it. Drag any player to move his starting spot.`
                  : role === 'QB'
                    ? 'Drawing the QB movement after the snap (rollout, bootleg, deeper drop): click the field to add points. With no points he stays in the pocket. He never crosses the line. Drag him to move his starting spot.'
                    : 'Pick a player above or click one on the field to draw his route.'}
              </p>
              <PlayField play={sel} role={role} onRole={setRole} grid={grid} t={t} />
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
                  onChange={(k) => set((pl) => applyKind(pl, k))}
                  options={[
                    { value: 'pass', label: 'Pass' },
                    { value: 'run', label: 'Handoff', tip: 'A run: the QB hands the ball to the runner as he passes him.' },
                    { value: 'doubleQb', label: 'Double QB', tip: 'The QB throws backward to a 2nd QB, who can pass again. In career the second-best passer plays this spot.' },
                  ]}
                />
              </Field>
              {sel.kind !== 'pass' && (
                <Field label={sel.kind === 'run' ? 'Takes the handoff' : 'Second QB'}>
                  <Select
                    value={(special ?? 'Y') as RouteRole}
                    onChange={(r) => set((pl) => void (pl.kind === 'run' ? (pl.carrier = r) : (pl.qb2 = r)))}
                    options={ROUTE_ROLES.map((r) => ({ value: r, label: ROLE_NAME[r] }))}
                  />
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
                {unlock.level <= 1 ? 'Every coach knows it from the start.' : `Coaches learn it at level ${unlock.level} (${unlock.stars}-star coaches).`}{' '}
                {sel.difficulty > 1
                  ? `A receiver with 40 awareness forgets his route on ${Math.round(lostChance(sel.difficulty, 0.4) * 100)}% of snaps, one with 80 on ${Math.round(lostChance(sel.difficulty, 0.8) * 100)}%.`
                  : 'Nobody gets lost on it.'}
              </p>
            </Section>

            {role === 'QB' && (
              <Section title="QB movement">
                <p className="hint">
                  {sel.qbPath?.length
                    ? `He follows these ${sel.qbPath.length} points after the snap while he holds the ball, then throws or hands off as usual. Steering him in the game ends it.`
                    : 'None: he stays in the pocket. Click the field to draw a rollout, bootleg or deeper drop.'}
                </p>
                <div className="btn-row">
                  <Button icon="undo" onClick={() => sel.qbPath?.length && removeQbPoint(sel.id, sel.qbPath.length - 1)} disabled={!sel.qbPath?.length}>
                    Remove last point
                  </Button>
                  <Button icon="trash" onClick={() => set((pl) => void delete pl.qbPath)} disabled={!sel.qbPath?.length}>
                    Clear movement
                  </Button>
                </div>
              </Section>
            )}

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
                  <Button icon="undo" onClick={() => removePoint(sel.id, sel.routes[routeRole].points.length, routeRole, sel.routes[routeRole].points.length - 1)} disabled={sel.routes[routeRole].points.length <= 1}>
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
