import { buildCoachExport, buildPlayExport, type ExportFile } from '../core/exporter';
import { store } from '../core/store';
import { confirmDialog } from './kit';

/**
 * Writes one data file into the game (public/...). Same server, warning and
 * backup as Export Center: an existing file is only replaced after
 * confirmation, and is backed up first.
 */
async function sendFilesToGame(files: ExportFile[], what: string, replaceText: string, done: string): Promise<boolean> {
  try {
    const r = await fetch('/api/export/check', { method: 'POST', body: JSON.stringify({ paths: files.map((f) => f.path) }), headers: { 'content-type': 'application/json' } });
    if (!r.ok) throw new Error('check failed');
    const j = (await r.json()) as { existing: string[] };
    let overwrite = false;
    if (j.existing.length) {
      const ok = await confirmDialog(`Replace the game's ${what}?`, `public/${files[0].path} already exists. It is copied to studio-project/export-backups first, then ${replaceText}.`, 'Back up and replace', true);
      if (!ok) return false;
      overwrite = true;
    }
    const w = await fetch('/api/export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ overwrite, files: files.map((f) => ({ path: f.path, base64: f.base64, text: f.text })) }),
    });
    const res = (await w.json()) as { error?: string };
    if (!w.ok) throw new Error(res.error);
    store.notify(done, 'good');
    return true;
  } catch (e) {
    store.notify(e instanceof Error && e.message !== 'check failed' ? `Export failed: ${e.message}` : `The studio server is not running, so the ${what} cannot be written.`, 'bad');
    return false;
  }
}

/** Writes the Coach Library (assets/data/coach_library.json) so career mode can hire the coaches. */
export function sendCoachesToGame(): Promise<boolean> {
  const p = store.state.project;
  const count = p.coaches.filter((c) => !c.unfinished).length;
  return sendFilesToGame(buildCoachExport(p), 'Coach Library', `replaced with your ${count} finished coaches`, `${count} coaches sent to the game. Careers can hire them now.`);
}

/** Writes the play library (assets/data/play_library.json): the game adds these plays after its own. */
export function sendPlaysToGame(): Promise<boolean> {
  const p = store.state.project;
  const files = buildPlayExport(p);
  const count = (JSON.parse(files[0].text ?? '{}') as { plays?: unknown[] }).plays?.length ?? 0;
  const skipped = p.plays.filter((pl) => !pl.unfinished).length - count;
  const note = skipped ? ` ${skipped} with problems stayed out.` : '';
  return sendFilesToGame(files, 'play library', `replaced with your ${count} plays`, `${count} plays sent to the game. Reload the game to use them.${note}`);
}
