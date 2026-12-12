import { buildCoachExport } from '../core/exporter';
import { store } from '../core/store';
import { confirmDialog } from './kit';

/**
 * Writes the Coach Library (assets/data/coach_library.json) so career mode can
 * hire the coaches. Same server, warning and backup as Export Center: an
 * existing file is only replaced after confirmation, and is backed up first.
 */
export async function sendCoachesToGame(): Promise<boolean> {
  const p = store.state.project;
  const files = buildCoachExport(p);
  const count = p.coaches.filter((c) => !c.unfinished).length;
  try {
    const r = await fetch('/api/export/check', { method: 'POST', body: JSON.stringify({ paths: files.map((f) => f.path) }), headers: { 'content-type': 'application/json' } });
    if (!r.ok) throw new Error('check failed');
    const j = (await r.json()) as { existing: string[] };
    let overwrite = false;
    if (j.existing.length) {
      const ok = await confirmDialog(
        'Replace the game\'s Coach Library?',
        `public/${files[0].path} already exists. It is copied to studio-project/export-backups first, then replaced with your ${count} finished coaches.`,
        'Back up and replace',
        true,
      );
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
    store.notify(`${count} coaches sent to the game. Careers can hire them now.`, 'good');
    return true;
  } catch (e) {
    store.notify(e instanceof Error && e.message !== 'check failed' ? `Export failed: ${e.message}` : 'The studio server is not running, so the Coach Library cannot be written.', 'bad');
    return false;
  }
}
