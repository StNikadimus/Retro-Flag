import { uid } from '../../core/images';
import { store } from '../../core/store';
import type { Coach } from '../../core/types';
import {
  COACH_ROLE_NAMES,
  COACH_ROLES,
  DEFAULT_LOOK,
  DEFENSE_STYLES,
  MAX_SPECIALTIES,
  MAX_SPECIALTY_LEVEL,
  OFFENSE_STYLES,
  PHILOSOPHIES,
  SPECIALTIES,
  SPECIALTY_IDS,
  TRAITS,
  coachName,
  type CoachLook,
  type CoachRole,
  type SpecialtyId,
  type Trait,
} from '../../../src/game/career/coaching/schema';
import { CoachBust, coachPortraitSlot } from '../../../src/ui/coach/CoachBust';
import { useCurrent } from '../common';
import { openCoach } from '../creator/shared';
import { Button, ColorInput, confirmDialog, Field, IconButton, NumberInput, Section, Segmented, Select, TextInput } from '../kit';

const SKINS = ['#f1d0b5', '#e0ac85', '#c68a5c', '#a06a43', '#7a4a2c', '#4e2f1c'];
const HAIRS = ['#1b1410', '#3b2516', '#7a4a22', '#c79a4a', '#e8d6a0', '#9a9a9a', '#e9e9e9', '#a8322a'];

export function newCoach(n: number): Coach {
  return {
    id: uid('coach_'),
    firstName: 'New',
    lastName: `Coach ${n}`,
    nickname: '',
    presentation: 'male',
    nationality: '',
    bio: '',
    look: { ...DEFAULT_LOOK },
    portrait: null,
    roles: ['HC', 'OC', 'DC'],
    stars: 2,
    ceiling: 4,
    growth: 'normal',
    philosophy: 'balanced',
    traits: [],
    offenseStyle: 'balanced',
    defenseStyle: 'balanced',
    specialties: [],
  };
}

const Stars = ({ n, of = 5 }: { n: number; of?: number }) => (
  <span className="coach-stars" aria-label={`${n} of ${of} stars`}>
    {'★'.repeat(n)}
    <span className="off">{'★'.repeat(of - n)}</span>
  </span>
);

/**
 * Coach Library: reusable coaches for career mode. Coaches belong to no team
 * or career; a career picks who does each job and keeps its own progress.
 */
export function CoachLibrary() {
  const { p, ui } = useCurrent();
  const coaches = p.coaches;
  const sel = coaches.find((c) => c.id === ui.coachId) ?? coaches[0] ?? null;
  const set = (fn: (c: Coach) => void, merge?: string) => sel && store.update((d) => fn(d.coaches.find((x) => x.id === sel.id)!), merge);
  const setLook = (k: keyof CoachLook, v: string) => set((c) => void ((c.look as unknown as Record<string, string>)[k] = v), `coach-look-${k}`);

  const add = () => {
    const c = newCoach(coaches.length + 1);
    store.update((d) => void d.coaches.push(c));
    store.setUi({ coachId: c.id });
  };
  const duplicate = () => {
    if (!sel) return;
    const c = { ...structuredClone(sel), id: uid('coach_'), lastName: `${sel.lastName} (copy)` };
    store.update((d) => void d.coaches.push(c));
    store.setUi({ coachId: c.id });
  };
  const remove = async () => {
    if (!sel) return;
    const ok = await confirmDialog(
      `Delete coach "${coachName(sel)}"?`,
      'The coach leaves the library. Careers that hired this coach keep their progress and show the role as vacant until the coach is restored. You can undo this.',
      'Delete coach',
      true,
    );
    if (!ok) return;
    store.update((d) => void (d.coaches = d.coaches.filter((x) => x.id !== sel.id)));
    store.setUi({ coachId: null });
  };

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

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-pad">
          <h1 className="page-title">Coach Library</h1>
          <p className="page-sub">Reusable coaches for career mode. A career hires them as HC, OC or DC (one coach may do several jobs) and keeps its own coach progress.</p>
          <div className="btn-row">
            <Button icon="plus" kind="primary" onClick={add}>
              New coach
            </Button>
            <Button icon="pencil" onClick={() => sel && openCoach(sel, 0)} disabled={!sel}>
              Step by step
            </Button>
            <Button icon="copy" onClick={duplicate} disabled={!sel}>
              Duplicate
            </Button>
            <Button icon="trash" kind="danger" onClick={() => void remove()} disabled={!sel}>
              Delete
            </Button>
          </div>
          {coaches.length === 0 ? (
            <div className="empty" style={{ marginTop: 24 }}>
              <div className="empty-title">No coaches yet</div>
              <div className="empty-text">Create coaches here, then write the Coach Library in Export Center so careers can hire them.</div>
            </div>
          ) : (
            <div className="coach-grid">
              {coaches.map((c) => (
                <button key={c.id} type="button" className={`coach-card ${c.id === sel?.id ? 'sel' : ''}`} onClick={() => store.setUi({ coachId: c.id })}>
                  <CoachBust coach={c} size={64} placeholderOnly />
                  <span className="coach-card-text">
                    <strong>{coachName(c)}</strong>
                    {c.nickname && <em>"{c.nickname}"</em>}
                    <Stars n={c.stars} />
                    <span className="muted">{c.unfinished ? 'Unfinished, not exported' : c.roles.join(' · ')}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {sel && (
            <div className="coach-hero">
              <CoachBust coach={sel} size={160} placeholderOnly />
              <div>
                <h2>{coachName(sel)}</h2>
                <p className="muted">
                  {sel.presentation === 'female' ? 'Female' : 'Male'} · {PHILOSOPHIES[sel.philosophy]}
                  {sel.nationality && ` · ${sel.nationality}`}
                </p>
                <p>
                  <Stars n={sel.stars} /> <span className="muted">can reach {sel.ceiling} stars</span>
                </p>
                <p className="muted">OC playbook: {OFFENSE_STYLES[sel.offenseStyle].name}. DC playbook: {DEFENSE_STYLES[sel.defenseStyle].name}.</p>
                {sel.specialties.length > 0 && <p>{sel.specialties.map((s) => `${SPECIALTIES[s.id].name} ${s.level}`).join(', ')}</p>}
                <p className="hint">
                  Placeholder portrait (PH). Your art slot: <code>public/{coachPortraitSlot(sel.id)}</code>. Drop a PNG there and the game uses it instead.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="props">
        {sel ? (
          <>
            <Section title="Identity">
              <Field label="First name">
                <TextInput value={sel.firstName} onChange={(v) => set((c) => void (c.firstName = v), `coach-fn-${sel.id}`)} />
              </Field>
              <Field label="Last name">
                <TextInput value={sel.lastName} onChange={(v) => set((c) => void (c.lastName = v), `coach-ln-${sel.id}`)} />
              </Field>
              <Field label="Nickname">
                <TextInput value={sel.nickname} placeholder="Optional" onChange={(v) => set((c) => void (c.nickname = v), `coach-nn-${sel.id}`)} />
              </Field>
              <Field label="Appearance" tip="Male and female coaches use different placeholder bodies and portraits until your art replaces them.">
                <Segmented
                  value={sel.presentation}
                  onChange={(v) => set((c) => void (c.presentation = v))}
                  options={[
                    { value: 'male', label: 'Male' },
                    { value: 'female', label: 'Female' },
                  ]}
                />
              </Field>
              <Field label="Nationality">
                <TextInput value={sel.nationality} placeholder="Optional" onChange={(v) => set((c) => void (c.nationality = v), `coach-nat-${sel.id}`)} />
              </Field>
              <Field label="Biography" wide>
                <textarea className="input" rows={3} value={sel.bio} placeholder="Optional" onChange={(e) => set((c) => void (c.bio = e.target.value), `coach-bio-${sel.id}`)} />
              </Field>
            </Section>
            <Section title="Appearance">
              <Field label="Skin tone">
                <div className="swatches">
                  {SKINS.map((s) => (
                    <button key={s} type="button" className={`swatch ${sel.look.skin === s ? 'on' : ''}`} style={{ background: s }} aria-label={s} onClick={() => setLook('skin', s)} />
                  ))}
                </div>
              </Field>
              <Field label="Hairstyle">
                <Select
                  value={sel.look.hairStyle}
                  onChange={(v) => setLook('hairStyle', v)}
                  options={[
                    { value: 'short', label: 'Short' },
                    { value: 'long', label: 'Long' },
                    { value: 'bun', label: 'Bun' },
                    { value: 'curly', label: 'Curly' },
                    { value: 'bald', label: 'Bald' },
                  ]}
                />
              </Field>
              <Field label="Hair colour">
                <div className="swatches">
                  {HAIRS.map((s) => (
                    <button key={s} type="button" className={`swatch ${sel.look.hair === s ? 'on' : ''}`} style={{ background: s }} aria-label={s} onClick={() => setLook('hair', s)} />
                  ))}
                </div>
              </Field>
              <Field label="Facial hair">
                <Select
                  value={sel.look.facialHair}
                  onChange={(v) => setLook('facialHair', v)}
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'stubble', label: 'Stubble' },
                    { value: 'moustache', label: 'Moustache' },
                    { value: 'beard', label: 'Beard' },
                  ]}
                />
              </Field>
              <Field label="Clothing colour">
                <ColorInput value={sel.look.outfit} onChange={(v) => setLook('outfit', v)} />
              </Field>
              <Field label="Accessory">
                <Select
                  value={sel.look.accessory}
                  onChange={(v) => setLook('accessory', v)}
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'whistle', label: 'Whistle' },
                    { value: 'cap', label: 'Cap' },
                    { value: 'headset', label: 'Headset' },
                    { value: 'glasses', label: 'Glasses' },
                  ]}
                />
              </Field>
            </Section>
            <Section title="Rating">
              <Field label="Stars" tip="Starting rating, 1 (beginner) to 5 (elite). Coaches gain stars through experience.">
                <NumberInput value={sel.stars} min={1} max={5} onChange={(v) => set((c) => void ((c.stars = v), (c.ceiling = Math.max(c.ceiling, v))))} />
              </Field>
              <Field label="Can reach" tip="The highest star rating this coach can grow into.">
                <NumberInput value={sel.ceiling} min={sel.stars} max={5} onChange={(v) => set((c) => void (c.ceiling = Math.max(c.stars, v)))} />
              </Field>
              <Field label="Development" tip="How fast the coach gains levels and improves specialties.">
                <Segmented
                  value={sel.growth}
                  onChange={(v) => set((c) => void (c.growth = v))}
                  options={[
                    { value: 'slow', label: 'Slow' },
                    { value: 'normal', label: 'Normal' },
                    { value: 'fast', label: 'Fast' },
                  ]}
                />
              </Field>
            </Section>
            <Section title="Roles and style">
              <Field label="Can work as" tip="Careers can only hire this coach for these jobs.">
                <div className="chip-row">
                  {COACH_ROLES.map((r) => (
                    <button key={r} type="button" className={`chip-toggle ${sel.roles.includes(r) ? 'on' : ''}`} title={COACH_ROLE_NAMES[r]} onClick={() => toggleRole(r)}>
                      {r}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Philosophy">
                <Select value={sel.philosophy} onChange={(v) => set((c) => void (c.philosophy = v))} options={Object.entries(PHILOSOPHIES).map(([value, label]) => ({ value: value as Coach['philosophy'], label }))} />
              </Field>
              <Field label="Offensive playbook" tip={OFFENSE_STYLES[sel.offenseStyle].blurb}>
                <Select value={sel.offenseStyle} onChange={(v) => set((c) => void (c.offenseStyle = v))} options={Object.entries(OFFENSE_STYLES).map(([value, s]) => ({ value: value as Coach['offenseStyle'], label: s.name }))} />
              </Field>
              <Field label="Defensive playbook" tip={DEFENSE_STYLES[sel.defenseStyle].blurb}>
                <Select value={sel.defenseStyle} onChange={(v) => set((c) => void (c.defenseStyle = v))} options={Object.entries(DEFENSE_STYLES).map(([value, s]) => ({ value: value as Coach['defenseStyle'], label: s.name }))} />
              </Field>
              <Field label="Personality" tip="Up to two traits. They shape chemistry with other staff and a few small coaching effects.">
                <div className="chip-row">
                  {(Object.keys(TRAITS) as Trait[]).map((t) => (
                    <button key={t} type="button" className={`chip-toggle ${sel.traits.includes(t) ? 'on' : ''}`} title={TRAITS[t].blurb} onClick={() => toggleTrait(t)}>
                      {TRAITS[t].name}
                    </button>
                  ))}
                </div>
              </Field>
            </Section>
            <Section title="Training specialties">
              <p className="hint">Up to {MAX_SPECIALTIES}. A specialty only works while the coach holds its role (OC, DC or HC) in a career, and it grows with experience.</p>
              {sel.specialties.map((s, i) => (
                <div key={s.id} className="spec-row">
                  <Select
                    value={s.id}
                    onChange={(v) => set((c) => void (c.specialties[i].id = v))}
                    options={SPECIALTY_IDS.filter((id) => id === s.id || !sel.specialties.some((x) => x.id === id)).map((id) => ({ value: id, label: `${SPECIALTIES[id].role} · ${SPECIALTIES[id].name}` }))}
                  />
                  <NumberInput value={s.level} min={1} max={MAX_SPECIALTY_LEVEL} onChange={(v) => set((c) => void (c.specialties[i].level = v))} />
                  <IconButton icon="trash" tip="Remove" danger onClick={() => set((c) => void c.specialties.splice(i, 1))} />
                </div>
              ))}
              {sel.specialties.length < MAX_SPECIALTIES && (
                <Button
                  icon="plus"
                  kind="quiet"
                  onClick={() =>
                    set((c) => {
                      const free = SPECIALTY_IDS.find((id) => !c.specialties.some((x) => x.id === id) && c.roles.includes(SPECIALTIES[id].role)) ?? SPECIALTY_IDS.find((id) => !c.specialties.some((x) => x.id === id));
                      if (free) c.specialties.push({ id: free as SpecialtyId, level: 1 });
                    })
                  }
                >
                  Add specialty
                </Button>
              )}
              {sel.specialties.some((s) => !sel.roles.includes(SPECIALTIES[s.id].role)) && (
                <p className="hint warn">A specialty belongs to a role this coach cannot hold. It will not train anyone until that role is allowed.</p>
              )}
            </Section>
          </>
        ) : (
          <div className="page-pad muted">Select or create a coach.</div>
        )}
      </div>
    </div>
  );
}
