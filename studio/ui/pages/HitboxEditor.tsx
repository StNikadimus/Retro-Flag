import { useState } from 'react';
import { autoPoints, POINTS } from '../../core/points';
import { renderFrameData } from '../../core/render';
import { store } from '../../core/store';
import type { Animation } from '../../core/types';
import { useCurrent } from '../common';
import { animTarget, FrameEditor, mutateTarget } from '../FrameEditor';
import { Button, confirmDialog, Field, IconButton, NumberInput, Section, Segmented, TextInput } from '../kit';
import { usePlayback } from '../PixelCanvas';
import { AnimFramePicker, PreviewPlayerField } from './CharacterStudio';

export function HitboxEditor() {
  const { p, ui, template, previewPlayer } = useCurrent();
  const [mode, setMode] = useState<'points' | 'box'>('points');
  const [custom, setCustom] = useState('');
  const target = animTarget(template, ui.anim, previewPlayer, ui.editOverride);
  const n = target.frames.length;
  const playIndex = usePlayback(n, target.anim?.fps ?? 8, ui.playing, ui.frame);
  const cur = ui.playing ? playIndex : ui.frame % Math.max(1, n);
  const frame = target.frames[cur];
  const ro = !!target.readOnly;
  const edit = (fn: (a: Animation) => void, merge?: string) =>
    template && store.update((d) => mutateTarget(d, template.id, ui.anim, previewPlayer?.id ?? null, target.owner, fn), merge);
  const keys = [...POINTS.map((q) => q.key), ...Object.keys(frame?.points ?? {}).filter((k) => !POINTS.some((q) => q.key === k))];

  const autodetect = async (all: boolean) => {
    if (!template || !target.anim) return;
    if (!(await confirmDialog(all ? `Detect points on every frame of ${ui.anim}?` : 'Detect points on this frame?', 'Points and the collision box are guessed from the key colours and replace the current ones. You can undo this.', 'Detect points'))) return;
    const a = target.anim;
    edit((an) => {
      an.frames.forEach((f, i) => {
        if (!all && i !== cur) return;
        const img = renderFrameData(p, { template, anim: ui.anim, frame: i, raw: true }, f, a.frameW, a.frameH);
        const g = autoPoints(p, img);
        const customPts = Object.fromEntries(Object.entries(f.points).filter(([k]) => !POINTS.some((q) => q.key === k)));
        f.points = { ...g.points, ...customPts };
        if (g.box) f.box = g.box;
      });
    });
  };

  const copyToAll = (key: string) => {
    const pt = frame?.points[key];
    if (!pt) return;
    edit((an) => an.frames.forEach((f) => void (f.points[key] = { ...pt })));
    store.notify(`Copied ${key} to all ${n} frames`, 'good');
  };

  return (
    <div className="page">
      <div className="page-main">
        <FrameEditor mode={ro ? 'view' : mode} showFlags showPoints frameIndex={cur} />
        <div className="dirs">
          <IconButton icon={ui.playing ? 'pause' : 'play'} tip={ui.playing ? 'Pause' : 'Play with overlays'} shortcut="Space" active={ui.playing} onClick={() => store.setUi({ playing: !ui.playing, frame: cur })} />
          <span className="editor-note">
            {ro ? target.readOnly : mode === 'points' ? 'Click to place the selected point, or drag any point.' : 'Drag on the canvas to draw the collision box.'}
          </span>
        </div>
      </div>
      <aside className="props" aria-label="Properties">
        <Section title="Frame">
          <PreviewPlayerField />
          <AnimFramePicker />
          <Field label="Edit">
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'points', label: 'Points' },
                { value: 'box', label: 'Collision box' },
              ]}
            />
          </Field>
        </Section>
        <Section title="Attachment points">
          <ul className="pt-list">
            {keys.map((k) => {
              const meta = POINTS.find((q) => q.key === k);
              const pt = frame?.points[k];
              return (
                <li key={k} className={ui.point === k ? 'sel' : ''}>
                  <button type="button" className="pt-name" onClick={() => (setMode('points'), store.setUi({ point: k }))} data-tip={meta?.tip ?? 'Custom point'}>
                    <span className="pt-dot" style={{ background: meta?.color ?? '#9fe870' }} />
                    {meta?.label ?? k}
                  </button>
                  {pt ? (
                    <span className="pt-xy">
                      <NumberInput value={pt.x} min={-8} max={64} onChange={(v) => edit((an) => void (an.frames[cur].points[k] = { ...an.frames[cur].points[k], x: v }), `ptx-${k}-${cur}`)} />
                      <NumberInput value={pt.y} min={-8} max={64} onChange={(v) => edit((an) => void (an.frames[cur].points[k] = { ...an.frames[cur].points[k], y: v }), `pty-${k}-${cur}`)} />
                    </span>
                  ) : (
                    <span className="faint">not set</span>
                  )}
                  <IconButton icon="copy" tip="Copy to every frame" onClick={() => copyToAll(k)} disabled={!pt || ro} />
                  <IconButton icon="close" tip="Remove from this frame" onClick={() => edit((an) => void delete an.frames[cur].points[k])} disabled={!pt || ro} />
                </li>
              );
            })}
          </ul>
          <div className="inline-add">
            <TextInput value={custom} onChange={setCustom} placeholder="custom point name" />
            <Button
              icon="plus"
              disabled={!custom.trim() || ro}
              onClick={() => {
                const k = custom.trim().replace(/\s+/g, '_');
                store.setUi({ point: k });
                setMode('points');
                setCustom('');
                store.notify(`Click the canvas to place ${k}`, 'info');
              }}
            >
              Add
            </Button>
          </div>
        </Section>
        <Section title="Collision box">
          {frame?.box ? (
            <Field label="x, y, w, h">
              {(['x', 'y', 'w', 'h'] as const).map((k) => (
                <NumberInput key={k} value={frame.box![k]} min={0} max={64} onChange={(v) => edit((an) => void (an.frames[cur].box = { ...an.frames[cur].box!, [k]: v }), `box-${k}-${cur}`)} />
              ))}
            </Field>
          ) : (
            <p className="hint">No box on this frame. Switch to Collision box and drag on the canvas.</p>
          )}
          <Button
            onClick={() => {
              const b = frame?.box;
              if (!b) return;
              edit((an) => an.frames.forEach((f) => void (f.box = { ...b })));
            }}
            disabled={!frame?.box || ro}
          >
            Copy box to every frame
          </Button>
        </Section>
        <Section title="Detect automatically">
          <p className="hint">Guesses ground, head, number, shoulder, waist, flags, hands and the box from the key colours of each frame.</p>
          <div className="btn-row">
            <Button icon="magic" onClick={() => void autodetect(false)} disabled={ro}>
              This frame
            </Button>
            <Button icon="magic" onClick={() => void autodetect(true)} disabled={ro}>
              Every frame
            </Button>
          </div>
        </Section>
      </aside>
    </div>
  );
}
