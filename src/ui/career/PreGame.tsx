import { useEffect, useMemo, useRef, useState } from 'react';
import { attrValue, opponentDefense } from '../../game/career/career';
import { nextOpponent } from '../../game/career/league';
import type { PlayerPool } from '../../game/career/pool';
import { record, teamOverall } from '../../game/career/season';
import type { Career } from '../../game/career/types';
import { kitLookup, loadTeamLibrary, recolorPixels, type LibKit, type LibTeam, type TeamLibrary } from '../../game/looks/teamLibrary';
import { PLAYER_FRAME } from '../../game/render/assetManifest';
import { POSES, drawFigure } from '../../game/render/figure';
import { kitFigure } from '../../game/render/looks';
import { careerStore, matchLooksFrom } from './careerStore';
import { Box, Stars, Title } from './common';

const BASE = import.meta.env.BASE_URL ?? './';
const KIND: Record<LibKit['kind'], string> = { home: 'HOME', away: 'AWAY', alternate: 'ALT', custom: 'KIT' };

/** One player standing in a kit: their own look when exported, else the stand-in figure. */
function KitFigure({ lib, playerId, kit, flip }: { lib: TeamLibrary | null; playerId: string | null; kit: LibKit; flip?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    const fallback = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      drawFigure(ctx, 0, kitFigure(kit), POSES.idle[0]);
    };
    const look = lib && playerId ? lib.looks[playerId] : null;
    if (!look) return fallback();
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (!live) return;
      ctx.clearRect(0, 0, cv.width, cv.height);
      // Row 0 of a look sheet is the idle animation.
      ctx.drawImage(img, 0, 0, PLAYER_FRAME.width, PLAYER_FRAME.height, 0, 0, PLAYER_FRAME.width, PLAYER_FRAME.height);
      const d = ctx.getImageData(0, 0, cv.width, cv.height);
      recolorPixels(d.data, kitLookup(lib!.keyColors, kit.colors));
      ctx.putImageData(d, 0, 0);
    };
    img.onerror = () => live && fallback();
    img.src = `${BASE}${look.sheet}`;
    return () => {
      live = false;
    };
  }, [lib, playerId, kit]);
  return (
    <div className="pg-fig">
      <canvas ref={ref} width={PLAYER_FRAME.width} height={PLAYER_FRAME.height} className={flip ? 'flip' : ''} />
      <span className="pg-ground" />
    </div>
  );
}

function TeamSide({ team, sub, rows, right }: { team: LibTeam; sub: string; rows: [string, number][]; right?: boolean }) {
  return (
    <div className={`pg-team ${right ? 'right' : ''}`}>
      <div className="pg-name">{team.name.toUpperCase()}</div>
      <div className="pg-sub">{sub}</div>
      {rows.map(([label, ovr]) => (
        <div key={label} className="pg-row">
          <span>{label}</span>
          <Stars ovr={ovr} />
        </div>
      ))}
    </div>
  );
}

/** Before kick-off: both teams in their kits. Tap a kit button to change it. */
export function PreGame({ career, pool }: { career: Career; pool: PlayerPool }) {
  const [lib, setLib] = useState<TeamLibrary | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadTeamLibrary(BASE).then((l) => live && setLib(l));
    return () => {
      live = false;
    };
  }, []);
  const opp = useMemo(() => nextOpponent(career, pool), [career, pool]);
  const [kits, setKits] = useState<{ home?: string; away?: string }>({});
  const looks = useMemo(() => matchLooksFrom(lib ?? null, career, opp, kits), [lib, career, opp, kits]);
  const oppPlayer = useMemo(() => opponentDefense(opp.strength, pool, career.roster, opp.name)[0]?.look ?? null, [opp, pool, career.roster]);
  const rec = record(career);
  const defense = useMemo(() => {
    const ids = Object.values(career.lineup).filter(Boolean) as string[];
    const v = ids.map((id) => pool.players.find((p) => p.id === id)).filter(Boolean).map((p) => (attrValue(p!, career.progress[p!.id], 'flagPulling') + attrValue(p!, career.progress[p!.id], 'awareness') + attrValue(p!, career.progress[p!.id], 'speed')) / 3);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 50;
  }, [career, pool]);
  const oppRating = Math.round(40 + opp.strength * 50);

  const cycle = (side: 'home' | 'away') => {
    const team = looks[side].team;
    const cur = looks[side].kit;
    const i = team.kits.findIndex((k) => k.id === cur.id);
    const next = team.kits[(i + 1) % team.kits.length];
    setKits((k) => ({ ...k, [side]: next.id }));
  };

  if (lib === undefined) return <div className="cr-center">LOADING…</div>;
  const home = looks.home;
  const away = looks.away;
  return (
    <div className="cr-screen pg">
      <Title
        left={
          <button className="mm-chip" onClick={() => careerStore.go({ kind: "main" })}>
            ◀ BACK
          </button>
        }
      >
        GAME {career.matches.length + 1}
      </Title>
      <div className="pg-main">
        <div className="pg-col">
          <KitFigure lib={lib} playerId={career.lineup.QB ?? null} kit={home.kit} />
          <TeamSide
            team={home.team}
            sub={`${rec.w}-${rec.l}${rec.t ? `-${rec.t}` : ''}`}
            rows={[
              ['OFFENSE', teamOverall(career, pool)],
              ['DEFENSE', defense],
            ]}
          />
        </div>
        <div className="pg-mid">
          <Box label="UNIFORMS" className="pg-kits">
            {(['home', 'away'] as const).map((side) => {
              const t = looks[side];
              return (
                <button key={side} className="pg-kit" onClick={() => cycle(side)} disabled={t.team.kits.length < 2} title={t.team.kits.length < 2 ? 'This team has one kit' : 'Tap for the next kit'}>
                  <span className="pg-swatch" style={{ background: t.kit.colors.jersey, borderColor: t.kit.colors.pants ?? t.kit.colors.jersey2 }} />
                  <span className="pg-kind">{KIND[t.kit.kind]}</span>
                  <span className="pg-of">{t.team.abbr}</span>
                </button>
              );
            })}
          </Box>
          <div className="pg-venue">AT {(home.team.stadium?.name || home.team.name).toUpperCase()}</div>
        </div>
        <div className="pg-col">
          <KitFigure lib={lib} playerId={oppPlayer} kit={away.kit} flip />
          <TeamSide
            team={away.team}
            sub="OPPONENT"
            right
            rows={[
              ['OFFENSE', oppRating],
              ['DEFENSE', oppRating],
            ]}
          />
        </div>
      </div>
      <nav className="mm-buttons pg-buttons">
        <button className="mm-btn primary" onClick={() => void careerStore.playMatch({ home: home.kit.id, away: away.kit.id })}>
          PLAY ▶
        </button>
      </nav>
    </div>
  );
}
