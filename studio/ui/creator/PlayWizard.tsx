import { useState, type ReactNode } from 'react';
import { store } from '../../core/store';
import type { StudioPlay } from '../../core/types';
import { ALL_ROLES, checkCustomPlay, DRAW, fromBuiltIn, lostChance, ROUTE_ROLES, standardFormation, type RouteEnd, type RouteRole } from '../../../src/game/customPlays';
import { playKind, type PlayKind } from '../../../src/game/sim/playbook';
import type { OffenseRole } from '../../../src/game/sim/types';
import { useCurrent } from '../common';
import { sendPlaysToGame } from '../coachExport';
import { Icon } from '../icons';
import {
  applyKind,
  BUILT_INS,
  DIFFICULTY_NAMES,
  END_LABEL,
  KIND_LABEL,
  mirrorPlay,
  PlayDiagram,
  PlayField,
  removePoint,
  removeQbPoint,
  ROLE_COLOR,
  ROLE_NAME,
  Stars,
  unlockInfo,
  updatePlay,
  usePreview,
} from '../playField';
import { Choices, goHome, goStep, Group, Labeled, PLAY_STEPS, Range, Stage, TextBox, WizardFrame } from './shared';

const KIND_SUB: Record<PlayKind, string> = {
  pass: 'The QB throws to a receiver.',
  run: 'The QB hands the ball to a runner as he passes.',
  doubleQb: 'The QB throws backward to a 2nd QB, who can pass again.',
};
const END_SUB: Record<RouteEnd, string> = {
  continue: 'Runs on past the end of the line.',
  sit: 'Stops at the end and waits for the ball.',
  screen: 'Stands between a defender and the ball carrier.',
};

const RoleDot = ({ r }: { r: OffenseRole }) => <span className="pw-dot" style={{ background: ROLE_COLOR[r] }} aria-hidden />;

/** Step-by-step play creation, like the player, team and coach wizards. */
export function PlayWizard() {
  const { p, ui } = useCurrent();
  const [role, setRole] = useState<OffenseRole | null>('X');
  const [t, preview] = usePreview();
  const play = p.plays.find((x) => x.id === ui.wizard?.id) ?? null;
  if (!play || !ui.wizard) return null;
  const step = Math.min(ui.wizard.step, PLAY_STEPS.length - 1);
  const set = (fn: (pl: StudioPlay) => void, merge?: string) => updatePlay(play.id, fn, merge ? `${merge}-${play.id}` : undefined);
  const next = () => goStep(step + 1);
  const name = play.name.trim() || 'New play';
  const issues = checkCustomPlay(play, p.plays);
  const errors = issues.filter((i) => i.level === 'error');
  const nameError = errors.find((i) => /name|called|built-in/i.test(i.text));
  const special = play.kind === 'run' ? play.carrier : play.kind === 'doubleQb' ? play.qb2 : undefined;
  const drawRole: OffenseRole = role ?? 'X';
  const routeRole: RouteRole = role && role !== 'QB' ? (role as RouteRole) : 'X';
  const unlock = unlockInfo(play, p.plays);

  const save = () => {
    set((pl) => {
      delete pl.unfinished;
      if (!pl.name.trim()) pl.name = 'NEW PLAY';
    });
    store.notify(`${name} saved`, 'good');
    goHome();
  };

  const common = { kind: play.unfinished ? 'New play' : 'Edit play', title: name, steps: PLAY_STEPS, step, isUnfinished: !!play.unfinished };
  const stage = (mode: 'view' | 'formation' | 'routes', extra?: ReactNode) => (
    <Stage
      tone="night"
      caption={
        <>
          {name}
          <span className="cr-cap-sub">
            {KIND_LABEL[play.kind]} <Stars n={play.difficulty} />
          </span>
        </>
      }
    >
      <div className="pw-stage">
        <PlayField play={play} role={mode === 'view' ? null : role} onRole={setRole} t={t} mode={mode} />
        {extra}
      </div>
    </Stage>
  );
  const problems = (only?: RegExp) => {
    const list = only ? issues.filter((i) => only.test(i.text)) : issues;
    return list.length ? (
      <ul className="pm-issues">
        {list.map((i) => (
          <li key={i.text} className={i.level}>
            {i.text}
          </li>
        ))}
      </ul>
    ) : null;
  };
  const previewButton = (
    <button type="button" className="btn" onClick={() => preview(t === null)}>
      <Icon name={t === null ? 'play' : 'pause'} />
      <span>{t === null ? 'Preview the play' : 'Stop'}</span>
    </button>
  );

  switch (step) {
    case 0:
      return (
        <WizardFrame
          {...common}
          heading="What kind of play?"
          intro="Name the play and pick its type. You can start from one of the game's own plays and change it."
          canContinue={!!play.name.trim() && !nameError}
          onContinue={next}
          controls={
            <>
              <Group title="Name" hint={`Shown in the game's play menu, up to ${DRAW.nameMax} letters`}>
                <TextBox big value={play.name} placeholder="SPIDER Y" maxLength={DRAW.nameMax} onChange={(v) => set((pl) => void (pl.name = v.toUpperCase()), 'pw-name')} />
                {nameError && <span className="cr-field-hint pw-bad">{nameError.text}</span>}
              </Group>
              <Group title="Type">
                <Choices
                  cols={3}
                  value={play.kind}
                  onChange={(v) => set((pl) => applyKind(pl, v))}
                  options={(['pass', 'run', 'doubleQb'] as PlayKind[]).map((k) => ({ value: k, label: KIND_LABEL[k], sub: KIND_SUB[k] }))}
                />
              </Group>
              {play.kind !== 'pass' && (
                <Group title={play.kind === 'run' ? 'Who takes the handoff?' : 'Who is the 2nd QB?'} hint={play.kind === 'doubleQb' ? 'In career your second-best passer plays this spot' : undefined}>
                  <Choices
                    cols={4}
                    value={special ?? null}
                    onChange={(r) => set((pl) => void (pl.kind === 'run' ? (pl.carrier = r) : (pl.qb2 = r)))}
                    options={ROUTE_ROLES.map((r) => ({ value: r, label: r, sub: ROLE_NAME[r], art: <RoleDot r={r} /> }))}
                  />
                </Group>
              )}
              <Group title="Start from" hint="Optional: copies the formation and routes">
                <Choices
                  cols={2}
                  value={null}
                  onChange={(n) =>
                    set((pl) => {
                      const src = fromBuiltIn(BUILT_INS.find((c) => c.name === n)!, pl.id);
                      Object.assign(pl, { ...src, id: pl.id, name: pl.name, difficulty: pl.difficulty });
                      if (!src.carrier) delete pl.carrier;
                      if (!src.qb2) delete pl.qb2;
                    })
                  }
                  options={BUILT_INS.filter((c) => playKind(c) === play.kind).map((c) => ({ value: c.name, label: c.name }))}
                />
              </Group>
            </>
          }
          stage={stage('view')}
        />
      );

    case 1:
      return (
        <WizardFrame
          {...common}
          heading="Line them up"
          intro="Drag the players on the field to where they stand before the snap. The blue line is the line of scrimmage; the offense attacks to the right."
          onContinue={next}
          canContinue={!errors.some((i) => /start/.test(i.text))}
          controls={
            <>
              <Group title="Players">
                <div className="pw-roles">
                  {ALL_ROLES.map((r) => (
                    <span key={r} className="pw-role">
                      <RoleDot r={r} />
                      <strong>{r}</strong> {ROLE_NAME[r]}
                      {special === r && <em>{play.kind === 'run' ? 'runner' : '2nd QB'}</em>}
                    </span>
                  ))}
                </div>
              </Group>
              <Group title="Quick changes">
                <div className="btn-row">
                  <button type="button" className="btn" onClick={() => set((pl) => mirrorPlay(pl))}>
                    <Icon name="flip" />
                    <span>Mirror top and bottom</span>
                  </button>
                  <button type="button" className="btn" onClick={() => set((pl) => void (pl.formation = standardFormation()))}>
                    <Icon name="undo" />
                    <span>Standard formation</span>
                  </button>
                </div>
              </Group>
              {problems(/start|line|QB lines/)}
            </>
          }
          stage={stage('formation')}
        />
      );

    case 2:
      return (
        <WizardFrame
          {...common}
          heading="Draw the routes"
          intro="Pick a player, then click the field to add points to his path. Drag a point to move it; right-click it to remove it. The QB can move too: draw a rollout or bootleg, or leave him in the pocket."
          onContinue={next}
          canContinue={errors.length === 0}
          controls={
            <>
              <Group title="Player">
                <Choices
                  cols={5}
                  value={drawRole}
                  onChange={setRole}
                  options={ALL_ROLES.map((r) => ({ value: r, label: r, sub: r === 'QB' ? 'Movement' : r === special ? (play.kind === 'run' ? 'Runner' : '2nd QB') : ROLE_NAME[r], art: <RoleDot r={r} /> }))}
                />
              </Group>
              {drawRole === 'QB' ? (
                <Group title="QB movement" hint="Optional">
                  <p className="cr-intro">
                    {play.qbPath?.length
                      ? `He follows these ${play.qbPath.length} points after the snap while he holds the ball. He never crosses the line, and steering him in the game ends it.`
                      : 'None yet: he stays in the pocket. Click the field to draw a rollout, bootleg or deeper drop.'}
                  </p>
                </Group>
              ) : play.kind === 'run' && play.carrier === routeRole ? (
                <Group title="Handoff" hint="The amber ring around the QB is where he can flick the ball">
                  <Labeled label="Handoff can happen from">
                    <select className="inp" value={String(play.routes[routeRole].meshAt ?? 0)} onChange={(e) => set((pl) => void (pl.routes[routeRole].meshAt = Number(e.target.value)))}>
                      {play.routes[routeRole].points.map((_, i) => (
                        <option key={i} value={i}>
                          {i === 0 ? 'The start of his path' : `Point ${i} of his path`}
                        </option>
                      ))}
                    </select>
                  </Labeled>
                </Group>
              ) : (
                <Group title="At the end of the route">
                  <Choices
                    cols={3}
                    value={play.routes[routeRole].after}
                    onChange={(v) => set((pl) => void (pl.routes[routeRole].after = v))}
                    options={(['continue', 'sit', 'screen'] as RouteEnd[]).map((v) => ({ value: v, label: END_LABEL[v], sub: END_SUB[v] }))}
                  />
                </Group>
              )}
              <Group title="Edit">
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => (drawRole === 'QB' ? play.qbPath?.length && removeQbPoint(play.id, play.qbPath.length - 1) : removePoint(play.id, play.routes[routeRole].points.length, routeRole, play.routes[routeRole].points.length - 1))}
                    disabled={drawRole === 'QB' ? !play.qbPath?.length : play.routes[routeRole].points.length <= 1}
                  >
                    <Icon name="undo" />
                    <span>Remove last point</span>
                  </button>
                  <button type="button" className="btn" onClick={() => set((pl) => void (drawRole === 'QB' ? delete pl.qbPath : (pl.routes[routeRole] = { points: [[4, 0]], after: 'sit' })))}>
                    <Icon name="trash" />
                    <span>Start over</span>
                  </button>
                  {previewButton}
                </div>
              </Group>
              {problems()}
            </>
          }
          stage={stage('routes')}
        />
      );

    case 3:
      return (
        <WizardFrame
          {...common}
          heading="How hard is it?"
          intro="Harder plays unlock later in career: a coach learns them as he gains levels and stars. On hard plays, receivers with low awareness sometimes forget their route."
          onContinue={next}
          controls={
            <>
              <Group title="Difficulty">
                <Choices
                  cols={1}
                  value={String(play.difficulty)}
                  onChange={(v) => set((pl) => void (pl.difficulty = Number(v)))}
                  options={[1, 2, 3, 4, 5].map((n) => ({
                    value: String(n),
                    label: `${'★'.repeat(n)} ${DIFFICULTY_NAMES[n - 1]}`,
                    sub: n === 1 ? 'Every coach knows it. Nobody gets lost.' : `${n}-star coaches. A 40-awareness receiver gets lost on ${Math.round(lostChance(n, 0.4) * 100)}% of snaps.`,
                  }))}
                />
              </Group>
              <p className="cr-intro">{unlock.level <= 1 ? 'Coaches know this play from the start.' : `Coaches learn this play at level ${unlock.level} (${unlock.stars}-star coaches).`}</p>
            </>
          }
          stage={stage('view')}
        />
      );

    case 4:
      return (
        <WizardFrame
          {...common}
          heading="When should the coach call it?"
          intro="Your OC picks plays by what the defense is doing and the down and distance. Tell him what this play is good at."
          onContinue={next}
          controls={
            <>
              <Group title="Against the defense">
                <Labeled label="Man coverage">
                  <Range value={Math.round(play.vsMan * 100)} min={0} max={100} left="Weak" right="Strong" onChange={(v) => set((pl) => void (pl.vsMan = v / 100), 'pw-man')} />
                </Labeled>
                <Labeled label="Zone coverage">
                  <Range value={Math.round(play.vsZone * 100)} min={0} max={100} left="Weak" right="Strong" onChange={(v) => set((pl) => void (pl.vsZone = v / 100), 'pw-zone')} />
                </Labeled>
              </Group>
              {play.kind === 'pass' ? (
                <Group title="How far downfield">
                  <Choices
                    cols={3}
                    value={play.depth}
                    onChange={(v) => set((pl) => void (pl.depth = v))}
                    options={[
                      { value: 'short', label: 'Short', sub: 'Quick, safe throws' },
                      { value: 'medium', label: 'Medium', sub: 'In between' },
                      { value: 'deep', label: 'Deep', sub: 'Needs speed and a strong arm' },
                    ]}
                  />
                </Group>
              ) : (
                <>
                  {play.kind === 'run' && (
                    <Group title="The runner needs">
                      <Choices
                        cols={2}
                        value={play.needs}
                        onChange={(v) => set((pl) => void (pl.needs = v))}
                        options={[
                          { value: 'speed', label: 'Speed', sub: 'To get to the edge' },
                          { value: 'agility', label: 'Agility', sub: 'To cut through the middle' },
                        ]}
                      />
                    </Group>
                  )}
                  <Group title="Down and distance">
                    <Labeled label="Short yardage">
                      <Range value={Math.round(play.short * 100)} min={0} max={100} left="Avoid" right="Great" onChange={(v) => set((pl) => void (pl.short = v / 100), 'pw-short')} />
                    </Labeled>
                    <Labeled label="Long yardage">
                      <Range value={Math.round(play.long * 100)} min={0} max={100} left="Avoid" right="Great" onChange={(v) => set((pl) => void (pl.long = v / 100), 'pw-long')} />
                    </Labeled>
                  </Group>
                </>
              )}
              <Group title="Notes" hint="Optional">
                <textarea className="input" rows={3} value={play.notes ?? ''} placeholder="How the play works" onChange={(e) => set((pl) => void (pl.notes = e.target.value), 'pw-notes')} />
              </Group>
            </>
          }
          stage={stage('view')}
        />
      );

    default:
      return (
        <WizardFrame
          {...common}
          heading="Review"
          intro="Check the play. Save it, or save and send every finished play to the game straight away."
          continueLabel="Save play"
          canContinue={errors.length === 0}
          onContinue={save}
          controls={
            <>
              <div className="cr-review">
                <ReviewCard title="Name and type" step={0}>
                  <strong>{name}</strong>
                  <span className="cr-muted">
                    {KIND_LABEL[play.kind]}
                    {special && ` · ${play.kind === 'run' ? 'runner' : '2nd QB'} ${special}`}
                  </span>
                </ReviewCard>
                <ReviewCard title="Formation and routes" step={2}>
                  <PlayDiagram play={play} className="pw-rv-diagram" />
                </ReviewCard>
                <ReviewCard title="Difficulty" step={3}>
                  <Stars n={play.difficulty} />
                  <span className="cr-muted">{unlock.level <= 1 ? 'Known from the start' : `Unlocks at coach level ${unlock.level}`}</span>
                </ReviewCard>
                <ReviewCard title="Coaching" step={4}>
                  <span className="cr-muted">
                    Man {Math.round(play.vsMan * 100)} · Zone {Math.round(play.vsZone * 100)}
                  </span>
                  <span className="cr-muted">{play.kind === 'pass' ? `${play.depth[0].toUpperCase()}${play.depth.slice(1)} pass` : `Short ${Math.round(play.short * 100)} · Long ${Math.round(play.long * 100)}`}</span>
                </ReviewCard>
              </div>
              {problems()}
              <button
                type="button"
                className="btn"
                disabled={errors.length > 0}
                onClick={async () => {
                  set((pl) => void delete pl.unfinished);
                  if (await sendPlaysToGame()) goHome();
                }}
                data-tip="Saves this play and writes the play library so the game can use it"
              >
                <Icon name="export" />
                <span>Save and send to game</span>
              </button>
              <button type="button" className="btn" onClick={() => store.setUi({ page: 'plays', playId: play.id, wizard: null })}>
                <Icon name="settings" />
                <span>Advanced editing</span>
              </button>
            </>
          }
          stage={stage('view', previewButton)}
        />
      );
  }
}

function ReviewCard({ title, step, children }: { title: string; step: number; children: ReactNode }) {
  return (
    <section className="cr-rv">
      <header>
        <h2>{title}</h2>
        <button type="button" className="btn quiet" onClick={() => goStep(step)}>
          <Icon name="pencil" />
          <span>Edit</span>
        </button>
      </header>
      <div className="cw-rv-body">{children}</div>
    </section>
  );
}
