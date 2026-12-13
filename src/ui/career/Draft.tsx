import { useMemo, useState } from 'react';
import { capInfo, careerOverall, findPlayer, money, salaryFor, strengths } from '../../game/career/career';
import { ATTR_KEYS, ATTR_LABELS, CAREER_CONFIG } from '../../game/career/config';
import { available, canDraft, draftPlayer, finishBlock, nextStage, picksLeft, stageShortage, totalPicks } from '../../game/career/draft';
import { leagueTeams } from '../../game/career/league';
import { ceilingOverall, playerName } from '../../game/career/pool';
import type { Career } from '../../game/career/types';
import { careerStore } from './careerStore';
import { AttrRow, Box, CapBar, PlayerCard, Portrait, STAGE_TONE, Stars, Title } from './common';
import type { PlayerPool } from '../../game/career/pool';

const PAGE = 8;

export function DraftIntro({ onGo }: { onGo: () => void }) {
  const stages = CAREER_CONFIG.draft.stages;
  return (
    <div className="cr-center">
      <Box label="THE DRAFT" className="cr-intro">
        <p>
          The draft has {stages.length} stages, each with a different group of players. You get {CAREER_CONFIG.draft.picks} pick
          {CAREER_CONFIG.draft.picks > 1 ? 's' : ''} for the whole draft. Trade a player from your ROSTER to get another pick.
        </p>
        <div className="intro-stages">
          {stages.map((s, i) => (
            <div key={s.id} className={`intro-stage tone-${STAGE_TONE[i]}`}>
              <b>
                {i + 1}. {s.name.toUpperCase()}
              </b>
            </div>
          ))}
        </div>
        <p>Every player has a salary. You cannot draft a player whose salary is more than the cap space you have left, so spend wisely.</p>
      </Box>
      <button className="mm-btn primary cr-go" onClick={onGo}>
        START DRAFT
      </button>
    </div>
  );
}

export function DraftScreen({ career, pool }: { career: Career; pool: PlayerPool }) {
  const d = career.draft!;
  const cfg = CAREER_CONFIG.draft.stages;
  const stage = cfg[d.stage];
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [intro, setIntro] = useState(d.picks.length === 0 && d.stage === 0);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const list = useMemo(() => available(career, pool), [career, pool]);
  const left = picksLeft(career);
  const total = totalPicks(career);
  const block = finishBlock(career, pool);
  const cap = capInfo(career);
  const shortage = stageShortage(career, pool);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const pg = Math.min(page, pages - 1);
  const selected = sel ? findPlayer(pool, sel) : null;
  const affordable = list.some((p) => salaryFor(p) <= cap.remaining + 1e-9);
  const cpuNames = useMemo(() => leagueTeams(pool, career.teamName), [pool, career.teamName]);
  const recent = d.picks.filter((p) => p.stage === d.stage).slice(-4).reverse();

  if (intro) return <DraftIntro onGo={() => setIntro(false)} />;

  const pick = (id: string) => {
    if (careerStore.update((c, pl) => draftPlayer(c, pl, id, cpuNames))) {
      const p = findPlayer(pool, id)!;
      careerStore.toast(`${playerName(p)} joins ${career.teamName}!`);
      setSel(null);
    }
  };

  return (
    <div className="cr-screen draft">
      <Title
        left={<span className="mm-chip">STAGE {d.stage + 1}/{cfg.length}</span>}
        right={
          <button className="mm-chip" onClick={() => careerStore.go({ kind: 'roster' })}>
            ROSTER {career.roster.length}
          </button>
        }
      >
        DRAFT
      </Title>

      <div className="stage-rail">
        {cfg.map((s, i) => (
          <div key={s.id} className={`stage-pill tone-${STAGE_TONE[i]} ${i === d.stage ? 'on' : i < d.stage ? 'past' : ''}`}>
            {i < d.stage ? '✓ ' : ''}
            {s.name.toUpperCase()}
          </div>
        ))}
      </div>
      <div className="stage-blurb">{stage.blurb}</div>

      <div className="draft-mid">
        {list.length === 0 ? (
          <div className="draft-empty">{shortage ?? 'Nobody left in this stage.'}</div>
        ) : (
          <>
            <button className="pager" disabled={pg === 0} onClick={() => setPage(pg - 1)} aria-label="Previous page">
              ◀
            </button>
            <div className="draft-grid">
              {list.slice(pg * PAGE, pg * PAGE + PAGE).map((p) => {
                const ok = canDraft(career, pool, p.id);
                return (
                  <PlayerCard
                    key={p.id}
                    p={p}
                    tone={STAGE_TONE[d.stage]}
                    salary={salaryFor(p)}
                    selected={sel === p.id}
                    disabled={!ok.ok}
                    badge={!ok.ok && salaryFor(p) > cap.remaining ? 'OVER CAP' : undefined}
                    onClick={() => setSel(p.id)}
                  />
                );
              })}
            </div>
            <button className="pager" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)} aria-label="Next page">
              ▶
            </button>
          </>
        )}
      </div>
      <div className="draft-page">{list.length > PAGE ? `PAGE ${pg + 1}/${pages}` : ''}</div>

      <div className="draft-bottom">
        <Box className="draft-cap">
          <CapBar career={career} preview={selected && left > 0 ? salaryFor(selected) : 0} />
        </Box>
        <Box label="PICKS" className="draft-picks">
          <div className="pick-dots">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={i < total - left ? 'used' : ''} />
            ))}
          </div>
          <div className="pick-left">{left} LEFT</div>
        </Box>
        <button
          className={`mm-btn ${left === 0 || list.length === 0 || !affordable ? 'primary' : ''}`}
          disabled={!!block}
          title={block ?? undefined}
          onClick={() => {
            // Leaving picks unused needs a second tap.
            if (left > 0 && list.length > 0 && affordable && !confirmSkip) return setConfirmSkip(true);
            careerStore.update((c, pl) => nextStage(c, pl));
            setConfirmSkip(false);
            setSel(null);
            setPage(0);
          }}
        >
          {confirmSkip ? `SKIP ${left} PICK${left > 1 ? 'S' : ''}?` : d.stage + 1 >= cfg.length ? 'FINISH DRAFT ▶' : 'NEXT STAGE ▶'}
        </button>
      </div>

      {(recent.length > 0 || block || (left > 0 && !affordable && list.length > 0)) && (
        <div className="draft-ticker">
          {block && <span className="bad">{block}</span>}
          {left > 0 && !affordable && list.length > 0 && <span className="bad">Nobody here fits your remaining cap of {money(cap.remaining)}.</span>}
          {recent.map((r) => (
            <span key={r.pickNo}>
              #{r.pickNo} {r.by === 'you' ? career.teamAbbr : r.by.toUpperCase()}: {findPlayer(pool, r.playerId) ? playerName(findPlayer(pool, r.playerId)!) : '?'}
            </span>
          ))}
        </div>
      )}

      {selected && <DraftDetail career={career} pool={pool} id={selected.id} onClose={() => setSel(null)} onPick={() => pick(selected.id)} />}
    </div>
  );
}

function DraftDetail({ career, pool, id, onClose, onPick }: { career: Career; pool: PlayerPool; id: string; onClose: () => void; onPick: () => void }) {
  const p = findPlayer(pool, id)!;
  const ok = canDraft(career, pool, id);
  const s = strengths(p);
  const ovr = careerOverall(p, undefined);
  return (
    <div className="mm-modal" onClick={onClose}>
      <div className="mm-modal-card cr-detail" onClick={(e) => e.stopPropagation()}>
        <div className="mm-modal-head">
          <span>
            #{p.number} {p.firstName} {p.lastName}
          </span>
          <button className="mm-close" onClick={onClose}>
            X
          </button>
        </div>
        <div className="det-body">
          <div className="det-left">
            <div className="pd-portrait">
              <Portrait p={p} scale={3} />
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
            <div className="det-sal">{money(salaryFor(p))}/YR</div>
          </div>
          <div className="det-right">
            <div className="det-attrs">
              {ATTR_KEYS.map((k) => (
                <AttrRow key={k} p={p} k={k} />
              ))}
            </div>
            <div className="det-sw">
              <span className="good">+ {s.best.map((k) => ATTR_LABELS[k].name).join(', ')}</span>
              <span className="bad">− {s.worst.map((k) => ATTR_LABELS[k].name).join(', ')}</span>
            </div>
          </div>
        </div>
        <div className="det-foot">
          {!ok.ok && <span className="det-why">{ok.reason}</span>}
          <button className="mm-btn primary" disabled={!ok.ok} onClick={onPick}>
            DRAFT
          </button>
        </div>
      </div>
    </div>
  );
}
