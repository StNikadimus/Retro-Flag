import { useEffect, useRef, useState } from 'react';
import { PLAYER_ANIMS } from '../../../src/game/render/assetManifest';
import { addImage, downloadPng, joinStrip, readPng, sliceStrip, uid } from '../../core/images';
import { renderFrameData } from '../../core/render';
import { store } from '../../core/store';
import type { Animation, Frame } from '../../core/types';
import { fullName, useCurrent } from '../common';
import { animTarget, FrameEditor, mutateTarget } from '../FrameEditor';
import { Button, confirmDialog, Field, FilePick, IconButton, NumberInput, Section, Select, TextInput, Toggle } from '../kit';
import { Sprite, usePlayback } from '../PixelCanvas';
import { importIntoLayer, PreviewPlayerField } from './CharacterStudio';

const GAME_ANIMS = new Set<string>(PLAYER_ANIMS.map((a) => a.name));

function Timeline({ playIndex }: { playIndex: number }) {
  const { p, ui, template, previewPlayer, previewUniform } = useCurrent();
  const target = animTarget(template, ui.anim, previewPlayer, ui.editOverride);
  const dragFrom = useRef<number | null>(null);
  const n = target.frames.length;
  const cur = ui.playing ? playIndex : ui.frame % Math.max(1, n);
  const ro = !!target.readOnly || !template;
  const edit = (fn: (a: Animation) => void) => template && store.update((d) => mutateTarget(d, template.id, ui.anim, previewPlayer?.id ?? null, target.owner, fn));

  const addFrame = (dup: boolean) => {
    edit((a) => {
      const src = a.frames[cur];
      const f: Frame = dup && src ? { ...structuredClone(src), id: uid('f_') } : { id: uid('f_'), view: src?.view ?? 'side', layers: {}, events: [], points: { ...(src?.points ?? {}) }, box: src?.box };
      a.frames.splice(cur + 1, 0, f);
    });
    store.setUi({ frame: cur + 1, playing: false });
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= n || from === to) return;
    edit((a) => {
      const [f] = a.frames.splice(from, 1);
      a.frames.splice(to, 0, f);
    });
    store.setUi({ frame: to });
  };
  const del = () => {
    if (n <= 1) return store.notify('An animation needs at least one frame', 'bad');
    edit((a) => void a.frames.splice(cur, 1));
    store.setUi({ frame: Math.max(0, cur - 1) });
  };

  return (
    <div className="timeline" aria-label="Timeline">
      <div className="tl-bar">
        <IconButton icon={ui.playing ? 'pause' : 'play'} tip={ui.playing ? 'Pause' : 'Play'} shortcut="Space" onClick={() => store.setUi({ playing: !ui.playing, frame: cur })} active={ui.playing} />
        <span className="tl-title">
          {ui.anim.replace('_', ' ')}: {n} frames at {target.anim?.fps ?? 0} fps{target.anim?.loop ? ', looping' : ''}
        </span>
        <span className="grow" />
        <IconButton icon="plus" tip="Add empty frame after this one" onClick={() => addFrame(false)} disabled={ro} />
        <IconButton icon="copy" tip="Duplicate this frame" onClick={() => addFrame(true)} disabled={ro} />
        <IconButton icon="left" tip="Move frame earlier" onClick={() => move(cur, cur - 1)} disabled={ro || cur === 0} />
        <IconButton icon="right" tip="Move frame later" onClick={() => move(cur, cur + 1)} disabled={ro || cur >= n - 1} />
        <IconButton icon="trash" tip="Delete this frame" danger onClick={del} disabled={ro || n <= 1} />
      </div>
      <div className="tl-frames" role="listbox" aria-label="Frames">
        {template &&
          target.frames.map((f, i) => (
            <button
              key={f.id + i}
              type="button"
              role="option"
              aria-selected={i === cur}
              className={`tl-frame ${i === cur ? 'sel' : ''}`}
              draggable={!ro}
              onDragStart={() => (dragFrom.current = i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dragFrom.current !== null && move(dragFrom.current, i)}
              onClick={() => store.setUi({ frame: i, playing: false })}
            >
              <Sprite
                img={renderFrameData(p, { template, anim: ui.anim, frame: i, player: previewPlayer, uniform: previewUniform, raw: ui.showKeyColors || !previewPlayer, hidden: template.hiddenLayers }, f, target.anim!.frameW, target.anim!.frameH, target.flipX)}
                scale={2}
              />
              <span className="tl-num">{i + 1}</span>
              {f.events.length > 0 && <span className="tl-ev" data-tip={f.events.join(', ')} />}
            </button>
          ))}
      </div>
    </div>
  );
}

export function AnimationStudio() {
  const { p, ui, template, previewPlayer, previewUniform } = useCurrent();
  const target = animTarget(template, ui.anim, previewPlayer, ui.editOverride);
  const a = target.anim;
  const n = target.frames.length;
  const playIndex = usePlayback(n, a?.fps ?? 8, ui.playing, ui.frame);
  const cur = ui.playing ? playIndex : ui.frame % Math.max(1, n);
  const frame = target.frames[cur];
  const [newEvent, setNewEvent] = useState('');
  const [newAnim, setNewAnim] = useState('');

  // Leaving the page stops playback.
  useEffect(() => () => store.setUi({ playing: false }), []);
  const edit = (fn: (an: Animation) => void, merge?: string) =>
    template && store.update((d) => mutateTarget(d, template.id, ui.anim, previewPlayer?.id ?? null, target.owner, fn), merge);
  const hasOverride = !!(previewPlayer && previewPlayer.overrides[ui.anim]);

  const toggleEvent = (ev: string) =>
    edit((an) => {
      const f = an.frames[cur];
      if (!f) return;
      f.events = f.events.includes(ev) ? f.events.filter((x) => x !== ev) : [...f.events, ev];
    });

  const exportStrip = () => {
    if (!template || !a) return;
    const imgs = target.frames.map((f) => renderFrameData(p, { template, anim: ui.anim, frame: 0, player: previewPlayer, uniform: previewUniform, raw: !previewPlayer }, f, a.frameW, a.frameH, target.flipX));
    downloadPng(`${previewPlayer ? previewPlayer.lastName.toLowerCase() + '_' : ''}${ui.anim}.png`, joinStrip(imgs, a.frameW, a.frameH));
  };

  const importFlat = async (file: File) => {
    if (!template || !a) return;
    const img = await readPng(file);
    if (img.height !== a.frameH || img.width % a.frameW) {
      return store.notify(`The sheet must be ${a.frameH} px tall and a multiple of ${a.frameW} px wide (got ${img.width} x ${img.height})`, 'bad');
    }
    const parts = sliceStrip(img, a.frameW, a.frameH);
    const ok = await confirmDialog(
      `Replace ${ui.anim} with ${parts.length} frames?`,
      'Each frame becomes one image in the body layer; existing layers of this animation are removed. Points and events are kept where frames line up. Use "Import PNG" in a layer to import layer by layer instead.',
      'Replace frames',
      true,
    );
    if (!ok) return;
    store.update((d) =>
      mutateTarget(d, template.id, ui.anim, previewPlayer?.id ?? null, target.owner, (an) => {
      const old = an.frames;
      an.frames = parts.map((part, i) => ({
        id: uid('f_'),
        view: old[i]?.view ?? old[0]?.view ?? 'side',
        layers: { body: addImage(d, part) },
        events: old[i]?.events ?? [],
        points: { ...(old[i]?.points ?? old[0]?.points ?? {}) },
        box: old[i]?.box ?? old[0]?.box,
      }));
      }),
    );
  };

  return (
    <div className="page with-timeline">
      <div className="page-main">
        <FrameEditor mode="paint" frameIndex={cur} />
      </div>
      <aside className="props" aria-label="Properties">
        <Section title="Animation">
          <Field label="Animation">
            <Select
              value={ui.anim}
              onChange={(v) => store.setUi({ anim: v, frame: 0, playing: false })}
              options={Object.keys(template?.animations ?? {}).map((k) => ({ value: k, label: `${k.replace('_', ' ')}${GAME_ANIMS.has(k) ? '' : ' (extra)'}` }))}
            />
          </Field>
          {a && (
            <>
              <Field label="Speed (fps)">
                <NumberInput value={a.fps} min={1} max={60} onChange={(v) => edit((an) => void (an.fps = v), `fps-${ui.anim}`)} />
              </Field>
              <Field label="Loop">
                <Toggle value={a.loop} onChange={(v) => edit((an) => void (an.loop = v))} />
              </Field>
              <Field label="Frame size" tip="Fixed per animation so every template stays compatible with the game">
                <span className="ro">
                  {a.frameW} x {a.frameH}
                </span>
              </Field>
              <Field label="Generated from" tip="Reuse another animation's frames, optionally mirrored, instead of drawing new ones">
                <Select
                  value={a.variantOf?.anim ?? ''}
                  onChange={(v) => edit((an) => void (an.variantOf = v ? { anim: v, flipX: an.variantOf?.flipX ?? true } : null))}
                  options={[{ value: '', label: 'Its own frames' }, ...Object.keys(template?.animations ?? {}).filter((k) => k !== ui.anim).map((k) => ({ value: k, label: k.replace('_', ' ') }))]}
                />
              </Field>
              {a.variantOf && (
                <Field label="Mirror">
                  <Toggle value={a.variantOf.flipX} onChange={(v) => edit((an) => void (an.variantOf = { ...an.variantOf!, flipX: v }))} />
                </Field>
              )}
            </>
          )}
          <div className="inline-add">
            <TextInput value={newAnim} onChange={setNewAnim} placeholder="new_animation_name" />
            <Button
              icon="plus"
              disabled={!newAnim.trim() || !template || !!template.animations[newAnim.trim()]}
              onClick={() => {
                const name = newAnim.trim().toLowerCase().replace(/\s+/g, '_');
                store.update((d) => {
                  const t = d.templates.find((x) => x.id === template!.id)!;
                  const base = t.animations.idle;
                  t.animations[name] = { name, fps: 8, loop: true, frameW: base?.frameW ?? 24, frameH: base?.frameH ?? 32, frames: base ? structuredClone(base.frames).map((f) => ({ ...f, id: uid('f_') })) : [], variantOf: null };
                });
                store.setUi({ anim: name, frame: 0 });
                setNewAnim('');
              }}
            >
              Add
            </Button>
          </div>
          {template && !GAME_ANIMS.has(ui.anim) && (
            <Button
              icon="trash"
              kind="danger"
              onClick={async () => {
                if (!(await confirmDialog(`Delete the "${ui.anim}" animation?`, 'Extra animations are not exported to the game. You can undo this.', 'Delete', true))) return;
                store.update((d) => void delete d.templates.find((x) => x.id === template.id)!.animations[ui.anim]);
                store.setUi({ anim: 'idle', frame: 0 });
              }}
            >
              Delete animation
            </Button>
          )}
        </Section>

        <Section title="Player variation">
          <PreviewPlayerField />
          {previewPlayer ? (
            <>
              <p className="hint">
                {hasOverride
                  ? `${fullName(previewPlayer)} has a custom ${ui.anim}. Changes to the shared animation no longer reach this player for ${ui.anim}.`
                  : `${fullName(previewPlayer)} uses the shared ${ui.anim}, recoloured with their look. Updating the shared animation updates them automatically.`}
              </p>
              {hasOverride ? (
                <>
                  <Field label="Editing">
                    <Select
                      value={ui.editOverride ? 'custom' : 'shared'}
                      onChange={(v) => store.setUi({ editOverride: v === 'custom' })}
                      options={[
                        { value: 'shared', label: 'Shared animation' },
                        { value: 'custom', label: `Custom for ${previewPlayer.lastName}` },
                      ]}
                    />
                  </Field>
                  <Button
                    kind="danger"
                    onClick={async () => {
                      if (!(await confirmDialog(`Remove ${previewPlayer.lastName}'s custom ${ui.anim}?`, 'The player goes back to the shared animation. You can undo this.', 'Use shared animation', true))) return;
                      store.update((d) => void delete d.players.find((x) => x.id === previewPlayer.id)!.overrides[ui.anim]);
                      store.setUi({ editOverride: false });
                    }}
                  >
                    Use shared animation
                  </Button>
                </>
              ) : (
                <Button
                  icon="copy"
                  disabled={!template?.animations[ui.anim]}
                  onClick={() => {
                    store.update((d) => {
                      const t = d.templates.find((x) => x.id === template!.id)!;
                      const pl = d.players.find((x) => x.id === previewPlayer.id)!;
                      pl.overrides[ui.anim] = structuredClone(t.animations[ui.anim]);
                    });
                    store.setUi({ editOverride: true });
                  }}
                  tip="Copy the shared frames so this player can have a different version"
                >
                  Make a custom copy
                </Button>
              )}
            </>
          ) : (
            <p className="hint">Pick a player to see their generated version of this animation, or to give them a custom one.</p>
          )}
        </Section>

        <Section title={`Events on frame ${cur + 1}`}>
          <div className="chips">
            {p.settings.events.map((ev) => (
              <button key={ev} type="button" className={`chip ${frame?.events.includes(ev) ? 'on' : ''}`} onClick={() => toggleEvent(ev)} disabled={!frame || !!target.readOnly} aria-pressed={frame?.events.includes(ev)}>
                {ev.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
          <div className="inline-add">
            <TextInput value={newEvent} onChange={setNewEvent} placeholder="new event name" />
            <Button
              icon="plus"
              disabled={!newEvent.trim()}
              onClick={() => {
                const ev = newEvent.trim().toLowerCase().replace(/\s+/g, '_');
                store.update((d) => {
                  if (!d.settings.events.includes(ev)) d.settings.events.push(ev);
                });
                toggleEvent(ev);
                setNewEvent('');
              }}
            >
              Add
            </Button>
          </div>
          {frame && (
            <Field label="View" tip="Which way the player faces on this frame (picks the hairstyle and accessory image)">
              <Select
                value={frame.view}
                onChange={(v) => edit((an) => void (an.frames[cur].view = v))}
                options={[
                  { value: 'side', label: 'Side' },
                  { value: 'front', label: 'Front' },
                  { value: 'back', label: 'Back' },
                ]}
              />
            </Field>
          )}
        </Section>

        <Section title="Sprite sheet">
          {a && template && (
            <div className="sheet">
              <Sprite
                img={joinStrip(
                  target.frames.map((f) => renderFrameData(p, { template, anim: ui.anim, frame: 0, player: previewPlayer, uniform: previewUniform, raw: !previewPlayer }, f, a.frameW, a.frameH, target.flipX)),
                  a.frameW,
                  a.frameH,
                )}
                scale={2}
              />
            </div>
          )}
          <div className="btn-row">
            <Button icon="export" onClick={exportStrip} disabled={!a}>
              Download PNG strip
            </Button>
            <FilePick accept="image/png" onFiles={(f) => void importFlat(f[0])} tip="Replace all frames with a flat (single layer) sprite strip">
              Import flat strip
            </FilePick>
            {template && (
              <FilePick
                accept="image/png"
                onFiles={(f) => void importIntoLayer(f[0], template.id, ui.anim, cur, ui.layer, previewPlayer?.id ?? null, target.owner)}
                tip={`Import a strip into the ${ui.layer} layer of every frame`}
              >
                Import into {ui.layer}
              </FilePick>
            )}
          </div>
        </Section>
      </aside>
      <Timeline playIndex={playIndex} />
    </div>
  );
}
