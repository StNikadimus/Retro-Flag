import { useMemo, useState } from 'react';
import { buildCoachExport, buildPlayExport, buildPoolExport, buildRosterExport, DEFAULT_EXPORT, draftTiersOf, type ExportFile, type ExportOptions } from '../../core/exporter';
import { ATTR_KEYS } from '../../../src/game/career/config';
import { overallFrom } from '../../../src/game/career/pool';
import { store } from '../../core/store';
import { validate } from '../../core/validate';
import { useCurrent } from '../common';
import { Icon } from '../icons';
import { Button, confirmDialog, Field, Section, Toggle } from '../kit';
import { Sprite } from '../PixelCanvas';

interface Result {
  written: string[];
  skipped: string[];
  backedUp: string[];
  backupFolder: string | null;
}

export function ExportCenter() {
  const { p } = useCurrent();
  const [teamIds, setTeamIds] = useState<string[]>(p.rosters.filter((r) => r.side).map((r) => r.id));
  const [opts, setOpts] = useState<ExportOptions>(DEFAULT_EXPORT);
  const [pool, setPool] = useState(true);
  const [coachLib, setCoachLib] = useState(true);
  const [playLib, setPlayLib] = useState(true);
  const [files, setFiles] = useState<ExportFile[] | null>(null);
  const [existing, setExisting] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const issues = useMemo(() => validate(p), [p]);
  const errors = issues.filter((i) => i.level === 'error');

  const build = async () => {
    setBusy(true);
    setResult(null);
    try {
      const list = [...p.rosters.filter((r) => teamIds.includes(r.id)).flatMap((r) => buildRosterExport(p, r, opts)), ...(pool ? buildPoolExport(p) : []), ...(coachLib ? buildCoachExport(p) : []), ...(playLib ? buildPlayExport(p) : [])];
      setFiles(list);
      const r = await fetch('/api/export/check', { method: 'POST', body: JSON.stringify({ paths: list.map((f) => f.path) }), headers: { 'content-type': 'application/json' } });
      if (!r.ok) throw new Error('check failed');
      const j = (await r.json()) as { existing: string[]; invalid: string[] };
      setExisting(j.existing);
      if (j.invalid.length) store.notify(`${j.invalid.length} paths are outside public/assets and will be skipped`, 'bad');
    } catch {
      store.notify('The studio server is not running, so files cannot be checked or written. Start it with npm run studio.', 'bad');
    } finally {
      setBusy(false);
    }
  };

  const write = async () => {
    if (!files) return;
    let overwrite = false;
    if (existing.length) {
      const choice = await confirmDialog(
        `Replace ${existing.length} existing files?`,
        <>
          These files already exist in public/. Each one is copied to studio-project/export-backups before it is replaced, so your current art can be restored.
          <ul>
            {existing.slice(0, 12).map((x) => (
              <li key={x}>{x}</li>
            ))}
            {existing.length > 12 && <li>and {existing.length - 12} more</li>}
          </ul>
        </>,
        `Back up and replace ${existing.length} files`,
        true,
      );
      if (!choice) {
        const onlyNew = await confirmDialog('Write only the new files?', `${files.length - existing.length} files do not exist yet. Existing files stay untouched.`, 'Write new files only');
        if (!onlyNew) return;
      } else overwrite = true;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ overwrite, files: files.map((f) => ({ path: f.path, base64: f.base64, text: f.text })) }),
      });
      const j = (await r.json()) as Result & { error?: string };
      if (!r.ok) throw new Error(j.error);
      setResult(j);
      setExisting([]);
      store.notify(`Exported ${j.written.length} files to public/`, 'good');
    } catch (e) {
      store.notify(`Export failed: ${e instanceof Error ? e.message : e}`, 'bad');
    } finally {
      setBusy(false);
    }
  };

  const groups = files ? [...new Set(files.map((f) => f.group))] : [];
  const toggle = (k: keyof ExportOptions) => (v: boolean) => {
    setOpts({ ...opts, [k]: v });
    setFiles(null);
  };

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-pad">
          <h1 className="page-title">Export to RETRO FLAG</h1>
          <p className="page-sub">Writes sprite sheets, portraits, flags and team data into public/assets using the game's own file names. The game picks them up on its next reload.</p>
          <div className="btn-row">
            <Button kind={files ? 'normal' : 'primary'} icon="preview" onClick={() => void build()} disabled={busy || (!teamIds.length && !pool && !coachLib && !playLib)}>
              {files ? 'Rebuild preview' : 'Build preview'}
            </Button>
            {files && (
              <Button kind="primary" icon="export" onClick={() => void write()} disabled={busy || !files.length}>
                Write {files.length} files
              </Button>
            )}
          </div>
          {errors.length > 0 && (
            <div className="callout bad">
              <Icon name="warn" />
              <span>
                {errors.length} problems would export incorrectly (first: {errors[0].where}, {errors[0].text}).{' '}
                <button type="button" className="linkish" onClick={() => store.setUi({ page: 'preview' })}>
                  See all checks
                </button>
              </span>
            </div>
          )}
          {result && (
            <div className="callout good">
              <Icon name="check" />
              <span>
                Wrote {result.written.length} files{result.skipped.length ? `, skipped ${result.skipped.length} existing` : ''}.
                {result.backupFolder && ` Previous versions of ${result.backedUp.length} files are in ${result.backupFolder}.`}
              </span>
            </div>
          )}
        </div>
        {files &&
          groups.map((g) => (
            <section key={g} className="exp-group">
              <h2>
                {g} <span className="faint">{files.filter((f) => f.group === g).length}</span>
              </h2>
              <div className="exp-files">
                {files
                  .filter((f) => f.group === g)
                  .map((f) => (
                    <div key={f.path} className={`exp-file ${existing.includes(f.path) ? 'exists' : ''}`}>
                      {f.preview ? <Sprite img={f.preview} scale={f.preview.width > 100 ? 1 : 2} /> : <span className="exp-json">JSON</span>}
                      <span className="exp-path">{f.path.replace('assets/', '')}</span>
                      <span className="exp-tags">
                        {existing.includes(f.path) && <span className="tag">replaces existing</span>}
                        {!f.usedByGame && <span className="tag muted">stored for later</span>}
                      </span>
                    </div>
                  ))}
              </div>
            </section>
          ))}
      </div>
      <aside className="props" aria-label="Properties">
        <Section title="Game rosters">
          {p.rosters.filter((r) => r.side).map((r) => (
            <Field key={r.id} label={r.name} tip={`Plays as ${p.teams.find((t) => t.id === r.teamId)?.name ?? 'no team yet'}`}>
              <Toggle
                value={teamIds.includes(r.id)}
                onChange={(v) => {
                  setTeamIds(v ? [...teamIds, r.id] : teamIds.filter((x) => x !== r.id));
                  setFiles(null);
                }}
                label={`as ${r.side}`}
              />
            </Field>
          ))}
          {!p.rosters.some((r) => r.side) && <p className="hint">No roster is set to a game side yet. Set one up in Teams &amp; rosters.</p>}
          <p className="hint">The game reads one roster per side. Each plays in its chosen team's name and kits.</p>
        </Section>
        <Section title="Career mode">
          <Field label="Player Library for career mode" tip="data/player_pool.json and sprites/portraits/pool/{id}.png: every finished player and team identity. Career starting players and the draft come from this file.">
            <Toggle
              value={pool}
              onChange={(v) => {
                setPool(v);
                setFiles(null);
              }}
              label={`${p.players.filter((x) => !x.unfinished).length} players`}
            />
          </Field>
          <DraftTiersField />
          <Field label="Coach Library for career mode" tip="data/coach_library.json: every coach. Careers pick their HC, OC and DC from this file and keep their own progress.">
            <Toggle
              value={coachLib}
              onChange={(v) => {
                setCoachLib(v);
                setFiles(null);
              }}
              label={`${p.coaches.filter((c) => !c.unfinished).length} coaches`}
            />
          </Field>
          <Field label="Play library" tip="data/play_library.json: the plays drawn in Play Maker. The game adds them after its own plays; plays with problems stay out.">
            <Toggle
              value={playLib}
              onChange={(v) => {
                setPlayLib(v);
                setFiles(null);
              }}
              label={`${p.plays.length} plays`}
            />
          </Field>
        </Section>
        <Section title="Include">
          <Field label="Team sprite set" tip="sprites/players/{side}/*.png, rendered from the kit model. The game draws every player of the team with it.">
            <Toggle value={opts.teamSprites} onChange={toggle('teamSprites')} />
          </Field>
          <Field label="Portraits" tip="sprites/portraits/{side}/{number}.png, used by the roster screen">
            <Toggle value={opts.portraits} onChange={toggle('portraits')} />
          </Field>
          <Field label="Flags" tip="sprites/flag_{side}.png">
            <Toggle value={opts.flags} onChange={toggle('flags')} />
          </Field>
          <Field label="Team data" tip="data/team_{side}.json: names, positions, current and max attributes, uniform, animation events and points">
            <Toggle value={opts.data} onChange={toggle('data')} />
          </Field>
          <Field label="Per-player sprites" tip="sprites/players/{side}/numbers/{n}/*.png. Stored for later: the current game uses one sprite set per team.">
            <Toggle value={opts.playerSprites} onChange={toggle('playerSprites')} />
          </Field>
          <p className="hint">Files marked "stored for later" are written next to the art but the current game build does not read them yet.</p>
        </Section>
        <Section title="Safety">
          <p className="hint">Exports only write inside public/assets. Base templates and your source artwork in the studio project are never changed. Replaced game files are backed up first.</p>
        </Section>
      </aside>
    </div>
  );
}

/** Draft tier borders for career mode, with how many finished players fall in each tier right now. */
function DraftTiersField() {
  const p = store.state.project;
  const t = draftTiersOf(p);
  const ovr = p.players
    .filter((x) => !x.unfinished)
    .map((pl) => ({ name: `${pl.firstName} ${pl.lastName}`.trim(), o: overallFrom(pl.position, Object.fromEntries(ATTR_KEYS.map((k) => [k, pl.attrs[k as keyof typeof pl.attrs]?.cur ?? 50])) as Record<(typeof ATTR_KEYS)[number], number>) }))
    .sort((a, b) => b.o - a.o);
  const elite = ovr.filter((x) => x.o >= t.elite).length;
  const comp = ovr.filter((x) => x.o >= t.competitive && x.o < t.elite).length;
  const setT = (k: 'elite' | 'competitive', v: number) =>
    store.update((d) => {
      const cur = { ...draftTiersOf(d), [k]: Math.max(2, Math.min(99, Math.round(v))) };
      if (k === 'elite') cur.competitive = Math.min(cur.competitive, cur.elite - 1);
      else cur.elite = Math.max(cur.elite, cur.competitive + 1);
      d.settings.draftTiers = cur;
    }, 'draft-tiers');
  return (
    <Field label="Draft tiers" tip="Which overall puts a player in the elite, competitive or development stage of the career draft. Written into player_pool.json.">
      <div className="tiers">
        <label>
          Elite from
          <input className="inp tier-inp" type="number" min={2} max={99} value={t.elite} onChange={(e) => setT('elite', Number(e.target.value))} />
        </label>
        <label>
          Competitive from
          <input className="inp tier-inp" type="number" min={1} max={98} value={t.competitive} onChange={(e) => setT('competitive', Number(e.target.value))} />
        </label>
        <span className="hint">
          Your players now: {elite} elite, {comp} competitive, {ovr.length - elite - comp} development
          {ovr.length > 0 && ` (overalls ${ovr[ovr.length - 1].o} to ${ovr[0].o})`}
        </span>
      </div>
    </Field>
  );
}
