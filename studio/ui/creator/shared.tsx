import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { newPlayer } from '../../core/defaults';
import { darken, pixels, uid } from '../../core/images';
import { frameCount, renderFlag, renderFrame, resolveAnim, teamColorsUniform } from '../../core/render';
import { deletePlayers, deleteTeam } from '../../core/roster';
import { store } from '../../core/store';
import type { Coach, Player, Project, Stadium, StudioPlay, Team, Uniform } from '../../core/types';
import { fromBuiltIn, newCustomPlay } from '../../../src/game/customPlays';
import { BUILT_INS, freeName } from '../playField';
import { newCoach } from '../pages/CoachLibrary';
import { Icon } from '../icons';
import { ColorInput, confirmDialog } from '../kit';
import { Sprite, usePlayback } from '../PixelCanvas';

/* ---------- navigation between home, wizards and advanced tools ---------- */

export const TEAM_STEPS = ['Identity', 'Home kit', 'Away kit', 'Alternate kit', 'Stadium', 'Review'];
export const PLAYER_STEPS = ['Identity', 'Body', 'Hair', 'Uniform', 'Accessories', 'Attributes', 'Animations', 'Portrait', 'Review'];
export const COACH_STEPS = ['Identity', 'Look', 'Rating', 'Roles & playbook', 'Personality', 'Specialties', 'Review'];
export const PLAY_STEPS = ['Name & type', 'Formation', 'Routes', 'Difficulty', 'Coaching', 'Review'];

export function defaultStadium(team: Pick<Team, 'name' | 'colors'>): Stadium {
  return {
    name: `${team.name} Field`,
    pattern: 'stripes',
    field: '#2f7d3e',
    field2: '#2a7038',
    lines: '#f4f4f0',
    endzone: team.colors.primary,
    endzoneText: 'name',
    midfieldLogo: true,
    crowd: 'some',
    sky: 'night',
  };
}

export function goHome() {
  store.setUi({ page: 'home', wizard: null });
}

export function openTeam(t: Team, step?: number) {
  store.setUi({ page: 'team-wizard', wizard: { kind: 'team', id: t.id, step: step ?? t.unfinished?.step ?? TEAM_STEPS.length - 1 }, teamId: t.id });
}

export function openPlayer(pl: Player, step?: number) {
  store.setUi({ page: 'player-wizard', wizard: { kind: 'player', id: pl.id, step: step ?? pl.unfinished?.step ?? PLAYER_STEPS.length - 1 }, playerId: pl.id, previewPlayerId: pl.id });
}

export function openCoach(c: Coach, step?: number) {
  store.setUi({ page: 'coach-wizard', wizard: { kind: 'coach', id: c.id, step: step ?? c.unfinished?.step ?? COACH_STEPS.length - 1 }, coachId: c.id });
}

export function openPlay(pl: StudioPlay, step?: number) {
  store.setUi({ page: 'play-wizard', wizard: { kind: 'play', id: pl.id, step: step ?? pl.unfinished?.step ?? PLAY_STEPS.length - 1 }, playId: pl.id });
}

/** Starts a new play in the Play Maker, optionally copied from a built-in play. */
export function startPlay(fromName?: string) {
  const plays = store.state.project.plays;
  const call = fromName ? BUILT_INS.find((c) => c.name === fromName) : undefined;
  const base = call ? fromBuiltIn(call, uid('play_')) : newCustomPlay(uid('play_'));
  const pl: StudioPlay = { ...base, name: call ? freeName(base.name, plays) : '', unfinished: { step: 0 } };
  store.update((d) => void d.plays.push(pl));
  openPlay(pl, 0);
}

/** Starts a new coach in the Coach Library. Coaches belong to no team or career. */
export function startCoach() {
  const c: Coach = { ...newCoach(store.state.project.coaches.length + 1), firstName: '', lastName: '', specialties: [], unfinished: { step: 0 } };
  store.update((d) => void d.coaches.push(c));
  openCoach(c, 0);
}

const wizardItem = (d: Project, w: { kind: 'team' | 'player' | 'coach' | 'play'; id: string }) =>
  w.kind === 'play'
    ? d.plays.find((x) => x.id === w.id)
    : w.kind === 'team' ? d.teams.find((t) => t.id === w.id) : w.kind === 'coach' ? d.coaches.find((c) => c.id === w.id) : d.players.find((pl) => pl.id === w.id);

/** Moves the open wizard to a step; unfinished items remember it so they resume there. */
export function goStep(step: number) {
  const w = store.state.ui.wizard;
  if (!w) return;
  store.setUi({ wizard: { ...w, step } });
  const cur = wizardItem(store.state.project, w);
  if (!cur?.unfinished) return;
  store.mutate((d) => {
    const x = wizardItem(d, w);
    if (x?.unfinished) x.unfinished.step = step;
  });
}

export function startTeam() {
  const id = uid('team_');
  store.update((d) => {
    const t: Team = {
      id,
      name: 'New team',
      shortName: '',
      abbr: 'NEW',
      colors: { primary: '#f47b20', secondary: '#1a1a1a', accent: '#ffffff' },
      logo: null,
      logoShape: 'shield',
      uniformIds: [],
      activeUniformId: null,
      unfinished: { step: 0 },
    };
    t.stadium = defaultStadium(t);
    d.teams.push(t);
  });
  openTeam(store.state.project.teams.find((t) => t.id === id)!, 0);
}

/** Starts a new player in the global pool. Players belong to no team. */
export function startPlayer() {
  const id = uid('pl_');
  store.update((d) => {
    const t = d.templates[0];
    const used = new Set(d.players.map((x) => x.number));
    let n = 1;
    while (used.has(n) && n < 99) n++;
    const pl = newPlayer(d, t, d.players.length, { id, firstName: '', lastName: '', number: n });
    pl.unfinished = { step: 0 };
    d.players.push(pl);
  });
  openPlayer(store.state.project.players.find((x) => x.id === id)!, 0);
}

/** Discards an unfinished item (asks first). Finished teams and players are simply closed. */
export async function cancelWizard(p: Project) {
  const w = store.state.ui.wizard;
  if (!w) return goHome();
  if (w.kind === 'team') {
    const t = p.teams.find((x) => x.id === w.id);
    if (!t?.unfinished) return goHome();
    if (!(await confirmDialog(`Discard "${t.name}"?`, 'This unfinished team and its kits are deleted. To keep it for later, use Finish later instead.', 'Discard team', true))) return;
    store.update((d) => deleteTeam(d, t.id));
    return goHome();
  }
  if (w.kind === 'coach') {
    const c = p.coaches.find((x) => x.id === w.id);
    if (!c?.unfinished) return goHome();
    if (!(await confirmDialog('Discard this coach?', 'The unfinished coach is deleted. To keep it for later, use Finish later instead.', 'Discard coach', true))) return;
    store.update((d) => void (d.coaches = d.coaches.filter((x) => x.id !== c.id)));
    return goHome();
  }
  if (w.kind === 'play') {
    const pl = p.plays.find((x) => x.id === w.id);
    if (!pl?.unfinished) return goHome();
    if (!(await confirmDialog('Discard this play?', 'The unfinished play is deleted. To keep it for later, use Finish later instead.', 'Discard play', true))) return;
    store.update((d) => void (d.plays = d.plays.filter((x) => x.id !== pl.id)));
    return goHome();
  }
  const pl = p.players.find((x) => x.id === w.id);
  if (!pl?.unfinished) return goHome();
  if (!(await confirmDialog(`Discard this player?`, 'The unfinished player is deleted. To keep it for later, use Finish later instead.', 'Discard player', true))) return;
  store.update((d) => deletePlayers(d, [pl.id]));
  goHome();
}

/* ---------- wizard frame ---------- */

export function WizardFrame({
  kind,
  title,
  steps,
  step,
  isUnfinished,
  heading,
  intro,
  controls,
  stage,
  onContinue,
  continueLabel,
  canContinue = true,
  onSkip,
  wide,
}: {
  kind: string;
  title: string;
  steps: string[];
  step: number;
  isUnfinished: boolean;
  heading: string;
  intro: string;
  controls: ReactNode;
  stage: ReactNode;
  onContinue: () => void;
  continueLabel?: string;
  canContinue?: boolean;
  onSkip?: () => void;
  wide?: boolean;
}) {
  const p = store.state.project;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.scrollTo({ top: 0 });
  }, [step]);
  return (
    <div className="cr">
      <header className="cr-top">
        <button type="button" className="cr-x" onClick={() => void cancelWizard(p)} data-tip={isUnfinished ? 'Discard this unfinished item' : 'Close'}>
          <Icon name="close" />
          <span>{isUnfinished ? 'Cancel' : 'Close'}</span>
        </button>
        <div className="cr-title">
          <span className="cr-kind">{kind}</span>
          <span className="cr-name">{title}</span>
        </div>
        <ol className="cr-steps" aria-label="Progress">
          {steps.map((s, i) => (
            <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>
              <button type="button" onClick={() => goStep(i)} aria-current={i === step ? 'step' : undefined}>
                <span className="cr-dot">{i < step ? <Icon name="check" size={11} /> : i + 1}</span>
                <span className="cr-step-label">{s}</span>
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="btn" onClick={() => (store.notify(isUnfinished ? 'Saved for later. Pick it up from the start screen.' : 'Saved', 'good'), goHome())}>
          <Icon name="save" />
          <span>{isUnfinished ? 'Finish later' : 'Done'}</span>
        </button>
      </header>
      <main className={`cr-body ${wide ? 'wide' : ''}`}>
        <section className="cr-panel" ref={panel}>
          <div className="cr-count">
            Step {step + 1} of {steps.length}
          </div>
          <h1 className="cr-h1">{heading}</h1>
          <p className="cr-intro">{intro}</p>
          <div className="cr-controls" key={step}>
            {controls}
          </div>
        </section>
        <section className="cr-stage">{stage}</section>
      </main>
      <footer className="cr-foot">
        <button type="button" className="btn" onClick={() => goStep(step - 1)} disabled={step === 0}>
          <Icon name="left" />
          <span>Back</span>
        </button>
        <span className="grow" />
        {onSkip && (
          <button type="button" className="btn quiet" onClick={onSkip}>
            <span>Skip this step</span>
          </button>
        )}
        <button type="button" className="btn primary big" onClick={onContinue} disabled={!canContinue}>
          <span>{continueLabel ?? 'Continue'}</span>
          <Icon name="right" />
        </button>
      </footer>
    </div>
  );
}

/* ---------- small building blocks ---------- */

export function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="cr-group">
      <div className="cr-group-head">
        <h2>{title}</h2>
        {hint && <span>{hint}</span>}
      </div>
      {children}
    </div>
  );
}

/** Big visual choice cards. */
export function Choices<T extends string>({
  value,
  onChange,
  options,
  cols = 3,
}: {
  value: T | null;
  onChange: (v: T) => void;
  options: { value: T; label: string; sub?: string; art?: ReactNode }[];
  cols?: number;
}) {
  return (
    <div className="cr-choices" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={`cr-choice ${value === o.value ? 'on' : ''}`} onClick={() => onChange(o.value)}>
          {o.art && <span className="cr-choice-art">{o.art}</span>}
          <span className="cr-choice-label">{o.label}</span>
          {o.sub && <span className="cr-choice-sub">{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

/** Colour swatch row with a custom picker at the end. */
export function Swatches({ value, onChange, colors, label }: { value: string | undefined; onChange: (c: string) => void; colors: string[]; label: string }) {
  return (
    <div className="cr-swatch-row">
      <span className="cr-swatch-label">{label}</span>
      <span className="cr-swatches">
        {[...new Set(colors.map((c) => c.toLowerCase()))].map((c) => (
          <button key={c} type="button" className={`cr-sw ${value?.toLowerCase() === c ? 'on' : ''}`} style={{ background: c }} onClick={() => onChange(c)} aria-label={`${label} ${c}`} />
        ))}
        <span className="cr-sw-custom">
          <ColorInput value={value} onChange={onChange} />
        </span>
      </span>
    </div>
  );
}

export function Labeled({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="cr-field">
      <span className="cr-field-label">{label}</span>
      {children}
      {hint && <span className="cr-field-hint">{hint}</span>}
    </label>
  );
}

export function TextBox({ value, onChange, placeholder, maxLength, big }: { value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number; big?: boolean }) {
  return <input className={`cr-input ${big ? 'big' : ''}`} value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} spellCheck={false} />;
}

export function Range({ value, onChange, min, max, left, right }: { value: number; onChange: (v: number) => void; min: number; max: number; left: string; right: string }) {
  return (
    <div className="cr-range">
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="cr-range-ends">
        <span>{left}</span>
        <span>{right}</span>
      </span>
    </div>
  );
}

export function Nudge({ value, onChange, label }: { value: { x: number; y: number }; onChange: (v: { x: number; y: number }) => void; label: string }) {
  const b = (dx: number, dy: number, icon: string, tip: string) => (
    <button type="button" className="ibtn" onClick={() => onChange({ x: value.x + dx, y: value.y + dy })} aria-label={tip} data-tip={tip}>
      <Icon name={icon} />
    </button>
  );
  return (
    <div className="cr-nudge">
      <span className="cr-field-label">{label}</span>
      <span className="cr-nudge-pad">
        {b(0, -1, 'up', 'Up')}
        {b(-1, 0, 'left', 'Left')}
        {b(1, 0, 'right', 'Right')}
        {b(0, 1, 'down', 'Down')}
      </span>
      <span className="cr-nudge-val">
        {value.x}, {value.y}
      </span>
      {(value.x || value.y) !== 0 && (
        <button type="button" className="btn quiet" onClick={() => onChange({ x: 0, y: 0 })}>
          <span>Reset</span>
        </button>
      )}
    </div>
  );
}

/* ---------- previews ---------- */

/** A neutral stand-in model for kit previews. Teams have no players, so kits are always shown on it. */
export function useKitModel(p: Project): Player | null {
  const tpl = p.templates[0];
  return useMemo(() => (tpl ? newPlayer(p, tpl, 1, { firstName: 'Kit', lastName: 'Model', number: 10 }) : null), [tpl?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** One animated sprite of a player. */
export function Figure({ p, player, uniform, anim = 'idle', scale = 6, mirror = false }: { p: Project; player: Player; uniform: Uniform | null; anim?: string; scale?: number; mirror?: boolean }) {
  const template = p.templates.find((t) => t.id === player.templateId) ?? p.templates[0];
  const a = template ? resolveAnim(template, anim, player) : null;
  const n = template ? frameCount(template, anim, player) : 0;
  const i = usePlayback(Math.max(1, n), a?.fps ?? 8, true);
  const img = template && a ? renderFrame(p, { template, anim, frame: i, player, uniform }) : null;
  return <Sprite img={img} scale={scale} className={mirror ? 'mirror' : ''} />;
}

/** The lit turf stage every preview stands on. */
export function Stage({ children, caption, tone = 'turf' }: { children: ReactNode; caption?: ReactNode; tone?: 'turf' | 'night' }) {
  return (
    <div className={`cr-pitch ${tone}`}>
      <div className="cr-pitch-inner">{children}</div>
      {caption && <div className="cr-pitch-cap">{caption}</div>}
    </div>
  );
}

/** Side, front and back view of a kit, plus its flags. */
export function KitTrio({ p, player, uniform, scale = 5 }: { p: Project; player: Player; uniform: Uniform | null; scale?: number }) {
  return (
    <div className="cr-trio">
      <Figure p={p} player={player} uniform={uniform} anim="run" scale={scale} />
      <Figure p={p} player={player} uniform={uniform} anim="run_down" scale={scale} />
      <Figure p={p} player={player} uniform={uniform} anim="run_up" scale={scale} />
      <span className="cr-flags">
        <Sprite img={renderFlag(uniform, 'left')} scale={scale} />
        <Sprite img={renderFlag(uniform, 'right')} scale={scale} />
      </span>
    </div>
  );
}

const SHAPES: Record<string, (c: CanvasRenderingContext2D, s: number) => void> = {
  shield: (c, s) => {
    c.beginPath();
    c.moveTo(s * 0.12, s * 0.1);
    c.lineTo(s * 0.88, s * 0.1);
    c.lineTo(s * 0.88, s * 0.5);
    c.quadraticCurveTo(s * 0.86, s * 0.8, s * 0.5, s * 0.94);
    c.quadraticCurveTo(s * 0.14, s * 0.8, s * 0.12, s * 0.5);
    c.closePath();
  },
  circle: (c, s) => {
    c.beginPath();
    c.arc(s / 2, s / 2, s * 0.42, 0, Math.PI * 2);
  },
  diamond: (c, s) => {
    c.beginPath();
    c.moveTo(s / 2, s * 0.06);
    c.lineTo(s * 0.94, s / 2);
    c.lineTo(s / 2, s * 0.94);
    c.lineTo(s * 0.06, s / 2);
    c.closePath();
  },
  square: (c, s) => {
    c.beginPath();
    c.roundRect(s * 0.1, s * 0.1, s * 0.8, s * 0.8, s * 0.12);
  },
};

/** The team's logo: the imported image, or a badge drawn from the colours and abbreviation. */
export function TeamBadge({ p, team, size = 96, shape }: { p: Project; team: Team; size?: number; shape?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const logo = team.logo ? pixels(p, team.logo) : null;
  const sh = shape ?? team.logoShape ?? 'shield';
  const { primary, secondary } = team.colors;
  const accent = team.colors.accent || secondary;
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = 2;
    cv.width = size * dpr;
    cv.height = size * dpr;
    const c = cv.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, size, size);
    if (logo) {
      const tmp = document.createElement('canvas');
      tmp.width = logo.width;
      tmp.height = logo.height;
      tmp.getContext('2d')!.putImageData(logo, 0, 0);
      c.imageSmoothingEnabled = false;
      const k = Math.min(size / logo.width, size / logo.height);
      c.drawImage(tmp, (size - logo.width * k) / 2, (size - logo.height * k) / 2, logo.width * k, logo.height * k);
      return;
    }
    SHAPES[sh](c, size);
    c.fillStyle = primary;
    c.fill();
    c.lineWidth = size * 0.06;
    c.strokeStyle = secondary;
    c.stroke();
    c.save();
    c.clip();
    c.fillStyle = darken(primary, 0.82);
    c.fillRect(0, size * 0.66, size, size);
    c.fillStyle = accent;
    c.fillRect(0, size * 0.62, size, size * 0.04);
    c.restore();
    const text = (team.abbr || '?').slice(0, 4);
    c.fillStyle = secondary;
    c.font = `800 ${size * (text.length > 3 ? 0.22 : 0.28)}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, size / 2, size * 0.44);
  }, [size, sh, primary, secondary, accent, team.abbr, logo]);
  return <canvas ref={ref} className="cr-badge" style={{ width: size, height: size }} aria-label={`${team.name} logo`} />;
}

/** Code-drawn stadium preview (placeholder art), from the stadium settings. */
export function StadiumView({ team, width = 640 }: { team: Team; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const st = team.stadium ?? defaultStadium(team);
  const logo = team.logo ? pixels(store.state.project, team.logo) : null;
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const W = 240;
    const H = 132;
    cv.width = W;
    cv.height = H;
    const c = cv.getContext('2d')!;
    c.imageSmoothingEnabled = false;
    const sky = { night: ['#0b1020', '#18233d'], dusk: ['#2b1d3d', '#c0603a'], day: ['#5aa9e6', '#b8def5'] }[st.sky];
    const g = c.createLinearGradient(0, 0, 0, 40);
    g.addColorStop(0, sky[0]);
    g.addColorStop(1, sky[1]);
    c.fillStyle = g;
    c.fillRect(0, 0, W, 40);
    // Stands and crowd.
    c.fillStyle = '#262a33';
    c.fillRect(0, 22, W, 18);
    const density = { empty: 0, some: 0.35, packed: 0.85 }[st.crowd];
    const shirt = [team.colors.primary, team.colors.secondary, team.colors.accent || '#ffffff', '#c9c2b0', '#7a8597'];
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let y = 24; y < 39; y += 3)
      for (let x = 1; x < W; x += 2)
        if (rnd() < density) {
          c.fillStyle = shirt[Math.floor(rnd() * shirt.length)];
          c.fillRect(x, y, 1, 2);
        }
    // Lights at night.
    if (st.sky !== 'day')
      for (const x of [20, 120, 220]) {
        c.fillStyle = '#fff6d0';
        c.fillRect(x - 3, 4, 7, 2);
      }
    // Field.
    const top = 40;
    const fh = H - top;
    const ez = 22;
    for (let x = 0; x < W; x++) {
      const band = Math.floor((x - ez) / 20);
      c.fillStyle = st.pattern === 'plain' ? st.field : band % 2 ? st.field2 : st.field;
      c.fillRect(x, top, 1, fh);
    }
    if (st.pattern === 'checks')
      for (let y = top; y < H; y += 12)
        for (let x = ez; x < W - ez; x += 20) {
          if (((x - ez) / 20 + (y - top) / 12) % 2 < 1) continue;
          c.fillStyle = st.field2;
          c.fillRect(x, y, 20, 12);
        }
    // End zones.
    c.fillStyle = st.endzone;
    c.fillRect(0, top, ez, fh);
    c.fillRect(W - ez, top, ez, fh);
    // Lines.
    c.fillStyle = st.lines;
    for (let x = ez; x <= W - ez; x += 20) c.fillRect(x, top, 1, fh);
    c.fillRect(0, top, W, 1);
    c.fillRect(0, H - 1, W, 1);
    // End zone text.
    const label = st.endzoneText === 'name' ? (team.shortName || team.name).toUpperCase() : st.endzoneText === 'abbr' ? team.abbr.toUpperCase() : '';
    if (label) {
      c.fillStyle = team.colors.secondary;
      c.font = 'bold 9px "Segoe UI", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (const [x, r] of [[ez / 2, -Math.PI / 2], [W - ez / 2, Math.PI / 2]] as const) {
        c.save();
        c.translate(x, top + fh / 2);
        c.rotate(r);
        c.fillText(label, 0, 0, fh - 8);
        c.restore();
      }
    }
    // Midfield logo.
    if (st.midfieldLogo && logo) {
      // The team's own logo, fitted into a 26 px square at midfield.
      const k = Math.min(26 / logo.width, 26 / logo.height);
      const tmp = document.createElement('canvas');
      tmp.width = logo.width;
      tmp.height = logo.height;
      tmp.getContext('2d')!.putImageData(logo, 0, 0);
      c.drawImage(tmp, Math.round(W / 2 - (logo.width * k) / 2), Math.round(top + fh / 2 - (logo.height * k) / 2), logo.width * k, logo.height * k);
    } else if (st.midfieldLogo) {
      const cx = W / 2;
      const cy = top + fh / 2;
      c.fillStyle = team.colors.primary;
      c.beginPath();
      c.arc(cx, cy, 11, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = team.colors.secondary;
      c.lineWidth = 2;
      c.stroke();
      c.fillStyle = team.colors.secondary;
      c.font = 'bold 7px "Segoe UI", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(team.abbr.slice(0, 3), cx, cy + 0.5);
    }
  }, [st, team.colors, team.name, team.shortName, team.abbr, logo]);
  return <canvas ref={ref} className="cr-stadium" style={{ width, height: (width * 132) / 240 }} aria-label={`${st.name} preview`} />;
}

/* ---------- kit editing (shared by the three kit steps) ---------- */

const KIT_COLORS = ['#f47b20', '#c8102e', '#ffd23f', '#1f8a3b', '#1f6fd1', '#0d2b4a', '#6b2fa0', '#1a1a1a', '#f4f4f0', '#8a8f98'];

export function KitEditor({ p, u, team }: { p: Project; u: Uniform; team: Team }) {
  const set = (fn: (x: Uniform) => void, merge?: string) => store.update((d) => fn(d.uniforms.find((x) => x.id === u.id)!), merge);
  const c = u.colors;
  const plainJersey = !c.jersey2 || c.jersey2 === c.jersey;
  const plainPants = !c.pants2 || c.pants2 === c.pants;
  return (
    <>
      <Group title="Jersey">
        <Choices
          value={plainJersey ? 'plain' : 'trim'}
          onChange={(v) => set((x) => void (x.colors.jersey2 = v === 'plain' ? x.colors.jersey : team.colors.secondary === x.colors.jersey ? team.colors.primary : team.colors.secondary))}
          cols={2}
          options={[
            { value: 'plain', label: 'Plain', sub: 'One colour' },
            { value: 'trim', label: 'Contrast trim', sub: 'Collar and panels in a second colour' },
          ]}
        />
        <Swatches label="Main colour" value={c.jersey} colors={KIT_COLORS} onChange={(v) => set((x) => void ((x.colors.jersey = v), plainJersey && (x.colors.jersey2 = v)), 'kit-j')} />
        {!plainJersey && <Swatches label="Trim colour" value={c.jersey2} colors={KIT_COLORS} onChange={(v) => set((x) => void (x.colors.jersey2 = v), 'kit-j2')} />}
      </Group>
      <Group title="Number">
        <Choices
          value={u.number.show ? u.number.style : 'none'}
          onChange={(v) => set((x) => void (v === 'none' ? (x.number.show = false) : ((x.number.show = true), (x.number.style = v as Uniform['number']['style']))))}
          cols={4}
          options={[
            { value: 'small', label: 'Classic' },
            { value: 'large', label: 'Big' },
            { value: 'outlined', label: 'Outlined' },
            { value: 'none', label: 'No number' },
          ]}
        />
        {u.number.show && <Swatches label="Number colour" value={c.number} colors={KIT_COLORS} onChange={(v) => set((x) => void (x.colors.number = v), 'kit-n')} />}
        {u.number.show && u.number.style === 'outlined' && <Swatches label="Outline" value={c.numberOutline} colors={KIT_COLORS} onChange={(v) => set((x) => void (x.colors.numberOutline = v), 'kit-no')} />}
      </Group>
      <Group title="Pants">
        <Choices
          value={plainPants ? 'plain' : 'stripe'}
          onChange={(v) => set((x) => void (x.colors.pants2 = v === 'plain' ? x.colors.pants : x.colors.jersey))}
          cols={2}
          options={[
            { value: 'plain', label: 'Plain' },
            { value: 'stripe', label: 'Side stripe' },
          ]}
        />
        <Swatches label="Pants colour" value={c.pants} colors={KIT_COLORS} onChange={(v) => set((x) => void ((x.colors.pants = v), plainPants && (x.colors.pants2 = v)), 'kit-p')} />
        {!plainPants && <Swatches label="Stripe colour" value={c.pants2} colors={KIT_COLORS} onChange={(v) => set((x) => void (x.colors.pants2 = v), 'kit-p2')} />}
      </Group>
      <Group title="Flags" hint="Two flags hang at the hips">
        <Choices
          value={u.flags.style}
          onChange={(v) => set((x) => void (x.flags.style = v))}
          cols={3}
          options={[
            { value: 'solid', label: 'Solid' },
            { value: 'striped', label: 'Striped' },
            { value: 'tipped', label: 'Tipped' },
          ]}
        />
        <Swatches label="Flag colour" value={u.flags.left} colors={KIT_COLORS} onChange={(v) => set((x) => void ((x.flags.left = v), (x.flags.right = v)), 'kit-f')} />
        {u.flags.style !== 'solid' && <Swatches label="Second colour" value={u.flags.secondary} colors={KIT_COLORS} onChange={(v) => set((x) => void (x.flags.secondary = v), 'kit-f2')} />}
      </Group>
      <Group title="Shoes and details">
        <Swatches label="Shoes" value={c.shoes} colors={KIT_COLORS} onChange={(v) => set((x) => void (x.colors.shoes = v), 'kit-s')} />
        <Swatches label="Socks" value={c.socks} colors={KIT_COLORS} onChange={(v) => set((x) => void (x.colors.socks = v), 'kit-so')} />
        <Swatches label="Gloves and bands" value={c.accessory} colors={KIT_COLORS} onChange={(v) => set((x) => void (x.colors.accessory = v), 'kit-a')} />
      </Group>
      <button
        type="button"
        className="btn quiet"
        onClick={() => {
          const base = teamColorsUniform(team);
          set((x) => void ((x.colors = { ...base.colors }), (x.flags = { ...base.flags }), (x.number = { ...base.number })));
        }}
      >
        <Icon name="history" />
        <span>Reset to team colours</span>
      </button>
      {void p}
    </>
  );
}

/** The team's kit of a kind, if it has one. */
export function teamKit(p: Project, team: Team, kind: Uniform['kind']): Uniform | null {
  return team.uniformIds.map((id) => p.uniforms.find((u) => u.id === id)).find((u) => u?.kind === kind) ?? null;
}
