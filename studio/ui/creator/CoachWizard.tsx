import type { ReactNode } from 'react';
import { store } from '../../core/store';
import type { Coach } from '../../core/types';
import {
  COACH_ROLE_NAMES,
  COACH_ROLES,
  DEFENSE_STYLES,
  MAX_SPECIALTIES,
  MAX_SPECIALTY_LEVEL,
  OFFENSE_STYLES,
  PHILOSOPHIES,
  SPECIALTIES,
  SPECIALTY_IDS,
  TRAITS,
  coachName,
  fitLook,
  LOOK_LABELS,
  LOOK_OPTIONS,
  type CoachLook,
  type CoachRole,
  type SpecialtyId,
  type Trait,
} from '../../../src/game/career/coaching/schema';
import { CoachBust, coachPortraitSlot } from '../../../src/ui/coach/CoachBust';
import { useCurrent } from '../common';
import { sendCoachesToGame } from '../coachExport';
import { Icon } from '../icons';
import { Choices, COACH_STEPS, goHome, goStep, Group, Labeled, Stage, Swatches, TextBox, WizardFrame } from './shared';

const SKINS = ['#f1d0b5', '#e0ac85', '#c68a5c', '#a06a43', '#7a4a2c', '#4e2f1c'];
const HAIRS = ['#1b1410', '#3b2516', '#7a4a22', '#c79a4a', '#e8d6a0', '#9a9a9a', '#e9e9e9', '#a8322a'];
const OUTFITS = ['#24324a', '#1a1a1a', '#7a1f2b', '#2c4a2c', '#f47b20', '#1f6fd1', '#6b2fa0', '#f4f4f0'];
const STAR_NAMES = ['Beginner', 'Developing', 'Competent', 'Experienced', 'Elite'];

const Stars = ({ n, of = 5 }: { n: number; of?: number }) => (
  <span className="coach-stars" aria-label={`${n} of ${of} stars`}>
    {'★'.repeat(n)}
    <span className="off">{'★'.repeat(Math.max(0, of - n))}</span>
  </span>
);

/** Toggle cards for multi-select choices (roles, traits). */
function Toggles<T extends string>({ values, onToggle, options, cols = 3 }: { values: T[]; onToggle: (v: T) => void; options: { value: T; label: string; sub?: string }[]; cols?: number }) {
  return (
    <div className="cr-choices" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={values.includes(o.value)} className={`cr-choice ${values.includes(o.value) ? 'on' : ''}`} onClick={() => onToggle(o.value)}>
          <span className="cr-choice-label">{o.label}</span>
          {o.sub && <span className="cr-choice-sub">{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

/** Step-by-step coach creation, like the player and team wizards. */
export function CoachWizard() {
  const { p, ui } = useCurrent();
  const coach = p.coaches.find((c) => c.id === ui.wizard?.id) ?? null;
  if (!coach || !ui.wizard) return null;
  const step = Math.min(ui.wizard.step, COACH_STEPS.length - 1);
  const set = (fn: (c: Coach) => void, merge?: string) => store.update((d) => fn(d.coaches.find((x) => x.id === coach.id)!), merge ? `${merge}-${coach.id}` : undefined);
  const setLook = <K extends keyof CoachLook>(k: K, v: CoachLook[K]) => set((c) => void (c.look[k] = v));
  const look = (patch: Partial<CoachLook>) => ({ ...coach, look: { ...coach.look, ...patch } });
  const next = () => goStep(step + 1);
  const name = coachName(coach) || 'New coach';
  const opts = LOOK_OPTIONS[coach.presentation];

  const save = () => {
    set((c) => {
      delete c.unfinished;
      if (!c.firstName.trim() && !c.lastName.trim()) c.lastName = 'Coach';
    });
    store.notify(`${name} saved`, 'good');
    goHome();
  };

  const common = { kind: coach.unfinished ? 'New coach' : 'Edit coach', title: name, steps: COACH_STEPS, step, isUnfinished: !!coach.unfinished };
  const stage = (extra?: ReactNode) => (
    <Stage
      tone="night"
      caption={
        <>
          {name}
          <span className="cr-cap-sub">
            <Stars n={coach.stars} /> {coach.roles.join(' · ')}
          </span>
        </>
      }
    >
      <div className="cw-stage">
        <CoachBust coach={coach} size={240} placeholderOnly />
        {extra}
      </div>
    </Stage>
  );

  const toggleRole = (r: CoachRole) =>
    set((c) => {
      const has = c.roles.includes(r);
      if (has && c.roles.length === 1) return;
      c.roles = has ? c.roles.filter((x) => x !== r) : COACH_ROLES.filter((x) => x === r || c.roles.includes(x));
    });
  const toggleTrait = (t: Trait) =>
    set((c) => {
      c.traits = c.traits.includes(t) ? c.traits.filter((x) => x !== t) : [...c.traits, t].slice(-2);
    });

  switch (step) {
    case 0:
      return (
        <WizardFrame
          {...common}
          heading="Who is this coach?"
          intro="A name, and whether the coach is a man or a woman. Male and female coaches get their own body and portrait."
          canContinue={!!(coach.firstName.trim() || coach.lastName.trim())}
          onContinue={next}
          controls={
            <>
              <Group title="Name">
                <div className="cw-two">
                  <Labeled label="First name">
                    <TextBox big value={coach.firstName} placeholder="John" maxLength={24} onChange={(v) => set((c) => void (c.firstName = v), 'cw-fn')} />
                  </Labeled>
                  <Labeled label="Last name">
                    <TextBox big value={coach.lastName} placeholder="Smith" maxLength={24} onChange={(v) => set((c) => void (c.lastName = v), 'cw-ln')} />
                  </Labeled>
                </div>
                <Labeled label="Nickname" hint="Optional">
                  <TextBox value={coach.nickname} placeholder="Chalk" maxLength={20} onChange={(v) => set((c) => void (c.nickname = v), 'cw-nn')} />
                </Labeled>
              </Group>
              <Group title="Appearance">
                <Choices
                  cols={2}
                  value={coach.presentation}
                  onChange={(v) =>
                    set((c) => {
                      c.presentation = v;
                      c.look = fitLook(c.look, v);
                    })
                  }
                  options={[
                    { value: 'male', label: 'Male', sub: 'Own hair, beard and body options', art: <CoachBust coach={{ ...coach, presentation: 'male', look: fitLook(coach.look, 'male') }} size={72} placeholderOnly /> },
                    { value: 'female', label: 'Female', sub: 'Own hair, earring and body options', art: <CoachBust coach={{ ...coach, presentation: 'female', look: fitLook(coach.look, 'female') }} size={72} placeholderOnly /> },
                  ]}
                />
              </Group>
              <Group title="Background" hint="Optional">
                <Labeled label="Nationality">
                  <TextBox value={coach.nationality} placeholder="Slovenia" maxLength={30} onChange={(v) => set((c) => void (c.nationality = v), 'cw-nat')} />
                </Labeled>
                <Labeled label="Biography">
                  <textarea className="cr-input" rows={3} value={coach.bio} placeholder="Former quarterback, ten years as an assistant…" onChange={(e) => set((c) => void (c.bio = e.target.value), 'cw-bio')} />
                </Labeled>
              </Group>
            </>
          }
          stage={stage()}
        />
      );
    case 1:
      return (
        <WizardFrame
          {...common}
          heading="Give them a look"
          intro={`Options for a ${coach.presentation} coach. This is a placeholder portrait (marked PH) until your own art replaces it.`}
          onContinue={next}
          controls={
            <>
              <Group title="Skin and hair">
                <Swatches label="Skin" colors={SKINS} value={coach.look.skin} onChange={(v) => setLook('skin', v)} />
                <Swatches label="Hair" colors={HAIRS} value={coach.look.hair} onChange={(v) => setLook('hair', v)} />
              </Group>
              <Group title="Hairstyle">
                <Choices
                  cols={opts.hair.length > 5 ? 3 : 5}
                  value={coach.look.hairStyle}
                  onChange={(v) => setLook('hairStyle', v)}
                  options={opts.hair.map((h) => ({ value: h, label: LOOK_LABELS[h], art: <CoachBust coach={look({ hairStyle: h })} size={48} placeholderOnly /> }))}
                />
              </Group>
              {opts.facial.length > 1 && (
                <Group title="Facial hair">
                  <Choices
                    cols={4}
                    value={coach.look.facialHair}
                    onChange={(v) => setLook('facialHair', v)}
                    options={opts.facial.map((h) => ({ value: h, label: LOOK_LABELS[h], art: <CoachBust coach={look({ facialHair: h })} size={48} placeholderOnly /> }))}
                  />
                </Group>
              )}
              <Group title="Clothing and accessory">
                <Swatches label="Clothing" colors={OUTFITS} value={coach.look.outfit} onChange={(v) => setLook('outfit', v)} />
                <Choices
                  cols={opts.accessory.length > 5 ? 3 : 5}
                  value={coach.look.accessory}
                  onChange={(v) => setLook('accessory', v)}
                  options={opts.accessory.map((h) => ({ value: h, label: LOOK_LABELS[h], art: <CoachBust coach={look({ accessory: h })} size={48} placeholderOnly /> }))}
                />
              </Group>
            </>
          }
          stage={stage(<span className="cw-slot">Art slot: public/{coachPortraitSlot(coach.id)}</span>)}
        />
      );
    case 2:
      return (
        <WizardFrame
          {...common}
          heading="How good are they?"
          intro="Stars are the coach's overall ability. Coaches gain XP in a career and can earn more stars, up to the limit you set here."
          onContinue={next}
          controls={
            <>
              <Group title="Starting rating">
                <Choices
                  cols={5}
                  value={String(coach.stars) as '1'}
                  onChange={(v) => set((c) => void ((c.stars = Number(v)), (c.ceiling = Math.max(c.ceiling, Number(v)))))}
                  options={STAR_NAMES.map((n, i) => ({ value: String(i + 1) as '1', label: `${i + 1}★`, sub: n }))}
                />
              </Group>
              <Group title="Can grow to" hint="The most stars this coach can ever reach">
                <Choices
                  cols={5}
                  value={String(coach.ceiling) as '1'}
                  onChange={(v) => set((c) => void (c.ceiling = Math.max(c.stars, Number(v))))}
                  options={STAR_NAMES.map((n, i) => ({ value: String(i + 1) as '1', label: `${i + 1}★`, sub: i + 1 < coach.stars ? 'Below start' : n }))}
                />
              </Group>
              <Group title="Development">
                <Choices
                  cols={3}
                  value={coach.growth}
                  onChange={(v) => set((c) => void (c.growth = v))}
                  options={[
                    { value: 'slow', label: 'Slow', sub: 'Learns over many seasons' },
                    { value: 'normal', label: 'Normal', sub: 'Steady progress' },
                    { value: 'fast', label: 'Fast', sub: 'Quick learner' },
                  ]}
                />
              </Group>
            </>
          }
          stage={stage()}
        />
      );
    case 3:
      return (
        <WizardFrame
          {...common}
          heading="Jobs and playbook"
          intro="Which jobs this coach can do, and how they like to call the game. A career decides the actual job; one coach can even do all three."
          onContinue={next}
          controls={
            <>
              <Group title="Can work as">
                <Toggles values={coach.roles} onToggle={toggleRole} options={COACH_ROLES.map((r) => ({ value: r, label: r, sub: COACH_ROLE_NAMES[r] }))} />
              </Group>
              <Group title="Philosophy">
                <Choices cols={3} value={coach.philosophy} onChange={(v) => set((c) => void (c.philosophy = v))} options={(Object.keys(PHILOSOPHIES) as Coach['philosophy'][]).map((k) => ({ value: k, label: PHILOSOPHIES[k] }))} />
              </Group>
              <Group title="Offensive playbook" hint="Used when this coach is the OC">
                <Choices cols={2} value={coach.offenseStyle} onChange={(v) => set((c) => void (c.offenseStyle = v))} options={(Object.keys(OFFENSE_STYLES) as Coach['offenseStyle'][]).map((k) => ({ value: k, label: OFFENSE_STYLES[k].name, sub: OFFENSE_STYLES[k].blurb }))} />
              </Group>
              <Group title="Defensive playbook" hint="Used when this coach is the DC">
                <Choices cols={2} value={coach.defenseStyle} onChange={(v) => set((c) => void (c.defenseStyle = v))} options={(Object.keys(DEFENSE_STYLES) as Coach['defenseStyle'][]).map((k) => ({ value: k, label: DEFENSE_STYLES[k].name, sub: DEFENSE_STYLES[k].blurb }))} />
              </Group>
            </>
          }
          stage={stage()}
        />
      );
    case 4:
      return (
        <WizardFrame
          {...common}
          heading="Personality"
          intro="Pick up to two traits. They decide how well this coach gets along with the rest of a staff, and add a few small coaching effects."
          onContinue={next}
          onSkip={coach.traits.length ? undefined : next}
          controls={
            <Group title="Traits" hint={`${coach.traits.length} of 2`}>
              <Toggles cols={2} values={coach.traits} onToggle={toggleTrait} options={(Object.keys(TRAITS) as Trait[]).map((t) => ({ value: t, label: TRAITS[t].name, sub: TRAITS[t].blurb }))} />
            </Group>
          }
          stage={stage()}
        />
      );
    case 5: {
      return (
        <WizardFrame
          {...common}
          heading="Training specialties"
          intro={`What this coach is best at teaching, up to ${MAX_SPECIALTIES}. A specialty only works while the coach holds its job in a career, and improves with experience.`}
          onContinue={next}
          onSkip={coach.specialties.length ? undefined : next}
          controls={
            <>
              {COACH_ROLES.map((role) => (
                <Group key={role} title={`${role} specialties`} hint={coach.roles.includes(role) ? COACH_ROLE_NAMES[role] : `Allow ${role} in step 4 to use these`}>
                  <div className="cw-specs">
                    {SPECIALTY_IDS.filter((id) => SPECIALTIES[id].role === role).map((id) => {
                      const own = coach.specialties.find((s) => s.id === id);
                      const full = !own && coach.specialties.length >= MAX_SPECIALTIES;
                      return (
                        <div key={id} className={`cw-spec ${own ? 'on' : ''} ${coach.roles.includes(role) ? '' : 'off'}`}>
                          <button
                            type="button"
                            className="cw-spec-name"
                            disabled={full}
                            aria-pressed={!!own}
                            onClick={() => set((c) => void (c.specialties = own ? c.specialties.filter((s) => s.id !== id) : [...c.specialties, { id: id as SpecialtyId, level: 1 }]))}
                          >
                            {own && <Icon name="check" size={12} />} {SPECIALTIES[id].name}
                          </button>
                          {own && (
                            <span className="cw-levels" aria-label="Level">
                              {Array.from({ length: MAX_SPECIALTY_LEVEL }, (_, i) => (
                                <button key={i} type="button" className={i < own.level ? 'on' : ''} aria-label={`Level ${i + 1}`} onClick={() => set((c) => void (c.specialties.find((s) => s.id === id)!.level = i + 1))} />
                              ))}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Group>
              ))}
            </>
          }
          stage={stage(
            coach.specialties.length > 0 && (
              <div className="cw-spec-list">
                {coach.specialties.map((s) => (
                  <span key={s.id}>
                    {SPECIALTIES[s.id].role} {SPECIALTIES[s.id].name} {s.level}
                  </span>
                ))}
              </div>
            ),
          )}
        />
      );
    }
    default:
      return (
        <WizardFrame
          {...common}
          heading="Review your coach"
          intro="Everything in one place. Change any part with its Edit button, then save. Write the Coach Library in Export Center so careers can hire this coach."
          continueLabel={coach.unfinished ? 'Save coach' : 'Done'}
          onContinue={save}
          wide
          controls={
            <>
              <div className="cr-review">
                <ReviewCard title="Identity" step={0}>
                  <div className="cr-rv-identity">
                    <CoachBust coach={coach} size={64} placeholderOnly />
                    <div>
                      <strong>{name}</strong>
                      <span>
                        {coach.presentation === 'female' ? 'Female' : 'Male'}
                        {coach.nickname ? `, "${coach.nickname}"` : ''}
                        {coach.nationality ? `, ${coach.nationality}` : ''}
                      </span>
                    </div>
                  </div>
                </ReviewCard>
                <ReviewCard title="Rating" step={2}>
                  <Stars n={coach.stars} />
                  <span className="cr-muted">
                    {STAR_NAMES[coach.stars - 1]}, can reach {coach.ceiling}★, {coach.growth} development
                  </span>
                </ReviewCard>
                <ReviewCard title="Jobs and playbook" step={3}>
                  <strong>{coach.roles.join(' · ')}</strong>
                  <span className="cr-muted">{PHILOSOPHIES[coach.philosophy]}</span>
                  <span className="cr-muted">OC: {OFFENSE_STYLES[coach.offenseStyle].name}</span>
                  <span className="cr-muted">DC: {DEFENSE_STYLES[coach.defenseStyle].name}</span>
                </ReviewCard>
                <ReviewCard title="Personality" step={4}>
                  <span className="cr-muted">{coach.traits.map((t) => TRAITS[t].name).join(', ') || 'No traits'}</span>
                </ReviewCard>
                <ReviewCard title="Specialties" step={5}>
                  {coach.specialties.length ? (
                    coach.specialties.map((s) => (
                      <span key={s.id} className={coach.roles.includes(SPECIALTIES[s.id].role) ? '' : 'cr-muted'}>
                        {SPECIALTIES[s.id].role} · {SPECIALTIES[s.id].name} · level {s.level}
                        {!coach.roles.includes(SPECIALTIES[s.id].role) && ' (job not allowed)'}
                      </span>
                    ))
                  ) : (
                    <span className="cr-muted">None</span>
                  )}
                </ReviewCard>
              </div>
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  set((c) => void delete c.unfinished);
                  if (await sendCoachesToGame()) goHome();
                }}
                data-tip="Saves this coach and writes the Coach Library so careers can hire it"
              >
                <Icon name="export" />
                <span>Save and send to game</span>
              </button>
              <button type="button" className="btn" onClick={() => store.setUi({ page: 'coaches', coachId: coach.id, wizard: null })}>
                <Icon name="settings" />
                <span>Advanced editing</span>
              </button>
            </>
          }
          stage={stage()}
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
