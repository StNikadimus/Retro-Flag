import { useEffect, useState } from 'react';
import { createProject, DEFAULT_KEY_COLORS, SLOT_LABELS } from '../../core/defaults';
import { download, pruneImages } from '../../core/images';
import { normalize, store } from '../../core/store';
import type { Project, SlotKey } from '../../core/types';
import { ATTRIBUTES } from '../../core/types';
import { useCurrent } from '../common';
import { Button, ColorInput, confirmDialog, Field, FilePick, IconButton, NumberInput, Section, TextInput, Toggle } from '../kit';

interface Version {
  name: string;
  size: number;
}

function VersionHistory() {
  const [list, setList] = useState<Version[] | null>(null);
  const [label, setLabel] = useState('');
  const load = () =>
    fetch('/api/history')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setList)
      .catch(() => setList(null));
  useEffect(() => void load(), []);

  const save = async () => {
    if (!(await store.saveNow())) return store.notify('The studio server is not running. Start it with npm run studio.', 'bad');
    await fetch('/api/history', { method: 'POST', body: JSON.stringify({ label }), headers: { 'content-type': 'application/json' } });
    setLabel('');
    store.notify('Version saved', 'good');
    void load();
  };

  const restore = async (v: Version) => {
    if (!(await confirmDialog(`Restore ${v.name.replace('.json', '')}?`, 'The current project is saved as a version first, then replaced by this one.', 'Restore version', true))) return;
    await store.saveNow();
    await fetch('/api/history', { method: 'POST', body: JSON.stringify({ label: 'before-restore' }), headers: { 'content-type': 'application/json' } });
    const r = await fetch(`/api/history/${encodeURIComponent(v.name)}`);
    if (!r.ok) return store.notify('That version could not be read', 'bad');
    store.load((await r.json()) as Project, { dirty: true });
    store.notify('Version restored', 'good');
    void load();
  };

  return (
    <>
      <div className="inline-add">
        <TextInput value={label} onChange={setLabel} placeholder="Version name (optional)" />
        <Button icon="save" onClick={() => void save()}>
          Save version
        </Button>
      </div>
      {list === null ? (
        <p className="hint">Version history needs the studio server (npm run studio).</p>
      ) : list.length ? (
        <ul className="versions">
          {list.map((v) => (
            <li key={v.name}>
              <span className="row-main">{v.name.replace('.json', '').replace(/_(\d\d)-(\d\d)-\d\d/, ' $1:$2').replace(/_/g, ' ')}</span>
              <span className="row-meta">{Math.round(v.size / 1024)} KB</span>
              <IconButton icon="history" tip="Restore this version" onClick={() => void restore(v)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">No versions yet. Save one before big changes.</p>
      )}
    </>
  );
}

export function ProjectSettings() {
  const { p } = useCurrent();
  const s = p.settings;
  const set = (fn: (d: Project) => void, merge?: string) => store.update(fn, merge);

  const openFile = async (f: File) => {
    try {
      const data = JSON.parse(await f.text()) as Project;
      if (!data.templates || !data.settings) throw new Error('not a studio project');
      if (!(await confirmDialog(`Open ${f.name}?`, 'It replaces the current project. Save a version first if you want to come back.', 'Open project', true))) return;
      store.load(normalize(data), { dirty: true });
      store.notify(`Opened ${f.name}`, 'good');
    } catch (e) {
      store.notify(`${f.name} is not a RETRO FLAG STUDIO project (${e instanceof Error ? e.message : e})`, 'bad');
    }
  };

  const rescale = async (max: number) => {
    if (max === s.ratingMax || max < 5) return;
    const ok = await confirmDialog(`Change the rating scale to 0–${max}?`, `Every current value, maximum and potential is converted from 0–${s.ratingMax} to 0–${max}.`, 'Convert ratings');
    if (!ok) return;
    set((d) => {
      const f = max / d.settings.ratingMax;
      for (const pl of d.players) {
        for (const [k] of ATTRIBUTES) {
          pl.attrs[k].cur = Math.round(pl.attrs[k].cur * f);
          pl.attrs[k].max = Math.round(pl.attrs[k].max * f);
        }
        pl.potential = Math.round(pl.potential * f);
      }
      d.settings.ratingMax = max;
    });
  };

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-pad settings-grid">
          <section>
            <h1 className="page-title">Project</h1>
            <Field label="Project name">
              <TextInput value={p.name} onChange={(v) => set((d) => void (d.name = v), 'pname')} />
            </Field>
            <Field label="Autosave" tip="Saves to studio-project/project.json a moment after each change">
              <Toggle value={s.autosave} onChange={(v) => set((d) => void (d.settings.autosave = v))} />
            </Field>
            <Field label="Rating scale" tip="Highest possible attribute value">
              <NumberInput value={s.ratingMax} min={5} max={1000} onChange={(v) => void rescale(v)} />
            </Field>
            <Field label="Portrait size" tip="The game's roster cards use 32 x 32">
              <NumberInput value={s.portraitSize} min={16} max={128} onChange={(v) => set((d) => void (d.settings.portraitSize = v))} />
            </Field>
            <h2 className="sub-title">Backup</h2>
            <div className="btn-row">
              <Button icon="export" onClick={() => download(`${p.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'project'}.retroflag.json`, JSON.stringify(p), 'application/json')}>
                Download project file
              </Button>
              <FilePick accept=".json,application/json" onFiles={(f) => void openFile(f[0])}>
                Open project file
              </FilePick>
            </div>
            <div className="btn-row">
              <Button
                kind="quiet"
                onClick={async () => {
                  if (!(await confirmDialog('Remove unused images?', 'Images no longer used by any frame, hairstyle or accessory are deleted. This also clears undo history.', 'Clean up', true))) return;
                  let n = 0;
                  const copy = structuredClone(p);
                  n = pruneImages(copy);
                  store.load(copy, { keepUi: true, dirty: true });
                  store.notify(`Removed ${n} unused images`, 'good');
                }}
              >
                Clean up unused images
              </Button>
              <Button
                kind="danger"
                onClick={async () => {
                  if (!(await confirmDialog('Start a new project?', 'The current project is saved as a version first, then replaced by a fresh project with the placeholder character.', 'New project', true))) return;
                  await store.saveNow();
                  await fetch('/api/history', { method: 'POST', body: JSON.stringify({ label: 'before-new-project' }), headers: { 'content-type': 'application/json' } }).catch(() => undefined);
                  store.load(createProject(), { dirty: true });
                }}
              >
                New project
              </Button>
            </div>
          </section>
          <section>
            <h1 className="page-title">Version history</h1>
            <VersionHistory />
          </section>
        </div>
      </div>
      <aside className="props" aria-label="Properties">
        <Section title="Key colours">
          <p className="hint">Paint your artwork with these exact colours. Each pair (base, shade) is recoloured per player and uniform; everything else stays as drawn.</p>
          {(Object.keys(DEFAULT_KEY_COLORS) as SlotKey[]).map((k) => (
            <div key={k} className="key-row">
              <span className="field-label">{SLOT_LABELS[k]}</span>
              <ColorInput value={s.keyColors[k].base} onChange={(v) => set((d) => void (d.settings.keyColors[k].base = v), `kc-${k}-b`)} />
              <ColorInput value={s.keyColors[k].shade} onChange={(v) => set((d) => void (d.settings.keyColors[k].shade = v), `kc-${k}-s`)} />
            </div>
          ))}
          <p className="hint warn-text">Changing a key colour does not repaint existing art; pixels in the old colour stop being recoloured.</p>
        </Section>
        <Section title="Animation events" open={false}>
          <div className="chips">
            {s.events.map((ev) => (
              <span key={ev} className="chip on">
                {ev}
                <button type="button" className="chip-x" aria-label={`Remove ${ev}`} onClick={() => set((d) => void (d.settings.events = d.settings.events.filter((x) => x !== ev)))}>
                  ×
                </button>
              </span>
            ))}
          </div>
          <p className="hint">Add new events from the Animation Studio.</p>
        </Section>
      </aside>
    </div>
  );
}
