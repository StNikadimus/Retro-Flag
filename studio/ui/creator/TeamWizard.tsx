import { addImage, readPng, uid } from '../../core/images';
import { teamColorsUniform } from '../../core/render';
import { store } from '../../core/store';
import type { LogoShape, Stadium, Team, Uniform } from '../../core/types';
import { useCurrent } from '../common';
import { Icon } from '../icons';
import { confirmDialog, FilePick } from '../kit';
import {
  Choices,
  defaultStadium,
  Figure,
  goHome,
  goStep,
  Group,
  KitEditor,
  KitTrio,
  Labeled,
  Stage,
  StadiumView,
  Swatches,
  TEAM_STEPS,
  TeamBadge,
  teamKit,
  TextBox,
  useKitModel,
  WizardFrame,
} from './shared';

const TEAM_COLORS = ['#f47b20', '#c8102e', '#ffd23f', '#1f8a3b', '#0f5c3a', '#1f6fd1', '#0d2b4a', '#6b2fa0', '#1a1a1a', '#f4f4f0'];
const SHAPES: { value: LogoShape; label: string }[] = [
  { value: 'shield', label: 'Shield' },
  { value: 'circle', label: 'Round' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'square', label: 'Block' },
];

export function TeamWizard() {
  const { p, ui } = useCurrent();
  const team = p.teams.find((t) => t.id === ui.wizard?.id) ?? null;
  const model = useKitModel(p);
  if (!team || !ui.wizard) return null;
  const step = Math.min(ui.wizard.step, TEAM_STEPS.length - 1);
  const set = (fn: (t: Team) => void, merge?: string) => store.update((d) => fn(d.teams.find((x) => x.id === team.id)!), merge ? `${merge}-${team.id}` : undefined);
  const setSt = (fn: (s: Stadium) => void, merge?: string) => set((t) => fn((t.stadium ??= defaultStadium(t))), merge);
  const home = teamKit(p, team, 'home');
  const away = teamKit(p, team, 'away');
  const alt = teamKit(p, team, 'alternate');
  const st = team.stadium ?? defaultStadium(team);
  const next = () => goStep(step + 1);

  /** Adds a kit of a kind to the team. */
  const addKit = (kind: Uniform['kind'], from: 'team' | 'copy' | 'swap' | 'white') => {
    const id = uid('uni_');
    store.update((d) => {
      const t = d.teams.find((x) => x.id === team.id)!;
      const base = teamColorsUniform(t);
      const h = d.uniforms.find((u) => t.uniformIds.includes(u.id) && u.kind === 'home');
      let u: Uniform = { ...base, id, kind, name: `${t.name} ${kind === 'alternate' ? 'alternate' : kind}` };
      if (from === 'copy' && h) u = { ...structuredClone(h), id, kind, name: u.name };
      if (from === 'swap') {
        const { primary, secondary } = t.colors;
        u.colors = { ...u.colors, jersey: secondary, jersey2: secondary, pants: primary, pants2: primary, number: primary };
        u.flags = { ...u.flags, left: primary, right: primary };
      }
      if (from === 'white') {
        u.colors = { ...u.colors, jersey: '#f4f4f0', jersey2: '#f4f4f0', number: t.colors.primary, pants: t.colors.secondary, pants2: t.colors.secondary };
      }
      d.uniforms.push(u);
      t.uniformIds.push(id);
      if (!t.activeUniformId) t.activeUniformId = id;
    });
  };

  const removeKit = async (u: Uniform) => {
    if (!(await confirmDialog(`Remove the ${u.kind} kit?`, 'You can undo this.', 'Remove kit', true))) return;
    store.update((d) => {
      d.uniforms = d.uniforms.filter((x) => x.id !== u.id);
      const t = d.teams.find((x) => x.id === team.id)!;
      t.uniformIds = t.uniformIds.filter((x) => x !== u.id);
      if (t.activeUniformId === u.id) t.activeUniformId = t.uniformIds[0] ?? null;
      for (const pl of d.players) if (pl.appearance.uniformId === u.id) pl.appearance.uniformId = null;
    });
  };

  const save = () => {
    store.update((d) => {
      const t = d.teams.find((x) => x.id === team.id)!;
      delete t.unfinished;
      if (!t.uniformIds.length) {
        const u = { ...teamColorsUniform(t), id: uid('uni_'), name: `${t.name} home`, kind: 'home' as const };
        d.uniforms.push(u);
        t.uniformIds = [u.id];
      }
      t.activeUniformId ??= t.uniformIds[0];
    });
    store.notify(`${team.name} saved`, 'good');
    goHome();
  };

  const common = { kind: team.unfinished ? 'New team' : 'Edit team', title: team.name || 'New team', steps: TEAM_STEPS, step, isUnfinished: !!team.unfinished };
  const kitStage = (u: Uniform | null, label: string) =>
    model && (
      <Stage caption={<>{label}<span className="cr-cap-sub">Side, front and back</span></>}>
        <KitTrio p={p} player={model} uniform={u} scale={7} />
      </Stage>
    );

  const kitStep = (u: Uniform | null, kind: 'home' | 'away' | 'alternate', heading: string, intro: string, optional = false) => (
    <WizardFrame
      {...common}
      heading={heading}
      intro={intro}
      onContinue={next}
      onSkip={optional && !u ? next : undefined}
      controls={
        u ? (
          <>
            <KitEditor p={p} u={u} team={team} />
            {kind !== 'home' && (
              <button type="button" className="btn quiet danger-text" onClick={() => void removeKit(u)}>
                <Icon name="trash" />
                <span>Remove this kit</span>
              </button>
            )}
          </>
        ) : (
          <Group title="Start from">
            <Choices
              value={null}
              onChange={(v) => addKit(kind, v)}
              cols={2}
              options={[
                ...(home ? [{ value: 'copy' as const, label: 'Copy the home kit', sub: 'Then change what you like', art: model && <Figure p={p} player={model} uniform={home} anim="run_down" scale={4} /> }] : []),
                { value: 'swap' as const, label: 'Swap the colours', sub: 'Secondary colour shirt', art: model && <Figure p={p} player={model} uniform={{ ...teamColorsUniform(team), colors: { ...teamColorsUniform(team).colors, jersey: team.colors.secondary, jersey2: team.colors.secondary, pants: team.colors.primary, number: team.colors.primary } }} anim="run_down" scale={4} /> },
                { value: 'white' as const, label: 'Classic white', sub: 'White shirt, team trim', art: model && <Figure p={p} player={model} uniform={{ ...teamColorsUniform(team), colors: { ...teamColorsUniform(team).colors, jersey: '#f4f4f0', jersey2: '#f4f4f0', number: team.colors.primary } }} anim="run_down" scale={4} /> },
                { value: 'team' as const, label: 'Team colours', sub: 'Primary shirt, secondary details', art: model && <Figure p={p} player={model} uniform={teamColorsUniform(team)} anim="run_down" scale={4} /> },
              ]}
            />
          </Group>
        )
      }
      stage={kitStage(u ?? home ?? teamColorsUniform(team), u ? u.name : 'Pick a starting point')}
    />
  );

  switch (step) {
    case 0:
      return (
        <WizardFrame
          {...common}
          heading="Team identity"
          intro="Name your team and pick its colours. Everything else (kits, end zones, crowd) starts from these."
          canContinue={team.name.trim().length > 0 && team.abbr.trim().length > 0}
          onContinue={() => {
            if (!home) addKit('home', 'team');
            next();
          }}
          controls={
            <>
              <Group title="Name">
                <Labeled label="Team name">
                  <TextBox big value={team.name} onChange={(v) =>
                      set((t) => {
                        // The stadium name follows the team name until it is changed by hand.
                        if (t.stadium && t.stadium.name === `${t.name} Field`) t.stadium.name = `${v} Field`;
                        t.name = v;
                      }, 'tname')
                    } placeholder="Domžale Tigers" />
                </Labeled>
                <div className="cr-row2">
                  <Labeled label="Short name" hint="Shown on scoreboards">
                    <TextBox value={team.shortName ?? ''} onChange={(v) => set((t) => void (t.shortName = v), 'tshort')} placeholder="Tigers" maxLength={14} />
                  </Labeled>
                  <Labeled label="Abbreviation" hint="2 to 4 letters">
                    <TextBox value={team.abbr} onChange={(v) => set((t) => void (t.abbr = v.toUpperCase().slice(0, 4)), 'tabbr')} placeholder="DOM" maxLength={4} />
                  </Labeled>
                </div>
              </Group>
              <Group title="Colours">
                <Swatches label="Primary" value={team.colors.primary} colors={TEAM_COLORS} onChange={(v) =>
                    set((t) => {
                      if (t.stadium && t.stadium.endzone === t.colors.primary) t.stadium.endzone = v;
                      t.colors.primary = v;
                    }, 'tc1')
                  } />
                <Swatches label="Secondary" value={team.colors.secondary} colors={TEAM_COLORS} onChange={(v) => set((t) => void (t.colors.secondary = v), 'tc2')} />
                <Swatches label="Accent" value={team.colors.accent} colors={TEAM_COLORS} onChange={(v) => set((t) => void (t.colors.accent = v), 'tc3')} />
              </Group>
              <Group title="Logo" hint="Import your own, or use a badge">
                <Choices value={team.logo ? null : (team.logoShape ?? 'shield')} onChange={(v) => set((t) => void ((t.logoShape = v), (t.logo = null)))} cols={4} options={SHAPES.map((s) => ({ ...s, art: <TeamBadge p={p} team={{ ...team, logo: null }} shape={s.value} size={44} /> }))} />
                <div className="cr-inline">
                  <FilePick
                    accept="image/png"
                    onFiles={async (f) => {
                      const img = await readPng(f[0]);
                      store.update((d) => void (d.teams.find((x) => x.id === team.id)!.logo = addImage(d, img)));
                    }}
                  >
                    Import logo PNG
                  </FilePick>
                  {team.logo && (
                    <button type="button" className="btn quiet" onClick={() => set((t) => void (t.logo = null))}>
                      <span>Use a badge instead</span>
                    </button>
                  )}
                </div>
              </Group>
            </>
          }
          stage={
            <Stage tone="night">
              <div className="cr-lockup">
                <TeamBadge p={p} team={team} size={176} />
                <div className="cr-lockup-name">{team.name || 'New team'}</div>
                <div className="cr-lockup-meta">
                  <span className="cr-chip" style={{ background: team.colors.primary, color: team.colors.secondary }}>
                    {team.abbr || '???'}
                  </span>
                  {team.shortName}
                </div>
                <div className="cr-lockup-bar">
                  <i style={{ background: team.colors.primary }} />
                  <i style={{ background: team.colors.secondary }} />
                  <i style={{ background: team.colors.accent || team.colors.secondary }} />
                </div>
              </div>
            </Stage>
          }
        />
      );
    case 1:
      return kitStep(home, 'home', 'Home kit', 'The kit your team wears at home. Pick a design, then the colours. The preview updates as you go.');
    case 2:
      return kitStep(away, 'away', 'Away kit', 'A second kit for away games. Start from your home kit or a fresh look; every setting stays separate from the home kit.');
    case 3:
      return kitStep(alt, 'alternate', 'Alternate kit', 'An optional third kit for special games. Skip this if you do not need one.', true);
    case 4:
      return (
        <WizardFrame
          {...common}
          heading="Home stadium"
          intro="Where your team plays. This is a preview with stand-in art; the settings are saved with the team for the game to use later."
          onContinue={next}
          wide
          controls={
            <>
              <Labeled label="Stadium name">
                <TextBox value={st.name} onChange={(v) => setSt((s) => void (s.name = v), 'stname')} />
              </Labeled>
              <Group title="Field">
                <Choices
                  value={st.pattern}
                  onChange={(v) => setSt((s) => void (s.pattern = v))}
                  options={[
                    { value: 'stripes', label: 'Stripes' },
                    { value: 'checks', label: 'Checks' },
                    { value: 'plain', label: 'Plain' },
                  ]}
                />
                <Swatches label="Grass" value={st.field} colors={['#2f7d3e', '#3a8f45', '#25663a', '#4a8a3a', '#2b5e7a']} onChange={(v) => setSt((s) => void (s.field = v), 'stf')} />
                {st.pattern !== 'plain' && <Swatches label="Second shade" value={st.field2} colors={['#2a7038', '#347f3e', '#1f5932', '#3f7a31', '#244f68']} onChange={(v) => setSt((s) => void (s.field2 = v), 'stf2')} />}
                <Swatches label="Lines" value={st.lines} colors={['#f4f4f0', '#ffd23f', team.colors.secondary]} onChange={(v) => setSt((s) => void (s.lines = v), 'stl')} />
              </Group>
              <Group title="End zones and branding">
                <Swatches label="End zone" value={st.endzone} colors={[team.colors.primary, team.colors.secondary, team.colors.accent || '#ffffff', '#1a1a1a']} onChange={(v) => setSt((s) => void (s.endzone = v), 'ste')} />
                <Choices
                  value={st.endzoneText}
                  onChange={(v) => setSt((s) => void (s.endzoneText = v))}
                  options={[
                    { value: 'name', label: 'Team name' },
                    { value: 'abbr', label: 'Abbreviation' },
                    { value: 'none', label: 'Nothing' },
                  ]}
                />
                <Choices
                  value={st.midfieldLogo ? 'yes' : 'no'}
                  onChange={(v) => setSt((s) => void (s.midfieldLogo = v === 'yes'))}
                  cols={2}
                  options={[
                    { value: 'yes', label: 'Logo at midfield' },
                    { value: 'no', label: 'Clean midfield' },
                  ]}
                />
              </Group>
              <Group title="Atmosphere">
                <Choices
                  value={st.crowd}
                  onChange={(v) => setSt((s) => void (s.crowd = v))}
                  options={[
                    { value: 'empty', label: 'Empty stands' },
                    { value: 'some', label: 'Good crowd' },
                    { value: 'packed', label: 'Sold out' },
                  ]}
                />
                <Choices
                  value={st.sky}
                  onChange={(v) => setSt((s) => void (s.sky = v))}
                  options={[
                    { value: 'day', label: 'Day game' },
                    { value: 'dusk', label: 'Dusk' },
                    { value: 'night', label: 'Under the lights' },
                  ]}
                />
              </Group>
            </>
          }
          stage={
            <div className="cr-stadium-wrap">
              <StadiumView team={team} width={720} />
              <div className="cr-pitch-cap">
                {st.name}
                <span className="cr-cap-sub">Stand-in preview</span>
              </div>
            </div>
          }
        />
      );
    default:
      return (
        <WizardFrame
          {...common}
          heading="Review your team"
          intro="Everything in one place. Change any part with its Edit button, then save. A team is its identity, kits and stadium; players are made separately and join teams later through rosters."
          continueLabel={team.unfinished ? 'Save team' : 'Done'}
          onContinue={save}
          wide
          controls={
            <>
              <div className="cr-review">
                <ReviewCard title="Identity" step={0}>
                  <div className="cr-rv-identity">
                    <TeamBadge p={p} team={team} size={64} />
                    <div>
                      <strong>{team.name}</strong>
                      <span>
                        {team.abbr}
                        {team.shortName ? `, ${team.shortName}` : ''}
                      </span>
                    </div>
                  </div>
                </ReviewCard>
                {(
                  [
                    [home, 'Home kit', 1],
                    [away, 'Away kit', 2],
                    [alt, 'Alternate kit', 3],
                  ] as const
                ).map(([u, label, s]) => (
                  <ReviewCard key={label} title={label} step={s}>
                    {u && model ? (
                      <div className="cr-rv-kit">
                        <Figure p={p} player={model} uniform={u} anim="run_down" scale={3} />
                        <Figure p={p} player={model} uniform={u} anim="run" scale={3} />
                        <label className="cr-active">
                          <input type="radio" name="active-kit" checked={team.activeUniformId === u.id} onChange={() => set((t) => void (t.activeUniformId = u.id))} />
                          Main kit
                        </label>
                      </div>
                    ) : (
                      <span className="cr-muted">None</span>
                    )}
                  </ReviewCard>
                ))}
                <ReviewCard title="Stadium" step={4}>
                  <StadiumView team={team} width={240} />
                  <span className="cr-muted">{st.name}</span>
                </ReviewCard>
              </div>
              <button type="button" className="btn" onClick={() => store.setUi({ page: 'teams', teamId: team.id, wizard: null })}>
                <Icon name="settings" />
                <span>Advanced editing</span>
              </button>
            </>
          }
          stage={
            <Stage tone="night" caption={team.name}>
              <div className="cr-lockup">
                <TeamBadge p={p} team={team} size={120} />
                {model && <KitTrio p={p} player={model} uniform={p.uniforms.find((u) => u.id === team.activeUniformId) ?? home} scale={5} />}
              </div>
            </Stage>
          }
        />
      );
  }
}

function ReviewCard({ title, step, children }: { title: string; step: number; children: React.ReactNode }) {
  return (
    <section className="cr-rv">
      <header>
        <h2>{title}</h2>
        <button type="button" className="btn quiet" onClick={() => goStep(step)}>
          <Icon name="pencil" />
          <span>Edit</span>
        </button>
      </header>
      {children}
    </section>
  );
}

export { goHome };
