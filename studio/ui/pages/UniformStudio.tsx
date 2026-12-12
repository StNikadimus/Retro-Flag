import { useState } from 'react';
import { SLOT_LABELS } from '../../core/defaults';
import { uid } from '../../core/images';
import { effectiveSlotColor, renderFlag, renderFrame, SLOT_FALLBACK, kitTeamOf } from '../../core/render';
import { store } from '../../core/store';
import type { ColorMap, Player, SlotKey, Uniform } from '../../core/types';
import { fullName, useCurrent } from '../common';
import { FrameEditor } from '../FrameEditor';
import { Button, ColorInput, confirmDialog, Field, IconButton, ItemList, NumberInput, Section, Segmented, Select, TextInput, Toggle } from '../kit';
import { Sprite, usePlayback } from '../PixelCanvas';

const UNIFORM_SLOTS: SlotKey[] = ['jersey', 'jersey2', 'number', 'numberOutline', 'pants', 'pants2', 'socks', 'shoes', 'accessory'];

function KitPreview({ u, player }: { u: Uniform; player: Player | null }) {
  const { p, template: current } = useCurrent();
  const i = usePlayback(4, 8, true);
  const template = (player && p.templates.find((t) => t.id === player.templateId)) || current;
  if (!template) return null;
  return (
    <div className="kit-strip">
      {(['idle', 'run', 'run_down', 'run_up'] as const).map((anim) => (
        <div key={anim} className="kit-cell">
          <Sprite img={template.animations[anim] ? renderFrame(p, { template, anim, frame: i, player, uniform: u }) : null} scale={3} />
          <span>{anim.replace('_', ' ')}</span>
        </div>
      ))}
      <div className="kit-cell">
        <span className="flag-pair">
          <Sprite img={renderFlag(u, 'left')} scale={6} />
          <Sprite img={renderFlag(u, 'right')} scale={6} />
        </span>
        <span>flags</span>
      </div>
    </div>
  );
}

export function UniformStudio() {
  const { p, ui, previewPlayer } = useCurrent();
  const u = p.uniforms.find((x) => x.id === ui.uniformId) ?? p.uniforms[0] ?? null;
  const [palName, setPalName] = useState('');
  const [modelId, setModelId] = useState<string>('');
  const [showFlags, setShowFlags] = useState(true);
  // Preview on: the chosen player, else someone who wears this kit, else the preview player.
  const wearer = u ? p.players.find((pl) => pl.appearance.uniformId === u.id) : undefined;
  const model = p.players.find((x) => x.id === modelId) ?? wearer ?? previewPlayer ?? p.players[0] ?? null;
  const ownColors = model ? (Object.keys(model.appearance.colors) as SlotKey[]) : [];
  const set = (fn: (x: Uniform) => void, merge?: string) => u && store.update((d) => fn(d.uniforms.find((x) => x.id === u.id)!), merge);
  const setColor = (k: SlotKey, v: string | undefined) =>
    set((x) => {
      if (v) x.colors[k] = v;
      else delete x.colors[k];
    }, `uni-${k}`);
  const teams = u ? p.teams.filter((t) => t.uniformIds.includes(u.id)) : [];

  return (
    <div className="page">
      <div className="page-main">
        <FrameEditor mode="view" uniform={u} showFlags={showFlags} player={model} />
        {u && <KitPreview u={u} player={model} />}
      </div>
      <aside className="props" aria-label="Properties">
        <Section title="Preview">
          <Field label="Player">
            <Select
              value={model?.id ?? ''}
              onChange={setModelId}
              options={p.players.map((x) => ({ value: x.id, label: `#${x.number} ${fullName(x)}${kitTeamOf(p, x) ? `, ${kitTeamOf(p, x)!.abbr}` : ''}` }))}
            />
          </Field>
          <Field label="Show flags" tip="The game hangs two flags at the hips; hide them to see the pants">
            <Toggle value={showFlags} onChange={setShowFlags} />
          </Field>
          {ownColors.length > 0 && (
            <p className="hint warn-text">
              {model!.lastName} has personal colours for {ownColors.map((k) => SLOT_LABELS[k].toLowerCase()).join(', ')}, which show instead of this kit. Remove them in Player Manager, Custom colours.
            </p>
          )}
        </Section>
        <Section title="Uniform sets">
          <ItemList
            items={p.uniforms}
            selected={u?.id ?? null}
            onSelect={(id) => store.setUi({ uniformId: id })}
            render={(x) => (
              <>
                <span className="kit-dot" style={{ background: x.colors.jersey ?? '#888' }} />
                <span className="row-main">{x.name}</span>
                <span className="row-meta">{x.kind}</span>
              </>
            )}
            onAdd={() => {
              const id = uid('uni_');
              store.update((d) =>
                d.uniforms.push({
                  id,
                  name: `Uniform ${d.uniforms.length + 1}`,
                  kind: 'custom',
                  colors: { jersey: '#3d6b9e', jersey2: '#ffffff', pants: '#e9e2cc', number: '#ffffff', numberOutline: '#1d2f45', flag: '#ffd23f' },
                  number: { show: true, style: 'small', offset: { x: 0, y: 0 } },
                  flags: { left: '#ffd23f', right: '#ffd23f', secondary: '#ffffff', style: 'solid', offset: { x: 0, y: 0 } },
                }),
              );
              store.setUi({ uniformId: id });
            }}
            onDuplicate={(id) => {
              const nid = uid('uni_');
              store.update((d) => {
                const src = d.uniforms.find((x) => x.id === id)!;
                d.uniforms.push({ ...structuredClone(src), id: nid, name: `${src.name} copy`, kind: 'alternate' });
              });
              store.setUi({ uniformId: nid });
            }}
            onDelete={async (id) => {
              const x = p.uniforms.find((y) => y.id === id)!;
              const used = p.teams.filter((t) => t.uniformIds.includes(id));
              if (!(await confirmDialog(`Delete "${x.name}"?`, used.length ? `It is removed from ${used.map((t) => t.name).join(', ')}.` : 'You can undo this.', 'Delete uniform', true))) return;
              store.update((d) => {
                d.uniforms = d.uniforms.filter((y) => y.id !== id);
                for (const t of d.teams) {
                  t.uniformIds = t.uniformIds.filter((y) => y !== id);
                  if (t.activeUniformId === id) t.activeUniformId = t.uniformIds[0] ?? null;
                }
              });
              store.setUi({ uniformId: null });
            }}
          />
          {u && (
            <>
              <Field label="Name">
                <TextInput value={u.name} onChange={(v) => set((x) => void (x.name = v), `uni-name-${u.id}`)} />
              </Field>
              <Field label="Set">
                <Segmented
                  value={u.kind}
                  onChange={(v) => set((x) => void (x.kind = v))}
                  options={[
                    { value: 'home', label: 'Home' },
                    { value: 'away', label: 'Away' },
                    { value: 'alternate', label: 'Alt' },
                    { value: 'custom', label: 'Custom' },
                  ]}
                />
              </Field>
              <Field label="Worn by" wide tip="Tick a team to give it this uniform. A team's first uniform becomes its active one.">
                <div className="chips">
                  {p.teams.map((t) => {
                    const on = t.uniformIds.includes(u.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={`chip ${on ? 'on' : ''}`}
                        aria-pressed={on}
                        onClick={() =>
                          store.update((d) => {
                            const x = d.teams.find((y) => y.id === t.id)!;
                            x.uniformIds = on ? x.uniformIds.filter((y) => y !== u.id) : [...x.uniformIds, u.id];
                            if (!x.activeUniformId || !x.uniformIds.includes(x.activeUniformId)) x.activeUniformId = x.uniformIds[0] ?? null;
                          })
                        }
                      >
                        {t.name}
                        {on && t.activeUniformId === u.id ? ', active' : ''}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <p className="hint">{teams.length ? 'Players keep their own skin, hair and look.' : 'No team wears this yet. Teams without a uniform use their team colours.'}</p>
            </>
          )}
        </Section>

        {u && (
          <>
            <Section title="Colours">
              {UNIFORM_SLOTS.map((k) => (
                <Field key={k} label={SLOT_LABELS[k]}>
                  <ColorInput
                    value={u.colors[k]}
                    placeholder={effectiveSlotColor(u, k) ?? p.settings.keyColors[k].base}
                    onChange={(v) => setColor(k, v)}
                    onReset={() => setColor(k, undefined)}
                  />
                </Field>
              ))}
              <p className="hint">
                Shades are derived automatically. An empty colour follows another one: {(Object.entries(SLOT_FALLBACK) as [SlotKey, SlotKey][]).map(([k, f]) => `${SLOT_LABELS[k].toLowerCase()} follows ${SLOT_LABELS[f].toLowerCase()}`).join(', ')}.
              </p>
            </Section>

            <Section title="Jersey number">
              <Field label="Show number">
                <Toggle value={u.number.show} onChange={(v) => set((x) => void (x.number.show = v))} />
              </Field>
              <Field label="Style">
                <Segmented
                  value={u.number.style}
                  onChange={(v) => set((x) => void (x.number.style = v))}
                  options={[
                    { value: 'small', label: 'Small', tip: '3 x 5 digits' },
                    { value: 'large', label: 'Large', tip: '6 x 10 digits' },
                    { value: 'outlined', label: 'Outlined', tip: 'Small digits with an outline' },
                  ]}
                />
              </Field>
              <Field label="On side view" tip="Side-on players usually show no number; turn on to draw it there too">
                <Toggle value={!!u.number.side} onChange={(v) => set((x) => void (x.number.side = v))} />
              </Field>
              <Field label="Offset x / y" tip="Moves the number from each frame's number point">
                <NumberInput value={u.number.offset.x} min={-12} max={12} onChange={(v) => set((x) => void (x.number.offset.x = v), 'num-ox')} />
                <NumberInput value={u.number.offset.y} min={-12} max={12} onChange={(v) => set((x) => void (x.number.offset.y = v), 'num-oy')} />
              </Field>
            </Section>

            <Section title="Flags">
              <Field label="Left flag">
                <ColorInput value={u.flags.left} onChange={(v) => set((x) => void (x.flags.left = v), 'flag-l')} />
              </Field>
              <Field label="Right flag">
                <ColorInput value={u.flags.right} onChange={(v) => set((x) => void (x.flags.right = v), 'flag-r')} />
              </Field>
              <Field label="Design">
                <Segmented
                  value={u.flags.style}
                  onChange={(v) => set((x) => void (x.flags.style = v))}
                  options={[
                    { value: 'solid', label: 'Solid' },
                    { value: 'striped', label: 'Striped' },
                    { value: 'tipped', label: 'Tipped' },
                  ]}
                />
              </Field>
              {u.flags.style !== 'solid' && (
                <Field label="Second colour">
                  <ColorInput value={u.flags.secondary} onChange={(v) => set((x) => void (x.flags.secondary = v), 'flag-2')} />
                </Field>
              )}
              <p className="hint">The game draws one flag sprite per team (flag_home / flag_away), exported from the left flag. Flag positions are set per frame in Hitbox Editor.</p>
            </Section>

            <Section title="Palettes" open={false}>
              {p.palettes.map((pal) => (
                <div key={pal.id} className="pal-row">
                  <span className="pal-swatches">
                    {Object.values(pal.colors).map((c, i) => (
                      <span key={i} style={{ background: c }} />
                    ))}
                  </span>
                  <span className="row-main">{pal.name}</span>
                  <Button kind="quiet" onClick={() => set((x) => void (x.colors = { ...x.colors, ...pal.colors }))} tip="Apply these colours to the uniform">
                    Apply
                  </Button>
                  <IconButton icon="trash" tip="Delete palette" danger onClick={() => store.update((d) => void (d.palettes = d.palettes.filter((y) => y.id !== pal.id)))} />
                </div>
              ))}
              <div className="inline-add">
                <TextInput value={palName} onChange={setPalName} placeholder="Palette name" />
                <Button
                  icon="plus"
                  disabled={!palName.trim()}
                  onClick={() => {
                    const colors: ColorMap = { ...u.colors };
                    store.update((d) => d.palettes.push({ id: uid('pal_'), name: palName.trim(), colors }));
                    setPalName('');
                  }}
                  tip="Save this uniform's colours as a reusable palette"
                >
                  Save
                </Button>
              </div>
            </Section>

          </>
        )}
      </aside>
    </div>
  );
}
