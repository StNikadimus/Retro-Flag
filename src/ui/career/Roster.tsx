import { useMemo, useState } from 'react';
import { attrValue, capInfo, careerOverall, findPlayer, money, ownedPlayers, strengths } from '../../game/career/career';
import { ATTR_KEYS, ATTR_LABELS, LINEUP_LABELS, LINEUP_ROLES, POSITION_GROUP, type AttrKey, type LineupRole } from '../../game/career/config';
import { ceilingOverall, playerName, type PlayerPool, type PoolPlayer } from '../../game/career/pool';
import { applyUpgrade, canUpgrade } from '../../game/career/progression';
import { teamOverall } from '../../game/career/season';
import { canTrade, picksLeft, tradeForPick } from '../../game/career/draft';
import type { Career } from '../../game/career/types';
import { careerStore, useCareer, type CareerView } from './careerStore';
import { DevelopmentNotes, DevelopmentTable } from './Coaching';
import { AttrRow, Box, CapBar, Portrait, Stars, Title, XpBar } from './common';

type Sort = 'ovr' | 'salary' | 'level' | 'name' | 'pos';
const KEY_ATTRS: Record<string, AttrKey[]> = {
  passer: ['throwing', 'throwPower', 'awareness'],
  receiver: ['catching', 'speed', 'agility'],
  defender: ['flagPulling', 'speed', 'awareness'],
};

function roleOf(c: Career, id: string): LineupRole | null {
  return (LINEUP_ROLES.find((r) => c.lineup[r] === id) as LineupRole | undefined) ?? null;
}

export function RosterView({ career, pool, back }: { career: Career; pool: PlayerPool; back: () => void }) {
  const [sort, setSort] = useState<Sort>('ovr');
  const [pos, setPos] = useState('ALL');
  const owned = ownedPlayers(career, pool);
  const positions = ['ALL', ...new Set(owned.map((p) => p.position))];
  const rows = useMemo(() => {
    const list = owned.filter((p) => pos === 'ALL' || p.position === pos);
    const prog = (p: PoolPlayer) => career.progress[p.id];
    const by: Record<Sort, (a: PoolPlayer, b: PoolPlayer) => number> = {
      ovr: (a, b) => careerOverall(b, prog(b)) - careerOverall(a, prog(a)),
      salary: (a, b) => (prog(b)?.salary ?? 0) - (prog(a)?.salary ?? 0),
      level: (a, b) => (prog(b)?.level ?? 0) - (prog(a)?.level ?? 0) || (prog(b)?.xp ?? 0) - (prog(a)?.xp ?? 0),
      name: (a, b) => a.lastName.localeCompare(b.lastName),
      pos: (a, b) => a.position.localeCompare(b.position),
    };
    return list.sort(by[sort]);
  }, [owned, pos, sort, career]);
  const cap = capInfo(career);
  const from: CareerView['kind'] = 'roster';

  return (
    <div className="cr-screen">
      <Title
        left={
          <button className="mm-chip" onClick={back}>
            ◀ BACK
          </button>
        }
        right={<span className="mm-chip">OVR {teamOverall(career, pool)}</span>}
      >
        ROSTER
      </Title>
      <div className="ros-tools">
        <div className="seg">
          {positions.map((x) => (
            <button key={x} className={pos === x ? 'on' : ''} onClick={() => setPos(x)}>
              {x}
            </button>
          ))}
        </div>
        <div className="seg">
          <span className="seg-label">SORT</span>
          {(['ovr', 'pos', 'level', 'salary', 'name'] as Sort[]).map((x) => (
            <button key={x} className={sort === x ? 'on' : ''} onClick={() => setSort(x)}>
              {x.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="ros-list">
        <div className="ros-row head">
          <span />
          <span>#</span>
          <span>PLAYER</span>
          <span>POS</span>
          <span>SPOT</span>
          <span>OVR</span>
          <span>LEVEL</span>
          <span>KEY</span>
          <span>SALARY</span>
        </div>
        {rows.map((p) => {
          const prog = career.progress[p.id];
          const role = roleOf(career, p.id);
          const keys = KEY_ATTRS[POSITION_GROUP[p.position] ?? 'receiver'];
          return (
            <button key={p.id} className="ros-row" onClick={() => careerStore.go({ kind: 'player', id: p.id, from })}>
              <span className="ros-face">
                <Portrait p={p} scale={1} />
              </span>
              <span>{p.number}</span>
              <span className="ros-name">
                {playerName(p)}
                {prog && prog.points > 0 && <em className="pts-dot">+{prog.points}</em>}
              </span>
              <span>{p.position}</span>
              <span className={role ? 'gold' : 'dim'}>{role ? LINEUP_LABELS[role].toUpperCase() : 'BENCH'}</span>
              <span className="gold">{careerOverall(p, prog)}</span>
              <span className="ros-xp">{prog && <XpBar prog={prog} />}</span>
              <span className="ros-keys">
                {keys.map((k) => (
                  <span key={k}>
                    {ATTR_LABELS[k].short} {attrValue(p, prog, k)}
                  </span>
                ))}
              </span>
              <span>{money(prog?.salary ?? 0)}</span>
            </button>
          );
        })}
        {career.missing.length > 0 && (
          <div className="ros-missing">
            {career.missing.length} player{career.missing.length > 1 ? 's are' : ' is'} missing from the Player Library file. Export the Player Library
            again to bring {career.missing.length > 1 ? 'them' : 'him'} back; career progress is kept.
          </div>
        )}
      </div>
      <div className="ros-bottom">
        <Box className="ros-cap">
          <CapBar career={career} />
        </Box>
        <Box label="PLAYERS" className="ros-count">
          <div className="stat-val">{owned.length}</div>
        </Box>
        <Box label="SPACE" className="ros-count">
          <div className="stat-val">{money(cap.remaining)}</div>
        </Box>
        {career.stage === 'draft' && career.draft && !career.draft.done && (
          <Box label="PICKS" className="ros-count">
            <div className="stat-val">{picksLeft(career)}</div>
          </Box>
        )}
      </div>
    </div>
  );
}

/** Player profile: appearance, every attribute with its maximum, XP, salary, history and upgrades. */
export function PlayerProfile({ career, pool, id, back }: { career: Career; pool: PlayerPool; id: string; back: () => void }) {
  const p = findPlayer(pool, id);
  const [pick, setPick] = useState<AttrKey | null>(null);
  const [tab, setTab] = useState<'attrs' | 'dev'>('attrs');
  const [confirmTrade, setConfirmTrade] = useState(false);
  const lib = useCareer().coaches;
  if (!p) {
    return (
      <div className="cr-screen cr-center">
        <div className="draft-empty">This player is not in the Player Library file any more.</div>
        <button className="mm-btn" onClick={back}>
          ◀ BACK
        </button>
      </div>
    );
  }
  const prog = career.progress[id];
  const owned = career.roster.includes(id);
  const ovr = careerOverall(p, prog);
  const s = strengths(p, prog);
  const role = roleOf(career, id);
  const check = pick ? canUpgrade(p, prog, pick) : null;

  const upgrade = () => {
    if (!pick || !prog) return;
    const ok = careerStore.update((c) => ({ ...c, progress: { ...c.progress, [id]: applyUpgrade(p, c.progress[id], pick) } }));
    if (ok) careerStore.toast(`${ATTR_LABELS[pick].name} is now ${attrValue(p, careerStore.get().career!.progress[id], pick)}`);
  };

  const trade = canTrade(career, id);
  const tradeAway = () => {
    if (!confirmTrade) return setConfirmTrade(true);
    if (careerStore.update((c) => tradeForPick(c, id))) {
      careerStore.toast(`${playerName(p)} traded for a draft pick.`);
      back();
    }
  };

  const setRole = (r: LineupRole | '') => {
    careerStore.update((c) => {
      const lineup = { ...c.lineup };
      const old = roleOf(c, id);
      if (old) delete lineup[old];
      if (r) {
        // Whoever held the spot moves to this player's old spot (a swap).
        const prev = lineup[r];
        lineup[r] = id;
        if (prev && old) lineup[old] = prev;
      }
      return { ...c, lineup };
    });
  };

  return (
    <div className="cr-screen">
      <Title
        left={
          <button className="mm-chip" onClick={back}>
            ◀ BACK
          </button>
        }
        right={<span className="mm-chip">{owned ? money(prog?.salary ?? 0) : 'NOT OWNED'}</span>}
      >
        #{p.number} {p.lastName.toUpperCase()}
      </Title>
      <div className="prof">
        <div className="prof-left">
          <div className="pd-portrait">
            <Portrait p={p} scale={3.4} />
          </div>
          <div className="prof-name">
            {p.firstName} {p.lastName}
          </div>
          <div className="det-pos">
            {p.position}
            {p.archetype ? ` · ${p.archetype.toUpperCase()}` : ''}
          </div>
          <div className="det-ovr">
            <b>{ovr}</b> OVR
          </div>
          <Stars ovr={ovr} />
          <div className="det-pot">CAN REACH {ceilingOverall(p)}</div>
          {prog && <XpBar prog={prog} />}
          {owned && (
            <label className="prof-role">
              SPOT
              <select value={role ?? ''} onChange={(e) => setRole(e.target.value as LineupRole | '')}>
                <option value="">Bench</option>
                {LINEUP_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {LINEUP_LABELS[r]}
                    {career.lineup[r] && career.lineup[r] !== id ? ` (${playerName(findPlayer(pool, career.lineup[r]!) ?? { firstName: '', lastName: '?' })})` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {owned && career.stage === 'draft' && (
            <button className="mm-btn prof-trade" disabled={!trade.ok} title={trade.ok ? undefined : trade.reason} onClick={tradeAway}>
              {confirmTrade ? 'SURE? TRADE HIM' : 'TRADE FOR PICK'}
            </button>
          )}
          {owned && career.stage === 'draft' && !trade.ok && <div className="det-why">{trade.reason}</div>}
        </div>
        <div className="prof-mid">
          {owned && (
            <div className="rep-tabs">
              <button className={tab === 'attrs' ? 'on' : ''} onClick={() => setTab('attrs')}>
                UPGRADES
              </button>
              <button className={tab === 'dev' ? 'on' : ''} onClick={() => setTab('dev')}>
                DEVELOPMENT
              </button>
            </div>
          )}
          {tab === 'dev' && owned ? (
            <Box label="TRAINING" className="prof-attrs">
              <DevelopmentTable career={career} lib={lib} p={p} prog={prog} />
              <DevelopmentNotes career={career} lib={lib} p={p} />
            </Box>
          ) : (
          <Box label={prog ? `ATTRIBUTES · ${prog.points} POINT${prog.points === 1 ? '' : 'S'}` : 'ATTRIBUTES'} className="prof-attrs">
            {ATTR_KEYS.map((k) => {
              const c = canUpgrade(p, prog, k);
              const atMax = attrValue(p, prog, k) >= p.attrs[k].max;
              return (
                <AttrRow key={k} p={p} prog={prog} k={k}>
                  {owned && (
                    <button className={`up-btn ${pick === k ? 'on' : ''} ${c.ok ? 'can' : ''}`} disabled={atMax} onClick={() => setPick(k)} aria-label={`Upgrade ${ATTR_LABELS[k].name}`}>
                      {atMax ? 'MAX' : '+'}
                    </button>
                  )}
                </AttrRow>
              );
            })}
          </Box>
          )}
          <div className="det-sw">
            <span className="good">+ {s.best.map((k) => ATTR_LABELS[k].name).join(', ')}</span>
            <span className="bad">− {s.worst.map((k) => ATTR_LABELS[k].name).join(', ')}</span>
          </div>
        </div>
        <div className="prof-right">
          {owned && pick && (
            <Box label="UPGRADE" className="prof-up">
              <div className="up-name">{ATTR_LABELS[pick].name}</div>
              <div className="up-preview">
                <span>{attrValue(p, prog, pick)}</span>
                <span className="up-arrow">▶</span>
                <span className="gold">{check?.ok ? check.to : attrValue(p, prog, pick)}</span>
              </div>
              <div className="up-meta">
                MAX {p.attrs[pick].max} · COST {check?.ok ? check.cost : '-'} PT
              </div>
              {check && !check.ok && <div className="det-why">{check.reason}</div>}
              <button className="mm-btn primary" disabled={!check?.ok} onClick={upgrade}>
                UPGRADE
              </button>
            </Box>
          )}
          {owned && !pick && (
            <Box label="UPGRADE" className="prof-up">
              <div className="up-hint">{prog?.points ? 'Pick an attribute with + to spend points.' : 'Earn XP in games to level up. Every level gives upgrade points.'}</div>
            </Box>
          )}
          <Box label="HISTORY" className="prof-hist">
            <div className="hist-list">
              {(prog?.history ?? []).slice(-6).reverse().map((h, i) => (
                <div key={i} className="hist-row">
                  {h.text}
                </div>
              ))}
              {!prog && <div className="hist-row">Not on your roster.</div>}
            </div>
          </Box>
        </div>
      </div>
    </div>
  );
}
