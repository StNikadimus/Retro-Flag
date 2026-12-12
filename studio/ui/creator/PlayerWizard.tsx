import { placeholderTemplate } from '../../core/defaults';
import { autoDraftStage, gameOverall } from '../../core/exporter';
import { useState } from 'react';
import { POSITIONS } from '../../core/defaults';
import { kitTeamOf, playerUniform, renderPortrait } from '../../core/render';
import { store } from '../../core/store';
import type { AttrKey, Player, Project, Uniform } from '../../core/types';
import { ATTRIBUTES } from '../../core/types';
import { fullName, useCurrent } from '../common';
import { Icon } from '../icons';
import { Sprite } from '../PixelCanvas';
import {
  Choices,
  Figure,
  goHome,
  goStep,
  Group,
  Labeled,
  Nudge,
  PLAYER_STEPS,
  Range,
  Stage,
  Swatches,
  TextBox,
  WizardFrame,
} from './shared';

const POSITION_NAMES: Record<string, string> = {
  QB: 'Quarterback',
  C: 'Center',
  WR: 'Wide receiver',
  SLOT: 'Slot receiver',
  RB: 'Running back',
  TE: 'Tight end',
  R: 'Rusher',
  CB: 'Cornerback',
  S: 'Safety',
  LB: 'Linebacker',
};
const SKINS = ['#f6d3b3', '#f1c7a1', '#e0ac7e', '#c68a5c', '#9a6440', '#6e4428', '#4a2c1a'];
const HAIRS = ['#141010', '#2b1d12', '#5a3a1e', '#8a3b1c', '#c49a52', '#e5d08a', '#9a9a9a', '#f4f4f0'];
const EYES = ['#222222', '#3b2414', '#3d6b9e', '#4a7a3a', '#6b6b6b'];
const ANIMS: { value: string; label: string }[] = [
  { value: 'idle', label: 'Idle' },
  { value: 'run', label: 'Running' },
  { value: 'throw', label: 'Throwing' },
  { value: 'catch', label: 'Catching' },
  { value: 'spin', label: 'Spin' },
  { value: 'dip', label: 'Dipping' },
  { value: 'celebrate', label: 'Celebrating' },
  { value: 'dive', label: 'Diving' },
  { value: 'flag_pull', label: 'Flag pull' },
  { value: 'run_down', label: 'Run (front)' },
  { value: 'run_up', label: 'Run (back)' },
  { value: 'stance', label: 'Stance' },
];

export function PlayerWizard() {
  const { p, ui } = useCurrent();
  const [anim, setAnim] = useState('idle');
  const pl = p.players.find((x) => x.id === ui.wizard?.id) ?? null;
  if (!pl || !ui.wizard) return null;
  const step = Math.min(ui.wizard.step, PLAYER_STEPS.length - 1);
  const set = (fn: (x: Player) => void, merge?: string) => store.update((d) => fn(d.players.find((x) => x.id === pl.id)!), merge ? `${merge}-${pl.id}` : undefined);
  /** Team whose kit the player wears for their look. Appearance only, not membership. */
  const team = kitTeamOf(p, pl);
  const kit = playerUniform(p, pl);
  const next = () => goStep(step + 1);
  const max = p.settings.ratingMax;
  const name = fullName(pl) || 'New player';
  const common = { kind: pl.unfinished ? 'New player' : 'Edit player', title: name, steps: PLAYER_STEPS, step, isUnfinished: !!pl.unfinished };
  const look = (patch: (x: Player) => void) => {
    const x = structuredClone(pl);
    patch(x);
    return x;
  };

  const bigStage = (a = 'idle', caption?: string) => (
    <Stage caption={<>{caption ?? name}<span className="cr-cap-sub">#{pl.number} {POSITION_NAMES[pl.position] ?? pl.position}</span></>}>
      <div className="cr-hero-fig">
        <Figure p={p} player={pl} uniform={kit} anim={a} scale={11} />
      </div>
    </Stage>
  );

  /** Saves the player to the global pool. No team or roster is touched. */
  const save = () => {
    store.update((d) => {
      const x = d.players.find((y) => y.id === pl.id)!;
      if (!x.lastName.trim() && !x.firstName.trim()) x.lastName = `Player ${x.number}`;
      delete x.unfinished;
    });
    store.notify(`${name} saved to the Player Library`, 'good');
    goHome();
  };

  switch (step) {
    case 0:
      return (
        <WizardFrame
          {...common}
          heading="Who is this player?"
          intro="Start with the basics. You can change any of this later."
          canContinue={(pl.firstName + pl.lastName).trim().length > 0}
          onContinue={next}
          controls={
            <>
              <div className="cr-row2">
                <Labeled label="First name">
                  <TextBox big value={pl.firstName} onChange={(v) => set((x) => void (x.firstName = v), 'fn')} placeholder="Max" />
                </Labeled>
                <Labeled label="Last name">
                  <TextBox big value={pl.lastName} onChange={(v) => set((x) => void (x.lastName = v), 'ln')} placeholder="Novak" />
                </Labeled>
              </div>
              <Group title="Player" hint="Female players use a female body. Until your art is in, it is a marked placeholder.">
                <Choices
                  value={pl.presentation ?? 'male'}
                  onChange={(v) => store.update((d) => setPresentation(d, d.players.find((x) => x.id === pl.id)!, v))}
                  cols={2}
                  options={(['male', 'female'] as const).map((v) => ({
                    value: v,
                    label: v === 'male' ? 'Male' : 'Female',
                    art: <Figure p={p} player={look((x) => setPresentationOn(p, x, v))} uniform={kit} scale={3} />,
                  }))}
                />
              </Group>
              <Group title="Jersey number">
                <div className="cr-number">
                  <button type="button" className="ibtn" onClick={() => set((x) => void (x.number = Math.max(0, x.number - 1)), 'num')} aria-label="Lower number">
                    <Icon name="left" />
                  </button>
                  <input className="cr-number-val" value={pl.number} inputMode="numeric" onChange={(e) => set((x) => void (x.number = Math.max(0, Math.min(99, Number(e.target.value.replace(/\D/g, '')) || 0))), 'num')} aria-label="Jersey number" />
                  <button type="button" className="ibtn" onClick={() => set((x) => void (x.number = Math.min(99, x.number + 1)), 'num')} aria-label="Higher number">
                    <Icon name="right" />
                  </button>
                  {p.players.some((y) => y.id !== pl.id && !y.unfinished && y.number === pl.number) && <span className="cr-warn">Another player also wears {pl.number}. That is fine unless they end up on the same roster.</span>}
                </div>
              </Group>
              <Group title="Position">
                <Choices
                  value={pl.position}
                  onChange={(v) => set((x) => void ((x.position = v), (x.positions = (x.positions ?? []).filter((o) => o !== v))))}
                  cols={5}
                  options={POSITIONS.map((v) => ({ value: v, label: v, sub: POSITION_NAMES[v] }))}
                />
              </Group>
              <Group title="Also plays" hint="Optional. In career mode the player fits these spots too; anywhere else they play out of position and worse.">
                <div className="cr-choices" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
                  {POSITIONS.filter((v) => v !== pl.position).map((v) => {
                    const on = (pl.positions ?? []).includes(v);
                    return (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={on}
                        className={`cr-choice ${on ? 'on' : ''}`}
                        onClick={() => set((x) => void (x.positions = on ? (x.positions ?? []).filter((o) => o !== v) : [...(x.positions ?? []), v]))}
                      >
                        <span className="cr-choice-label">{v}</span>
                        <span className="cr-choice-sub">{POSITION_NAMES[v]}</span>
                      </button>
                    );
                  })}
                </div>
              </Group>
              <Labeled label="Description" hint="Optional">
                <textarea className="cr-input area" value={pl.description} onChange={(e) => set((x) => void (x.description = e.target.value), 'desc')} placeholder="Fast hands, loves the deep ball." />
              </Labeled>
            </>
          }
          stage={bigStage()}
        />
      );
    case 1:
      return (
        <WizardFrame
          {...common}
          heading="Body and appearance"
          intro="Choose a body, then shape it. Sizes stay inside the sprite frame, so every animation keeps working."
          onContinue={next}
          controls={
            <>
              {templatesFor(p, pl).length > 1 && (
                <Group title="Body type">
                  <Choices value={pl.templateId} onChange={(v) => set((x) => void (x.templateId = v))} options={templatesFor(p, pl).map((t) => ({ value: t.id, label: t.name.replace(' (placeholder)', '') + (t.placeholder ? ' (PH)' : ''), art: <Figure p={p} player={look((x) => void (x.templateId = t.id))} uniform={kit} scale={3} /> }))} />
                </Group>
              )}
              {pl.presentation === 'female' && !p.templates.some((t) => t.presentation === 'female') && (
                <Group title="Female body" hint="There is no female body yet">
                  <p className="cr-intro">Add a generated female placeholder body (marked PH) to use until you import your own art. Your existing bodies are not changed.</p>
                  <button type="button" className="btn" onClick={() => store.update((d) => addFemaleBody(d, d.players.find((x) => x.id === pl.id)!))}>
                    <Icon name="plus" />
                    <span>Add female placeholder body</span>
                  </button>
                </Group>
              )}
              <Group title="Build">
                <Labeled label="Height">
                  <Range value={pl.appearance.proportions.height} min={-2} max={3} left="Shorter" right="Taller" onChange={(v) => set((x) => void (x.appearance.proportions.height = v), 'ph')} />
                </Labeled>
                <Labeled label="Body">
                  <Range value={pl.appearance.proportions.width} min={-1} max={2} left="Slim" right="Broad" onChange={(v) => set((x) => void (x.appearance.proportions.width = v), 'pw')} />
                </Labeled>
                <Labeled label="Shoulders">
                  <Range value={pl.appearance.proportions.shoulders} min={-1} max={2} left="Narrow" right="Wide" onChange={(v) => set((x) => void (x.appearance.proportions.shoulders = v), 'ps')} />
                </Labeled>
                <Labeled label="Head">
                  <Range value={pl.appearance.proportions.head} min={-1} max={2} left="Small" right="Big" onChange={(v) => set((x) => void (x.appearance.proportions.head = v), 'phd')} />
                </Labeled>
                <div className="cr-row2">
                  <Labeled label="Height (cm)" hint="Profile only">
                    <input className="cr-input" type="number" min={140} max={220} value={pl.heightCm} onChange={(e) => set((x) => void (x.heightCm = Number(e.target.value) || x.heightCm), 'hcm')} />
                  </Labeled>
                  <Labeled label="Weight (kg)" hint="Profile only">
                    <input className="cr-input" type="number" min={40} max={160} value={pl.weightKg} onChange={(e) => set((x) => void (x.weightKg = Number(e.target.value) || x.weightKg), 'wkg')} />
                  </Labeled>
                </div>
              </Group>
              <Group title="Skin and face">
                <Swatches label="Skin" value={pl.appearance.skin} colors={SKINS} onChange={(v) => set((x) => void (x.appearance.skin = v), 'skin')} />
                <Swatches label="Eyes" value={pl.appearance.eyes ?? '#222222'} colors={EYES} onChange={(v) => set((x) => void (x.appearance.eyes = v), 'eyes')} />
              </Group>
            </>
          }
          stage={bigStage()}
        />
      );
    case 2:
      return (
        <WizardFrame
          {...common}
          heading="Hairstyle"
          intro="Pick a style and a colour. Nudge it if it does not sit quite right."
          onContinue={next}
          controls={
            <>
              <Group title="Style">
                <Choices
                  value={pl.appearance.hairstyleId ?? ''}
                  onChange={(v) => set((x) => void (x.appearance.hairstyleId = v || null))}
                  cols={3}
                  options={[{ id: '', name: 'Standard' }, ...p.hairstyles].map((h) => ({
                    value: h.id,
                    label: h.name,
                    art: <Sprite img={renderPortrait(p, look((x) => void (x.appearance.hairstyleId = h.id || null)), team, 32, false)} scale={2} />,
                  }))}
                />
              </Group>
              <Group title="Colour">
                <Swatches label="Hair" value={pl.appearance.hair} colors={HAIRS} onChange={(v) => set((x) => void (x.appearance.hair = v), 'hair')} />
              </Group>
              {pl.appearance.hairstyleId && (
                <Group title="Position">
                  <Nudge label="Move the hair" value={pl.appearance.hairOffset ?? { x: 0, y: 0 }} onChange={(v) => set((x) => void (x.appearance.hairOffset = v), 'hoff')} />
                </Group>
              )}
            </>
          }
          stage={
            <Stage caption={name}>
              <div className="cr-hero-fig">
                <Sprite img={renderPortrait(p, pl, team, 32, false)} scale={12} />
              </div>
            </Stage>
          }
        />
      );
    case 3: {
      const owned = new Set(p.teams.flatMap((t) => t.uniformIds));
      const kitChoices = [
        ...p.teams
          .filter((t) => !t.unfinished)
          .flatMap((t) =>
            t.uniformIds
              .map((id) => p.uniforms.find((u) => u.id === id))
              .filter((u): u is Uniform => !!u)
              .map((u) => ({ value: u.id, label: t.name, sub: u.kind === 'alternate' ? 'Alternate kit' : `${u.kind[0].toUpperCase()}${u.kind.slice(1)} kit`, art: <Figure p={p} player={pl} uniform={u} anim="run_down" scale={3} /> })),
          ),
        ...p.uniforms.filter((u) => !owned.has(u.id)).map((u) => ({ value: u.id, label: u.name, sub: 'Uniform', art: <Figure p={p} player={pl} uniform={u} anim="run_down" scale={3} /> })),
      ];
      const [personal, setPersonal] = [Object.keys(pl.appearance.colors).length > 0, (on: boolean) => set((x) => void (x.appearance.colors = on ? { jersey: kit?.colors.jersey ?? '#3d6b9e' } : {}))];
      return (
        <WizardFrame
          {...common}
          heading="Uniform"
          intro="How this player looks in a kit. Picking a team's kit is only for the look; it does not put the player on that team. In a game, players wear the kit of the roster they play for."
          onContinue={next}
          wide
          controls={
            <>
              <Group title="Kit" hint="Look only">
                <Choices
                  value={pl.appearance.uniformId ?? ''}
                  onChange={(v) => set((x) => void (x.appearance.uniformId = v || null))}
                  cols={4}
                  options={[{ value: '', label: 'No kit', sub: 'Personal colours only', art: <Figure p={p} player={look((x) => void (x.appearance.uniformId = null))} uniform={null} anim="run_down" scale={3} /> }, ...kitChoices]}
                />
              </Group>
              <Group title="Personal colours" hint="Optional, beats the kit">
                <Choices
                  value={personal ? 'own' : 'kit'}
                  onChange={(v) => setPersonal(v === 'own')}
                  cols={2}
                  options={[
                    { value: 'kit', label: 'Wear the kit as it is' },
                    { value: 'own', label: 'Customise for this player' },
                  ]}
                />
                {personal && (
                  <>
                    <Swatches label="Jersey" value={pl.appearance.colors.jersey} colors={['#f47b20', '#c8102e', '#1f6fd1', '#1f8a3b', '#1a1a1a', '#f4f4f0']} onChange={(v) => set((x) => void (x.appearance.colors.jersey = v), 'pcj')} />
                    <Swatches label="Pants" value={pl.appearance.colors.pants} colors={['#1a1a1a', '#f4f4f0', '#0d2b4a', '#f47b20']} onChange={(v) => set((x) => void (x.appearance.colors.pants = v), 'pcp')} />
                    <Swatches label="Number" value={pl.appearance.colors.number} colors={['#1a1a1a', '#f4f4f0', '#ffd23f']} onChange={(v) => set((x) => void (x.appearance.colors.number = v), 'pcn')} />
                  </>
                )}
              </Group>
            </>
          }
          stage={
            <Stage caption={<>{kit ? (team ? `${team.name} ${kit.kind} kit` : kit.name) : 'No kit'}<span className="cr-cap-sub">Look only, not a team membership</span></>}>
              <div className="cr-trio">
                <Figure p={p} player={pl} uniform={kit} anim="run" scale={8} />
                <Figure p={p} player={pl} uniform={kit} anim="run_down" scale={8} />
              </div>
            </Stage>
          }
        />
      );
    }
    case 4: {
      const kinds: { kind: string; label: string }[] = [
        { kind: 'gloves', label: 'Gloves' },
        { kind: 'headband', label: 'Headband' },
        { kind: 'wristband', label: 'Wristbands' },
        { kind: 'socks', label: 'Socks' },
        { kind: 'shoes', label: 'Shoes' },
        { kind: 'custom', label: 'Other' },
      ];
      const toggle = (id: string) => set((x) => void (x.appearance.accessoryIds = x.appearance.accessoryIds.includes(id) ? x.appearance.accessoryIds.filter((y) => y !== id) : [...x.appearance.accessoryIds, id]));
      return (
        <WizardFrame
          {...common}
          heading="Accessories"
          intro="All optional. Tap to put something on, tap again to take it off."
          onContinue={next}
          controls={
            <>
              {kinds.map(({ kind, label }) => {
                const items = p.accessories.filter((a) => a.kind === kind);
                if (!items.length) return null;
                return (
                  <Group key={kind} title={label}>
                    <div className="cr-choices" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                      {items.map((a) => {
                        const on = pl.appearance.accessoryIds.includes(a.id);
                        return (
                          <button key={a.id} type="button" className={`cr-choice ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(a.id)}>
                            <span className="cr-choice-art">
                              <Figure p={p} player={look((x) => void (x.appearance.accessoryIds = [...new Set([...x.appearance.accessoryIds, a.id])]))} uniform={kit} scale={3} />
                            </span>
                            <span className="cr-choice-label">{a.name}</span>
                            <span className="cr-choice-sub">{on ? 'Wearing' : 'Tap to wear'}</span>
                          </button>
                        );
                      })}
                    </div>
                  </Group>
                );
              })}
              <Group title="Shoe and sock colours" hint="Leave as the kit, or pick your own">
                <Swatches label="Shoes" value={pl.appearance.colors.shoes ?? kit?.colors.shoes} colors={['#1a1a1a', '#f4f4f0', '#ff3b5c', '#d6ff3b', '#f47b20', '#3fb6e8']} onChange={(v) => set((x) => void (x.appearance.colors.shoes = v), 'shoe')} />
                <Swatches label="Socks" value={pl.appearance.colors.socks ?? kit?.colors.socks} colors={['#1a1a1a', '#f4f4f0', '#f47b20', '#0d2b4a']} onChange={(v) => set((x) => void (x.appearance.colors.socks = v), 'sock')} />
                {(pl.appearance.colors.shoes || pl.appearance.colors.socks) && (
                  <button type="button" className="btn quiet" onClick={() => set((x) => void (delete x.appearance.colors.shoes, delete x.appearance.colors.socks))}>
                    <span>Use the kit colours</span>
                  </button>
                )}
              </Group>
            </>
          }
          stage={bigStage('run')}
        />
      );
    }
    case 5: {
      const ovr = Math.round(ATTRIBUTES.reduce((s, [k]) => s + pl.attrs[k].cur, 0) / ATTRIBUTES.length);
      const setAttr = (k: AttrKey, part: 'cur' | 'max', v: number) =>
        set((x) => {
          x.attrs[k][part] = Math.max(0, Math.min(max, v));
          if (part === 'max' && x.attrs[k].cur > x.attrs[k].max) x.attrs[k].cur = x.attrs[k].max;
          if (part === 'cur' && x.attrs[k].max < x.attrs[k].cur) x.attrs[k].max = x.attrs[k].cur;
        }, `a-${k}-${part}`);
      return (
        <WizardFrame
          {...common}
          heading="Attributes"
          intro={`Set what the player can do now and the most they could ever reach, from 0 to ${max}. This is data only; there is no upgrade system.`}
          onContinue={next}
          wide
          controls={
            <>
              <div className="cr-attrs">
                <div className="cr-attr head">
                  <span />
                  <span>Now</span>
                  <span />
                  <span>Max</span>
                </div>
                {ATTRIBUTES.map(([k, label]) => (
                  <div key={k} className="cr-attr">
                    <span className="cr-attr-name">{label}</span>
                    <input className="cr-attr-num" type="number" min={0} max={max} value={pl.attrs[k].cur} onChange={(e) => setAttr(k, 'cur', Number(e.target.value))} aria-label={`${label} now`} />
                    <span className="cr-attr-bar">
                      <i className="cap" style={{ width: `${(pl.attrs[k].max / max) * 100}%` }} />
                      <i className="now" style={{ width: `${(pl.attrs[k].cur / max) * 100}%` }} />
                      <input type="range" min={0} max={max} value={pl.attrs[k].cur} onChange={(e) => setAttr(k, 'cur', Number(e.target.value))} aria-label={`${label} slider`} />
                    </span>
                    <input className="cr-attr-num" type="number" min={0} max={max} value={pl.attrs[k].max} onChange={(e) => setAttr(k, 'max', Number(e.target.value))} aria-label={`${label} max`} />
                  </div>
                ))}
              </div>
              <DraftStagePicker p={p} pl={pl} onChange={(v) => set((x) => void (x.draftStage = v))} />
              <div className="cr-row2">
                <Labeled label="Potential" hint="Overall ceiling">
                  <input className="cr-input" type="number" min={0} max={max} value={pl.potential} onChange={(e) => set((x) => void (x.potential = Math.max(0, Math.min(max, Number(e.target.value)))), 'pot')} />
                </Labeled>
                <Labeled label="Throwing hand">
                  <Choices
                    value={pl.hand}
                    onChange={(v) => set((x) => void (x.hand = v))}
                    cols={2}
                    options={[
                      { value: 'right', label: 'Right' },
                      { value: 'left', label: 'Left' },
                    ]}
                  />
                </Labeled>
              </div>
            </>
          }
          stage={
            <Stage caption={<>Overall<span className="cr-cap-sub">average of the current values</span></>}>
              <div className="cr-ovr">
                <span className="cr-ovr-num">{ovr}</span>
                <Figure p={p} player={pl} uniform={kit} anim="idle" scale={7} />
              </div>
            </Stage>
          }
        />
      );
    }
    case 6:
      return (
        <WizardFrame
          {...common}
          heading="See them move"
          intro="Every animation is shared by all players and drawn with this player's look automatically. Custom animations live in Advanced editing."
          onContinue={next}
          controls={
            <Group title="Animation">
              <Choices value={anim} onChange={setAnim} cols={3} options={ANIMS.filter((a) => p.templates.find((t) => t.id === pl.templateId)?.animations[a.value]).map((a) => ({ ...a, sub: pl.overrides[a.value] ? 'Custom' : undefined }))} />
            </Group>
          }
          stage={bigStage(anim, ANIMS.find((a) => a.value === anim)?.label)}
        />
      );
    case 7: {
      const tpl = p.templates.find((t) => t.id === pl.templateId);
      const setP = (fn: (x: Player['portrait']) => void, merge?: string) => set((x) => fn(x.portrait), merge);
      return (
        <WizardFrame
          {...common}
          heading="Portrait"
          intro="The roster photo is made from the player's real look. Pick a pose and frame it."
          onContinue={next}
          controls={
            <>
              <Group title="Pose">
                <Choices
                  value={pl.portrait.anim}
                  onChange={(v) => setP((x) => void ((x.anim = v), (x.frame = 0)))}
                  cols={3}
                  options={['idle', 'stance', 'celebrate', 'run_down', 'catch', 'throw']
                    .filter((a) => tpl?.animations[a])
                    .map((a) => ({ value: a, label: ANIMS.find((x) => x.value === a)?.label ?? a, art: <Sprite img={renderPortrait(p, look((x) => void ((x.portrait.anim = a), (x.portrait.frame = 0))), team, 32, false)} scale={2} /> }))}
                />
              </Group>
              <Group title="Framing">
                <Choices value={String(pl.portrait.zoom)} onChange={(v) => setP((x) => void (x.zoom = Number(v)))} cols={3} options={[{ value: '1', label: 'Full body' }, { value: '2', label: 'Head and shoulders' }, { value: '3', label: 'Close-up' }]} />
                <Nudge label="Move the shot" value={pl.portrait.offset} onChange={(v) => setP((x) => void (x.offset = v), 'poff')} />
              </Group>
              <Group title="Background">
                <Choices
                  value={pl.portrait.background}
                  onChange={(v) => setP((x) => void (x.background = v))}
                  cols={4}
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'team', label: 'Team colour' },
                    { value: 'stripes', label: 'Stripes' },
                    { value: 'color', label: 'Custom' },
                  ]}
                />
                {pl.portrait.background === 'color' && <Swatches label="Colour" value={pl.portrait.bgColor} colors={['#2c4a6e', '#1a1a1a', '#5a2a0a', '#1f5a34']} onChange={(v) => setP((x) => void (x.bgColor = v), 'pbg')} />}
                <span className="cr-muted">The game's roster cards draw their own background, so exported portraits leave it out.</span>
              </Group>
            </>
          }
          stage={
            <Stage tone="night" caption={name}>
              <div className="cr-portrait">
                <Sprite img={renderPortrait(p, pl, team, p.settings.portraitSize, true)} scale={10} />
              </div>
            </Stage>
          }
        />
      );
    }
    default: {
      const hair = p.hairstyles.find((h) => h.id === pl.appearance.hairstyleId);
      const accs = pl.appearance.accessoryIds.map((id) => p.accessories.find((a) => a.id === id)?.name).filter(Boolean);
      const ovr = Math.round(ATTRIBUTES.reduce((s, [k]) => s + pl.attrs[k].cur, 0) / ATTRIBUTES.length);
      return (
        <WizardFrame
          {...common}
          heading="Review and save"
          intro="Check everything, change any part with Edit, then save. The player goes into the Player Library, on no team; rosters (and later the draft) pick players from there."
          continueLabel={pl.unfinished ? 'Save player' : 'Done'}
          onContinue={save}
          wide
          controls={
            <>
              <div className="cr-review">
                <Card title="Identity" step={0}>
                  <div className="cr-rv-identity">
                    <Sprite img={renderPortrait(p, pl, team, 32, true)} scale={2} />
                    <div>
                      <strong>{name}</strong>
                      <span>
                        #{pl.number}, {POSITION_NAMES[pl.position] ?? pl.position}
                      </span>
                    </div>
                  </div>
                </Card>
                <Card title="Appearance" step={1}>
                  <span className="cr-kv">
                    <i style={{ background: pl.appearance.skin }} /> Skin
                    <i style={{ background: pl.appearance.hair }} /> {hair?.name ?? 'Standard'} hair
                  </span>
                  <button type="button" className="btn quiet" onClick={() => goStep(2)}>
                    <span>Edit hair</span>
                  </button>
                </Card>
                <Card title="Uniform" step={3}>
                  <span className="cr-muted">{kit ? kit.name : 'No kit, personal colours'}</span>
                </Card>
                <Card title="Accessories" step={4}>
                  <span className="cr-muted">{accs.length ? accs.join(', ') : 'None'}</span>
                </Card>
                <Card title={`Attributes, overall ${ovr}, ${draftStageLabel(p, pl)}`} step={5}>
                  <div className="cr-mini-attrs">
                    {ATTRIBUTES.map(([k, label]) => (
                      <span key={k}>
                        {label}
                        <b>
                          {pl.attrs[k].cur}/{pl.attrs[k].max}
                        </b>
                      </span>
                    ))}
                  </div>
                </Card>
                <Card title="Portrait" step={7}>
                  <Sprite img={renderPortrait(p, pl, team, p.settings.portraitSize, true)} scale={3} />
                </Card>
              </div>
              <button type="button" className="btn" onClick={() => store.setUi({ page: 'character', previewPlayerId: pl.id, playerId: pl.id, wizard: null })}>
                <Icon name="settings" />
                <span>Advanced editing</span>
              </button>
            </>
          }
          stage={bigStage('celebrate', name)}
        />
      );
    }
  }
}

function Card({ title, step, children }: { title: string; step: number; children: React.ReactNode }) {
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

const STAGE_NAMES = { 1: 'Elite', 2: 'Competitive', 3: 'Development' } as const;

/** Short text for the review: the chosen draft stage, or the automatic one. */
function draftStageLabel(p: Project, pl: Player): string {
  return pl.draftStage ? `draft stage ${pl.draftStage} (${STAGE_NAMES[pl.draftStage]})` : `draft stage ${autoDraftStage(p, pl)} (auto)`;
}

/** Which career draft stage the player is offered in: automatic by overall, or fixed. */
export function DraftStagePicker({ p, pl, onChange }: { p: Project; pl: Player; onChange: (v: 1 | 2 | 3 | null) => void }) {
  const auto = autoDraftStage(p, pl);
  const val = pl.draftStage ? String(pl.draftStage) : 'auto';
  return (
    <Group title="Draft stage" hint={`Game overall ${gameOverall(pl)}. Auto follows the draft tiers in Export Center.`}>
      <Choices
        value={val as 'auto'}
        onChange={(v) => onChange(v === 'auto' ? null : (Number(v) as 1 | 2 | 3))}
        cols={4}
        options={[
          { value: 'auto', label: 'Auto', sub: `Now stage ${auto}, ${STAGE_NAMES[auto].toLowerCase()}` },
          { value: '1' as 'auto', label: 'Stage 1', sub: 'Elite' },
          { value: '2' as 'auto', label: 'Stage 2', sub: 'Competitive' },
          { value: '3' as 'auto', label: 'Stage 3', sub: 'Development' },
        ]}
      />
    </Group>
  );
}

/** Bodies a player can pick: the ones for everyone plus the ones for their presentation. */
export function templatesFor(p: Project, pl: Player) {
  const pres = pl.presentation ?? 'male';
  return p.templates.filter((t) => !t.presentation || t.presentation === pres);
}

/** Sets male/female and moves the player to a matching body when the current one is for the other presentation. */
export function setPresentationOn(p: Project, x: Player, v: 'male' | 'female'): void {
  x.presentation = v;
  const cur = p.templates.find((t) => t.id === x.templateId);
  const wrong = cur?.presentation ? cur.presentation !== v : v === 'female';
  if (!wrong) return;
  const match = p.templates.find((t) => t.presentation === v) ?? (v === 'male' ? p.templates.find((t) => !t.presentation) : undefined);
  if (match) x.templateId = match.id;
}
export const setPresentation = (d: Project, x: Player, v: 'male' | 'female') => setPresentationOn(d, x, v);

/** Adds the generated female placeholder body (never touches existing bodies) and gives it to the player. */
export function addFemaleBody(d: Project, x: Player): void {
  const t = placeholderTemplate(d, 'Female build (placeholder)', 'female');
  d.templates.push(t);
  x.templateId = t.id;
}
