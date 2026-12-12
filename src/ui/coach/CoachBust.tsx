import { useState } from 'react';
import type { Coach } from '../../game/career/coaching/schema';

/**
 * Coach portrait. The artist's art goes in the slot
 * assets/sprites/portraits/coaches/{coach id}.png (or the exported `portrait`
 * path); until a file is there, a generated placeholder bust is drawn and
 * marked "PH". Male and female placeholders use different silhouettes,
 * hair defaults and proportions; the final art replaces both.
 */
export const coachPortraitSlot = (id: string): string => `assets/sprites/portraits/coaches/${id}.png`;

export function CoachBust({ coach, size = 96, base = '', placeholderOnly = false }: { coach: Pick<Coach, 'id' | 'presentation' | 'look' | 'portrait'>; size?: number; base?: string; placeholderOnly?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = base + (coach.portrait ?? coachPortraitSlot(coach.id));
  if (!placeholderOnly && failed !== src) {
    return (
      <span className="coach-bust" style={{ width: size, height: size }}>
        <img src={src} alt="" width={size} height={size} style={{ imageRendering: 'pixelated' }} onError={() => setFailed(src)} />
      </span>
    );
  }
  return <PlaceholderBust coach={coach} size={size} />;
}

const shade = (hex: string, k: number): string => {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

function PlaceholderBust({ coach, size }: { coach: Pick<Coach, 'presentation' | 'look'>; size: number }) {
  const l = coach.look;
  const f = coach.presentation === 'female';
  const px: [number, number, number, number, string][] = [];
  const r = (x: number, y: number, w: number, h: number, c: string) => px.push([x, y, w, h, c]);
  // Body: broader, squarer shoulders for male; narrower, sloped for female.
  if (f) {
    r(9, 25, 14, 7, l.outfit);
    r(7, 27, 18, 5, l.outfit);
    r(14, 25, 4, 2, shade(l.outfit, 0.7));
  } else {
    r(6, 25, 20, 7, l.outfit);
    r(5, 27, 22, 5, l.outfit);
    r(14, 25, 4, 3, shade(l.outfit, 0.7));
  }
  // Neck and head (female head slightly narrower, jaw softer).
  r(14, 21, 4, 4, shade(l.skin, 0.85));
  if (f) {
    r(11, 9, 10, 12, l.skin);
    r(12, 21, 8, 1, l.skin);
  } else {
    r(10, 9, 12, 12, l.skin);
    r(11, 21, 10, 1, l.skin);
  }
  // Eyes, brows, mouth.
  const ex = f ? [13, 18] : [13, 18];
  r(ex[0], 14, 2, 2, '#1a1a1a');
  r(ex[1], 14, 2, 2, '#1a1a1a');
  r(ex[0], 12, 2, 1, shade(l.hair, 0.9));
  r(ex[1], 12, 2, 1, shade(l.hair, 0.9));
  if (f) {
    // Lashes and fuller lips on the female placeholder.
    r(ex[0] - 1, 13, 1, 1, '#1a1a1a');
    r(ex[1] + 2, 13, 1, 1, '#1a1a1a');
    r(14, 18, 4, 1, '#b5484d');
    r(15, 19, 2, 1, '#8e3439');
  } else {
    r(15, 18, 3, 1, shade(l.skin, 0.6));
    r(10, 19, 1, 2, shade(l.skin, 0.85));
    r(21, 19, 1, 2, shade(l.skin, 0.85));
  }
  // Hair.
  const h = l.hair;
  const hs = l.hairStyle;
  if (hs === 'buzz') {
    r(10, 8, 12, 2, shade(h, 1.15));
  } else if (hs !== 'bald') {
    r(f ? 11 : 10, 7, f ? 10 : 12, 3, h);
    r(f ? 10 : 9, 8, 1, 5, h);
    r(f ? 21 : 22, 8, 1, 5, h);
  }
  if (hs === 'long') {
    r(9, 9, 2, 15, h);
    r(21, 9, 2, 15, h);
  } else if (hs === 'bun') {
    r(14, 4, 4, 3, h);
  } else if (hs === 'ponytail') {
    r(21, 9, 3, 3, h);
    r(23, 11, 2, 9, h);
  } else if (hs === 'bob') {
    r(9, 9, 2, 10, h);
    r(21, 9, 2, 10, h);
    r(11, 9, 10, 2, h);
  } else if (hs === 'curly') {
    r(9, 6, 14, 3, h);
    r(8, 8, 2, 4, h);
    r(22, 8, 2, 4, h);
  }
  // Facial hair (drawn only if chosen).
  if (l.facialHair === 'beard') r(f ? 11 : 10, 17, f ? 10 : 12, 4, h);
  else if (l.facialHair === 'moustache') r(14, 17, 5, 1, h);
  else if (l.facialHair === 'stubble') r(f ? 11 : 10, 18, f ? 10 : 12, 3, shade(l.skin, 0.8));
  if (l.facialHair === 'beard') r(15, 18, 3, 1, shade(h, 0.6));
  // Accessory.
  if (l.accessory === 'cap') {
    r(9, 6, 14, 3, l.outfit);
    r(18, 8, 7, 1, shade(l.outfit, 0.7));
  } else if (l.accessory === 'headset') {
    r(9, 7, 14, 1, '#222');
    r(8, 12, 2, 4, '#222');
    r(9, 16, 5, 1, '#222');
  } else if (l.accessory === 'glasses') {
    r(12, 13, 4, 3, '#222');
    r(17, 13, 4, 3, '#222');
    r(13, 14, 2, 1, '#9ad');
    r(18, 14, 2, 1, '#9ad');
  } else if (l.accessory === 'earrings') {
    r(f ? 10 : 9, 17, 1, 2, '#e6c24a');
    r(f ? 21 : 22, 17, 1, 2, '#e6c24a');
  } else if (l.accessory === 'whistle') {
    r(15, 25, 1, 3, '#ddd');
    r(14, 28, 3, 2, '#e6c24a');
  }
  return (
    <span className="coach-bust placeholder" style={{ width: size, height: size }} title="Placeholder portrait: add your art to replace it">
      <svg viewBox="0 0 32 32" width={size} height={size} shapeRendering="crispEdges" aria-hidden="true">
        {px.map(([x, y, w, hh, c], i) => (
          <rect key={i} x={x} y={y} width={w} height={hh} fill={c} />
        ))}
      </svg>
      <span className="ph-tag">PH</span>
    </span>
  );
}
