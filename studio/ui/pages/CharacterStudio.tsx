import { PLAYER_ANIMS } from '../../../src/game/render/assetManifest';
import { LAYER_LABELS, placeholderTemplate, rebuildStandIn, STAND_IN_VERSION } from '../../core/defaults';
import { addImage, drawToImage, canvasOf, readPng, sliceStrip, uid } from '../../core/images';
import { renderFrame } from '../../core/render';
import { store } from '../../core/store';
import type { LayerKind, Project, Template } from '../../core/types';
import { VIRTUAL_LAYERS } from '../../core/types';
import { fullName, useCurrent } from '../common';
import { animTarget, FrameEditor, mutateTarget } from '../FrameEditor';
import { Button, confirmDialog, Field, FilePick, IconButton, ItemList, Section, Select, TextInput } from '../kit';
import { Sprite } from '../PixelCanvas';

export function animOptions(t: Template | null) {
  return Object.keys(t?.animations ?? {}).map((a) => ({ value: a, label: a.replace('_', ' ') }));
}

/** Fits an imported image into a frame: same size is used as is; others are pasted top-left (and cropped). */
function fitFrame(img: ImageData, w: number, h: number): ImageData {
  if (img.width === w && img.height === h) return img;
  return drawToImage(w, h, (ctx) => ctx.drawImage(canvasOf(img), 0, 0));
}

/** Imports a PNG into one layer: a single frame, or a strip that fills the animation's frames (adding frames as needed). */
export async function importIntoLayer(file: File, templateId: string, anim: string, frame: number, layer: LayerKind, playerId: string | null, owner: 'template' | 'override') {
  const img = await readPng(file);
  const t = store.state.project.templates.find((x) => x.id === templateId);
  const a = owner === 'override' ? store.state.project.players.find((x) => x.id === playerId)?.overrides[anim] : t?.animations[anim];
  if (!a) return;
  const isStrip = img.width >= a.frameW * 2 && img.width % a.frameW === 0;
  const parts = isStrip ? sliceStrip(img, a.frameW, a.frameH) : [fitFrame(img, a.frameW, a.frameH)];
  if (!isStrip && (img.width !== a.frameW || img.height !== a.frameH))
    store.notify(`${file.name} is ${img.width} x ${img.height}; the frame is ${a.frameW} x ${a.frameH}, so it was placed top-left`, 'info');
  store.update((d) =>
    mutateTarget(d, templateId, anim, playerId, owner, (an) => {
      parts.forEach((part, i) => {
        const fi = isStrip ? i : frame;
        while (an.frames.length <= fi) {
          const last = an.frames[an.frames.length - 1];
          an.frames.push({ id: uid('f_'), view: last?.view ?? 'side', layers: {}, events: [], points: { ...(last?.points ?? {}) }, box: last?.box });
        }
        an.frames[fi].layers[layer] = addImage(d, part);
      });
    }),
  );
  store.notify(isStrip ? `Imported ${parts.length} frames into ${layer}` : `Imported into ${layer}, frame ${frame + 1}`, 'good');
}

function DirectionPreviews() {
  const { p, template, previewPlayer, previewUniform } = useCurrent();
  if (!template) return null;
  const views: [string, string, number][] = [
    ['Side', 'idle', 0],
    ['Front', 'run_down', 1],
    ['Back', 'run_up', 1],
  ];
  return (
    <div className="dirs" aria-label="Directions">
      {views.map(([label, anim, f]) => (
        <button key={label} type="button" className="dir" onClick={() => store.setUi({ anim, frame: f })} data-tip={`Open ${anim.replace('_', ' ')}`}>
          <Sprite img={template.animations[anim] ? renderFrame(p, { template, anim, frame: f, player: previewPlayer, uniform: previewUniform, raw: !previewPlayer }) : null} scale={3} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

export function PreviewPlayerField() {
  const { p, ui } = useCurrent();
  return (
    <Field label="Preview as" tip="Show the template wearing a player's colours, hair and uniform">
      <Select
        value={ui.previewPlayerId ?? ''}
        onChange={(v) => store.setUi({ previewPlayerId: v || null, editOverride: false })}
        options={[{ value: '', label: 'Base template (key colours)' }, ...p.players.map((x) => ({ value: x.id, label: `#${x.number} ${fullName(x)}` }))]}
      />
    </Field>
  );
}

export function AnimFramePicker() {
  const { ui, template, previewPlayer } = useCurrent();
  const target = animTarget(template, ui.anim, previewPlayer, ui.editOverride);
  const n = target.frames.length;
  return (
    <>
      <Field label="Animation">
        <Select value={ui.anim} onChange={(v) => store.setUi({ anim: v, frame: 0 })} options={animOptions(template)} />
      </Field>
      <Field label="Frame">
        <span className="stepper">
          <IconButton icon="left" tip="Previous frame" shortcut="←" onClick={() => store.setUi({ frame: (ui.frame - 1 + n) % Math.max(1, n), playing: false })} disabled={n < 2} />
          <span className="stepper-val">
            {n ? (ui.frame % n) + 1 : 0} / {n}
          </span>
          <IconButton icon="right" tip="Next frame" shortcut="→" onClick={() => store.setUi({ frame: (ui.frame + 1) % Math.max(1, n), playing: false })} disabled={n < 2} />
        </span>
      </Field>
    </>
  );
}

function usedBy(p: Project, templateId: string) {
  return p.players.filter((x) => x.templateId === templateId).length;
}

export function CharacterStudio() {
  const { p, ui, template, previewPlayer } = useCurrent();
  const target = animTarget(template, ui.anim, previewPlayer, ui.editOverride);
  const frame = target.frames[ui.frame % Math.max(1, target.frames.length)];

  const moveLayer = (k: LayerKind, dir: -1 | 1) =>
    template &&
    store.update((d) => {
      const t = d.templates.find((x) => x.id === template.id)!;
      const i = t.layerOrder.indexOf(k);
      const j = i + dir;
      if (j < 0 || j >= t.layerOrder.length) return;
      [t.layerOrder[i], t.layerOrder[j]] = [t.layerOrder[j], t.layerOrder[i]];
    });

  const toggleLayer = (k: LayerKind) =>
    template &&
    store.update((d) => {
      const t = d.templates.find((x) => x.id === template.id)!;
      t.hiddenLayers = t.hiddenLayers.includes(k) ? t.hiddenLayers.filter((x) => x !== k) : [...t.hiddenLayers, k];
    });

  const clearLayer = () =>
    template &&
    frame &&
    store.update((d) =>
      mutateTarget(d, template.id, ui.anim, previewPlayer?.id ?? null, target.owner, (a) => {
        delete a.frames[ui.frame % a.frames.length].layers[ui.layer];
      }),
    );

  const deleteTemplate = async (id: string) => {
    const t = p.templates.find((x) => x.id === id)!;
    const n = usedBy(p, id);
    if (p.templates.length === 1) return store.notify('A project needs at least one body template', 'bad');
    if (n) return store.notify(`${n} players use "${t.name}". Move them to another template first.`, 'bad');
    if (!(await confirmDialog(`Delete "${t.name}"?`, 'Its frames and layers are removed. You can undo this.', 'Delete template', true))) return;
    store.update((d) => void (d.templates = d.templates.filter((x) => x.id !== id)));
    store.setUi({ templateId: p.templates.find((x) => x.id !== id)!.id });
  };

  return (
    <div className="page">
      <div className="page-main">
        <FrameEditor mode="paint" showPoints={false} />
        <DirectionPreviews />
      </div>
      <aside className="props" aria-label="Properties">
        <Section title="Body templates">
          <ItemList
            items={p.templates}
            selected={template?.id ?? null}
            onSelect={(id) => store.setUi({ templateId: id, frame: 0 })}
            render={(t) => (
              <>
                <span className="row-main">{t.name}</span>
                {t.placeholder && <span className="tag">Placeholder</span>}
                <span className="row-meta">{usedBy(p, t.id)}</span>
              </>
            )}
            addLabel="New from stand-in"
            onAdd={() => {
              let id = '';
              store.update((d) => {
                const t = placeholderTemplate(d, `Body template ${d.templates.length + 1} (placeholder)`);
                id = t.id;
                d.templates.push(t);
              });
              store.setUi({ templateId: id });
            }}
            onDuplicate={(id) => {
              let nid = '';
              store.update((d) => {
                const src = d.templates.find((x) => x.id === id)!;
                const copy: Template = { ...structuredClone(src), id: uid('tpl_'), name: `${src.name} copy` };
                nid = copy.id;
                d.templates.push(copy);
              });
              store.setUi({ templateId: nid });
            }}
            onDelete={(id) => void deleteTemplate(id)}
          />
          {template && (
            <>
              <Field label="Name">
                <TextInput value={template.name} onChange={(v) => store.update((d) => void (d.templates.find((x) => x.id === template.id)!.name = v), `tpl-name-${template.id}`)} />
              </Field>
              <Field label="Stand-in art" tip="Mark as finished once your own layers are imported">
                <Select
                  value={template.placeholder ? 'yes' : 'no'}
                  onChange={(v) => store.update((d) => void (d.templates.find((x) => x.id === template.id)!.placeholder = v === 'yes'))}
                  options={[
                    { value: 'yes', label: 'Placeholder' },
                    { value: 'no', label: 'Final artwork' },
                  ]}
                />
              </Field>
              {template.placeholder && (
                <>
                  {(template.standIn ?? 1) < STAND_IN_VERSION && (
                    <p className="hint warn-text">A better stand-in is available: separate head, arm, hand and leg layers, plus socks and pants stripes so every kit colour shows.</p>
                  )}
                  <Button
                    icon="magic"
                    onClick={async () => {
                      const ok = await confirmDialog(
                        `Rebuild the stand-in art of "${template.name}"?`,
                        'Every generated frame gets fresh stand-in layers. Animations, timing, events, points, players and teams are kept. Anything you painted on this template is replaced; you can undo this.',
                        'Rebuild stand-in',
                      );
                      if (!ok) return;
                      let n = 0;
                      store.update((d) => void (n = rebuildStandIn(d, d.templates.find((x) => x.id === template.id)!)));
                      store.notify(`Rebuilt ${n} frames`, 'good');
                    }}
                    tip="Regenerate the placeholder layers with the latest stand-in builder"
                  >
                    Rebuild stand-in art
                  </Button>
                </>
              )}
            </>
          )}
        </Section>

        <Section title="Preview">
          <PreviewPlayerField />
          <AnimFramePicker />
        </Section>

        <Section title="Layers" actions={<span className="sec-hint">top is drawn last</span>}>
          <ul className="layers">
            {[...(template?.layerOrder ?? [])].reverse().map((k) => {
              const virtual = VIRTUAL_LAYERS.includes(k);
              const has = virtual || !!frame?.layers[k];
              const hidden = template?.hiddenLayers.includes(k);
              return (
                <li key={k} className={`layer ${ui.layer === k ? 'sel' : ''} ${hidden ? 'off' : ''}`}>
                  <IconButton icon={hidden ? 'eyeOff' : 'eye'} tip={hidden ? 'Show layer' : 'Hide layer'} onClick={() => toggleLayer(k)} />
                  <button type="button" className="layer-name" onClick={() => store.setUi({ layer: k })}>
                    {LAYER_LABELS[k]}
                    {!has && <span className="layer-empty">empty</span>}
                  </button>
                  <IconButton icon="up" tip="Move up (drawn later)" onClick={() => moveLayer(k, 1)} />
                  <IconButton icon="down" tip="Move down (drawn earlier)" onClick={() => moveLayer(k, -1)} />
                </li>
              );
            })}
          </ul>
          {template && !VIRTUAL_LAYERS.includes(ui.layer) && (
            <div className="btn-row">
              <FilePick
                accept="image/png"
                tip="A frame-sized PNG replaces this frame's layer. A horizontal strip fills every frame of the animation."
                onFiles={(f) => void importIntoLayer(f[0], template.id, ui.anim, ui.frame, ui.layer, previewPlayer?.id ?? null, target.owner)}
              >
                Import PNG
              </FilePick>
              <Button icon="trash" kind="quiet" onClick={clearLayer} disabled={!frame?.layers[ui.layer] || !!target.readOnly}>
                Clear on this frame
              </Button>
            </div>
          )}
          <p className="hint">
            Paint with the key colours (below the canvas) so skin, hair, jersey and pants can be recoloured per player. Any other colour stays as drawn.
          </p>
        </Section>

        <Section title="Game animations" open={false}>
          <ul className="anim-check">
            {PLAYER_ANIMS.map((a) => {
              const n = template?.animations[a.name]?.frames.length ?? 0;
              return (
                <li key={a.name}>
                  <button type="button" className="linkish" onClick={() => store.setUi({ anim: a.name, frame: 0 })}>
                    {a.name.replace('_', ' ')}
                  </button>
                  <span className={n ? 'ok' : 'bad'}>{n ? `${n} frames` : 'missing'}</span>
                </li>
              );
            })}
          </ul>
        </Section>
      </aside>
    </div>
  );
}

