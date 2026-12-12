import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

/**
 * Local file API for the studio (dev server only, localhost only).
 *  - studio-project/project.json      the whole editor project (autosaved)
 *  - studio-project/history/*.json    saved versions (restore points)
 *  - studio-project/export-backups/   copies of game files replaced by an export
 * Exports are written under public/ (the game's asset root), nowhere else.
 */
const ROOT = process.cwd();
const PROJECT_DIR = path.join(ROOT, 'studio-project');
const PROJECT_FILE = path.join(PROJECT_DIR, 'project.json');
const HISTORY_DIR = path.join(PROJECT_DIR, 'history');
const BACKUP_DIR = path.join(PROJECT_DIR, 'export-backups');
const PUBLIC_DIR = path.join(ROOT, 'public');
const MAX_HISTORY = 60;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

function writeAtomic(file: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/** Resolves an export path ("assets/...") inside public/, refusing anything outside it. */
function publicPath(rel: string): string | null {
  if (typeof rel !== 'string' || !rel.startsWith('assets/') || rel.includes('..') || rel.includes('\\')) return null;
  const abs = path.join(PUBLIC_DIR, rel);
  return abs.startsWith(path.join(PUBLIC_DIR, 'assets') + path.sep) ? abs : null;
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);

function listHistory() {
  if (!fs.existsSync(HISTORY_DIR)) return [];
  return fs
    .readdirSync(HISTORY_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .map((f) => ({ name: f, size: fs.statSync(path.join(HISTORY_DIR, f)).size }));
}

function snapshot(label: string): string {
  const safe = label.replace(/[^a-z0-9 _-]/gi, '').trim().slice(0, 40).replace(/ +/g, '-');
  const name = `${stamp()}${safe ? '_' + safe : ''}.json`;
  fs.mkdirSync(HISTORY_DIR, { recursive: true });
  fs.copyFileSync(PROJECT_FILE, path.join(HISTORY_DIR, name));
  const all = listHistory();
  for (const old of all.slice(MAX_HISTORY)) fs.unlinkSync(path.join(HISTORY_DIR, old.name));
  return name;
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const route = `${req.method} ${url.pathname}`;
  try {
    if (route === 'GET /api/project') {
      if (!fs.existsSync(PROJECT_FILE)) return send(res, 404, { error: 'No project saved yet' });
      res.setHeader('content-type', 'application/json');
      res.end(fs.readFileSync(PROJECT_FILE));
      return;
    }
    if (route === 'PUT /api/project') {
      const body = await readBody(req);
      JSON.parse(body); // refuse to save something that is not valid JSON
      writeAtomic(PROJECT_FILE, body);
      return send(res, 200, { ok: true, savedAt: Date.now() });
    }
    if (route === 'POST /api/history') {
      const { label = '' } = JSON.parse(await readBody(req) || '{}');
      if (!fs.existsSync(PROJECT_FILE)) return send(res, 400, { error: 'Save the project first' });
      return send(res, 200, { name: snapshot(String(label)) });
    }
    if (route === 'GET /api/history') return send(res, 200, listHistory());
    if (req.method === 'GET' && url.pathname.startsWith('/api/history/')) {
      const name = path.basename(decodeURIComponent(url.pathname.slice('/api/history/'.length)));
      const file = path.join(HISTORY_DIR, name);
      if (!fs.existsSync(file)) return send(res, 404, { error: 'Version not found' });
      res.setHeader('content-type', 'application/json');
      res.end(fs.readFileSync(file));
      return;
    }
    if (route === 'POST /api/export/check') {
      const { paths } = JSON.parse(await readBody(req)) as { paths: string[] };
      const existing: string[] = [];
      const invalid: string[] = [];
      for (const p of paths) {
        const abs = publicPath(p);
        if (!abs) invalid.push(p);
        else if (fs.existsSync(abs)) existing.push(p);
      }
      return send(res, 200, { existing, invalid });
    }
    if (route === 'POST /api/export') {
      const { files, overwrite } = JSON.parse(await readBody(req)) as {
        files: { path: string; base64?: string; text?: string }[];
        overwrite: boolean;
      };
      const written: string[] = [];
      const skipped: string[] = [];
      const backedUp: string[] = [];
      const backupRoot = path.join(BACKUP_DIR, stamp());
      for (const f of files) {
        const abs = publicPath(f.path);
        if (!abs) {
          skipped.push(f.path);
          continue;
        }
        if (fs.existsSync(abs)) {
          if (!overwrite) {
            skipped.push(f.path);
            continue;
          }
          const bak = path.join(backupRoot, f.path);
          fs.mkdirSync(path.dirname(bak), { recursive: true });
          fs.copyFileSync(abs, bak);
          backedUp.push(f.path);
        }
        writeAtomic(abs, f.base64 !== undefined ? Buffer.from(f.base64, 'base64') : (f.text ?? ''));
        written.push(f.path);
      }
      return send(res, 200, { written, skipped, backedUp, backupFolder: backedUp.length ? path.relative(ROOT, backupRoot) : null });
    }
    send(res, 404, { error: `Unknown route ${route}` });
  } catch (e) {
    send(res, 500, { error: e instanceof Error ? e.message : String(e) });
  }
}

export function studioApi(): Plugin {
  return {
    name: 'retro-flag-studio-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        void handle(req, res);
      });
    },
  };
}
