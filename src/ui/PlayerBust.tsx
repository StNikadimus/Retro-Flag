import { useEffect, useRef } from 'react';
import { PORTRAIT_SIZE, portraitAssetPath } from '../game/render/assetManifest';
import { drawPlayerBust } from '../game/render/placeholders';
import type { TeamSide } from '../game/sim/types';

const base = () => import.meta.env.BASE_URL ?? './';
const cache = new Map<string, Promise<HTMLImageElement | null>>();
function load(path: string, ok: (img: HTMLImageElement) => boolean): Promise<HTMLImageElement | null> {
  let p = cache.get(path);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(ok(img) ? img : null);
      img.onerror = () => resolve(null);
      img.src = base() + path;
    });
    cache.set(path, p);
  }
  return p;
}

/**
 * Roster portrait: head and upper body with the shirt number visible.
 * Uses the artist's portrait for this player, or a placeholder bust.
 */
export function PlayerBust({ team, number, scale = 2, src, female = false }: { team: TeamSide; number: number; scale?: number; /** Portrait from the player pool; falls back to the placeholder bust. */ src?: string | null; /** Female placeholder bust when there is no portrait. */ female?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const paint = (img: CanvasImageSource) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
    };
    drawPlayerBust(ctx, team, number, female ? 'female' : 'male');
    let alive = true;
    (async () => {
      const portrait = await load(src ?? portraitAssetPath(team, number), (i) => i.naturalWidth === PORTRAIT_SIZE.width && i.naturalHeight === PORTRAIT_SIZE.height);
      if (!alive) return;
      if (portrait) paint(portrait);
    })();
    return () => {
      alive = false;
    };
  }, [team, number, src, female]);
  return (
    <canvas
      ref={ref}
      className="portrait"
      width={PORTRAIT_SIZE.width}
      height={PORTRAIT_SIZE.height}
      style={{ width: PORTRAIT_SIZE.width * scale, height: PORTRAIT_SIZE.height * scale }}
    />
  );
}
