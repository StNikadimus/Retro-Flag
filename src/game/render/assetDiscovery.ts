import { allAssets, type ImageAsset } from './assetManifest';

/**
 * Finds which artist assets exist. The dev server answers missing files with
 * index.html, so a file counts as present only if it responds with an image type.
 */
export async function discoverAssets(): Promise<ImageAsset[]> {
  const base = import.meta.env.BASE_URL ?? './';
  const checks = allAssets().map(async (a) => {
    try {
      const res = await fetch(base + a.path, { method: 'HEAD', cache: 'no-store' });
      const type = res.headers.get('content-type') ?? '';
      return res.ok && type.startsWith('image/') ? a : null;
    } catch {
      return null;
    }
  });
  const found = (await Promise.all(checks)).filter((a): a is ImageAsset => a !== null);
  if (found.length) console.info(`[RETRO FLAG] using ${found.length} custom asset(s):`, found.map((a) => a.path));
  return found;
}
