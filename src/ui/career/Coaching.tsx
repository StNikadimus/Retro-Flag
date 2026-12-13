import { useState } from 'react';
import { attrValue, findPlayer } from '../../game/career/career';
import { ATTR_KEYS, ATTR_LABELS } from '../../game/career/config';
import { playerName, type PlayerPool, type PoolPlayer } from '../../game/career/pool';
import { coachStars, coachXpToNext, knownCoverages, knownPlays, knownRunPlays, levelCap, nextPlayUnlock, rolesOf, specialtyLevel, type CoachProgress, type Staff } from '../../game/career/coaching/coach';
import { chemFactor, chemistryLabel, pairChemistry } from '../../game/career/coaching/chemistry';
import { COACHING_CONFIG, COVERAGE_LABEL } from '../../game/career/coaching/config';
import { ocReadChance, recommendPlays } from '../../game/career/coaching/playcalling';
import {
  COACH_ROLE_NAMES,
  COACH_ROLES,
  DEFENSE_STYLES,
  MAX_SPECIALTY_LEVEL,
  OFFENSE_STYLES,
  PHILOSOPHIES,
  SPECIALTIES,
  TRAITS,
  coachName,
  type Coach,
  type CoachRole,
} from '../../game/career/coaching/schema';
import { careerChemistry, careerStaff, coachingContext, findCoach, missingStaff, type CoachLibrary } from '../../game/career/coaching/staff';
import { attributeInfluence, trainingSources } from '../../game/career/coaching/training';
import type { Career, MatchRecord, PlayerProgress } from '../../game/career/types';
import { CoachBust } from '../coach/CoachBust';
import { careerStore } from './careerStore';
import { Box, Title } from './common';

export const BASE = import.meta.env.BASE_URL ?? './';

export function CoachStars({ n, of = 5 }: { n: number; of?: number }) {
  return (
    <span className="c-stars" aria-label={`${n} of ${of} stars`}>
      {'★'.repeat(n)}
      <span className="off">{'★'.repeat(Math.max(0, of - n))}</span>
    </span>
  );
}

function CoachXp({ coach, prog }: { coach: Coach; prog?: CoachProgress }) {
  const level = prog?.level ?? COACHING_CONFIG.levels.starLevels[coach.stars - 1];
  const need = coachXpToNext(level);
  const capped = level >= levelCap(coach);
  const pct = capped || !need ? 100 : Math.min(100, ((prog?.xp ?? 0) / need) * 100);
  return (
    <div className="xp">
      <span className="xp-lvl">LV {level}</span>
      <span className="xp-track">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="xp-num">{capped ? 'TOP' : `${prog?.xp ?? 0}/${need}`}</span>
    </div>
  );
}

/** What a coach does in one role, in a line. */
function roleLine(role: CoachRole, c: Coach): string {
  if (role === 'OC') return OFFENSE_STYLES[c.offenseStyle].name;
  if (role === 'DC') return DEFENSE_STYLES[c.defenseStyle].name;
  return PHILOSOPHIES[c.philosophy];
}

// ------------------------------------------------------------ staff screen

export function StaffScreen({ career, lib, back }: { career: Career; lib: CoachLibrary; back: () => void }) {
  const staff = careerStaff(career);
  const chem = careerChemistry(career, lib);
  const missing = missingStaff(career, lib);
  const [picking, setPicking] = useState<CoachRole | null>(null);
  const k = COACHING_CONFIG.chemistry;
  const f = chemFactor(chem.overall);
  const pct = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;
  return (
    <div className="cr-screen">
      <Title
        left={
          <button className="mm-chip" onClick={back}>
            ◀ BACK
          </button>
        }
        right={<span className={`mm-chip chem-${chemistryLabel(chem.overall).toLowerCase()}`}>CHEMISTRY {chem.overall}</span>}
      >
        COACHING STAFF
      </Title>
      {lib.problem && !lib.coaches.length ? (
        <div className="cr-center">
          <div className="draft-empty">{lib.problem}</div>
        </div>
      ) : (
        <>
          <div className="staff-row">
            {COACH_ROLES.map((role) => {
              const c = findCoach(lib, staff[role]);
              const prog = c ? career.coaches?.[c.id] : undefined;
              const also = c ? rolesOf(staff, c.id).filter((r) => r !== role) : [];
              return (
                <Box key={role} label={role} className="staff-card">
                  <div className="staff-role">{COACH_ROLE_NAMES[role].toUpperCase()}</div>
                  {c ? (
                    <>
                      <button className="staff-face" onClick={() => careerStore.go({ kind: 'coach', id: c.id })} aria-label={`Open ${coachName(c)}`}>
                        <CoachBust coach={c} size={56} base={BASE} />
                      </button>
                      <div className="staff-name">{coachName(c)}</div>
                      <CoachStars n={coachStars(c, prog)} />
                      <CoachXp coach={c} prog={prog} />
                      <div className="staff-line">{roleLine(role, c)}</div>
                      <div className="staff-specs">
                        {c.specialties
                          .filter((s) => SPECIALTIES[s.id].role === role)
                          .map((s) => (
                            <span key={s.id} className="spec-chip">
                              {SPECIALTIES[s.id].name} {specialtyLevel(c, prog, s.id)}
                            </span>
                          ))}
                        {!c.specialties.some((s) => SPECIALTIES[s.id].role === role) && <span className="dim">No {role} training specialty</span>}
                      </div>
                      {also.length > 0 && <div className="staff-also">ALSO {also.join(' + ')}</div>}
                    </>
                  ) : (
                    <div className="staff-vacant">{missing.includes(role) ? 'Coach removed from the library. Role is vacant until restored or replaced.' : 'Vacant'}</div>
                  )}
                  <button className="staff-btn" onClick={() => setPicking(role)}>
                    {c ? 'CHANGE' : 'HIRE'}
                  </button>
                </Box>
              );
            })}
          </div>
          <Box label={`CHEMISTRY · ${chemistryLabel(chem.overall).toUpperCase()}`} className="chem-box">
            <div className="chem-pairs">
              {chem.pairs.map((p) => (
                <div key={`${p.a}${p.b}`} className="chem-pair" title={p.notes.join('\n')}>
                  <span>
                    {p.a}+{p.b}
                  </span>
                  <span className="chem-meter">
                    <span style={{ width: `${p.score}%` }} />
                  </span>
                  <b>{p.score}</b>
                  <small>{p.notes[0]}</small>
                </div>
              ))}
            </div>
            <div className="chem-fx">
              Play reads {pct(f * k.readBonus)} · Call consistency {pct(f * k.noiseCut)} · Training {pct(f * k.trainingBonus)}
            </div>
          </Box>
        </>
      )}
      {picking && (
        <CoachPicker
          staff={careerStaff(career)}
          progress={career.coaches}
          lib={lib}
          role={picking}
          close={() => setPicking(null)}
          onPick={(id) => {
            careerStore.assignCoach(picking, id);
            const c = findCoach(lib, id);
            if (c) careerStore.toast(`${coachName(c)} is your ${COACH_ROLE_NAMES[picking]}`);
          }}
        />
      )}
    </div>
  );
}

/** Picks a coach for one role. Used by the Coaching Staff screen and by new-career setup. */
export function CoachPicker({ staff, progress, lib, role, close, onPick }: { staff: Staff; progress?: Record<string, CoachProgress>; lib: CoachLibrary; role: CoachRole; close: () => void; onPick: (id: string | null) => void }) {
  const eligible = lib.coaches.filter((c) => c.roles.includes(role));
  const [sel, setSel] = useState<string | null>(staff[role] ?? eligible[0]?.id ?? null);
  const c = findCoach(lib, sel);
  const prog = c ? progress?.[c.id] : undefined;
  const others = COACH_ROLES.filter((r) => r !== role && staff[r] && findCoach(lib, staff[r]));
  return (
    <div className="cr-modal" role="dialog" aria-label={`Choose ${COACH_ROLE_NAMES[role]}`}>
      <div className="cr-modal-card picker">
        <div className="picker-head">
          <span>CHOOSE {COACH_ROLE_NAMES[role].toUpperCase()}</span>
          <button className="mm-chip" onClick={close}>
            ✕
          </button>
        </div>
        <div className="picker-body">
          <div className="picker-list">
            {eligible.map((x) => (
              <button key={x.id} className={`picker-row ${x.id === sel ? 'on' : ''}`} onClick={() => setSel(x.id)}>
                <CoachBust coach={x} size={32} base={BASE} />
                <span className="picker-name">{coachName(x)}</span>
                <CoachStars n={coachStars(x, progress?.[x.id])} />
                {rolesOf(staff, x.id).length > 0 && <span className="picker-tag">{rolesOf(staff, x.id).join('+')}</span>}
              </button>
            ))}
            {eligible.length === 0 && <div className="dim">No coach in the Coach Library can work as {role}. Allow the role for a coach in RETRO FLAG STUDIO, then export the Coach Library.</div>}
          </div>
          {c && (
            <div className="picker-detail">
              <div className="picker-top">
                <CoachBust coach={c} size={72} base={BASE} />
                <div>
                  <div className="staff-name">{coachName(c)}</div>
                  {c.nickname && <div className="dim">"{c.nickname}"</div>}
                  <CoachStars n={coachStars(c, prog)} />
                  <div className="dim">
                    {c.presentation === 'female' ? 'Female' : 'Male'} · can reach {c.ceiling}★
                  </div>
                </div>
              </div>
              <div className="staff-line">{roleLine(role, c)}</div>
              <div className="dim small">{role === 'OC' ? OFFENSE_STYLES[c.offenseStyle].blurb : role === 'DC' ? DEFENSE_STYLES[c.defenseStyle].blurb : `Traits: ${c.traits.map((t) => TRAITS[t].name).join(', ') || 'none'}`}</div>
              <div className="staff-specs">
                {c.specialties.map((s) => (
                  <span key={s.id} className={`spec-chip ${SPECIALTIES[s.id].role === role ? '' : 'off'}`} title={SPECIALTIES[s.id].role === role ? 'Trains players in this role' : `Only works as ${SPECIALTIES[s.id].role}`}>
                    {SPECIALTIES[s.id].role} {SPECIALTIES[s.id].name} {specialtyLevel(c, prog, s.id)}
                  </span>
                ))}
              </div>
              {others.map((r) => {
                const o = findCoach(lib, staff[r])!;
                const pc = pairChemistry(c, o, prog, progress?.[o.id]);
                return (
                  <div key={r} className="small">
                    With {r} {coachName(o)}: <b className={pc.score >= 60 ? 'good' : pc.score < 45 ? 'bad' : ''}>{pc.score}</b> <span className="dim">{pc.notes[0]}</span>
                  </div>
                );
              })}
              <button
                className="mm-btn primary picker-hire"
                disabled={staff[role] === c.id}
                onClick={() => {
                  onPick(c.id);
                  close();
                }}
              >
                {staff[role] === c.id ? 'CURRENT' : `HIRE AS ${role}`}
              </button>
            </div>
          )}
        </div>
        {staff[role] && (
          <button
            className="picker-vacate"
            onClick={() => {
              onPick(null);
              close();
            }}
          >
            LEAVE {role} VACANT
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ coach profile

export function CoachProfile({ career, lib, id, back }: { career: Career; lib: CoachLibrary; id: string; back: () => void }) {
  const c = findCoach(lib, id);
  if (!c) {
    return (
      <div className="cr-screen cr-center">
        <div className="draft-empty">This coach is not in the Coach Library file any more. The career keeps their progress.</div>
        <button className="mm-btn" onClick={back}>
          ◀ BACK
        </button>
      </div>
    );
  }
  const staff = careerStaff(career);
  const prog = career.coaches?.[c.id];
  const roles = rolesOf(staff, c.id);
  const stars = coachStars(c, prog);
  const chem = careerChemistry(career, lib);
  const unlock = nextPlayUnlock(c, prog);
  const pool = careerStore.get().pool;
  const others = COACH_ROLES.filter((r) => staff[r] && staff[r] !== c.id && findCoach(lib, staff[r]));
  return (
    <div className="cr-screen">
      <Title
        left={
          <button className="mm-chip" onClick={back}>
            ◀ BACK
          </button>
        }
        right={<span className="mm-chip">{roles.length ? roles.join(' + ') : 'NOT ON STAFF'}</span>}
      >
        {coachName(c).toUpperCase()}
      </Title>
      <div className="prof">
        <div className="prof-left">
          <CoachBust coach={c} size={96} base={BASE} />
          {c.nickname && <div className="dim small">"{c.nickname}"</div>}
          <div className="det-pos">
            {c.presentation === 'female' ? 'FEMALE' : 'MALE'}
            {c.nationality ? ` · ${c.nationality.toUpperCase()}` : ''}
          </div>
          <CoachStars n={stars} />
          <div className="det-pot">CAN REACH {c.ceiling}★</div>
          <CoachXp coach={c} prog={prog} />
          <div className="dim small">{PHILOSOPHIES[c.philosophy]}</div>
          <div className="dim small">{c.traits.map((t) => TRAITS[t].name).join(' · ')}</div>
        </div>
        <div className="prof-mid">
          <Box label="TRAINING SPECIALTIES" className="coach-specs">
            {c.specialties.map((s) => {
              const lv = specialtyLevel(c, prog, s.id);
              const need = COACHING_CONFIG.specialty.xpPerLevel[lv - 1];
              const xp = prog?.specialties[s.id]?.xp ?? 0;
              const active = roles.includes(SPECIALTIES[s.id].role);
              return (
                <div key={s.id} className={`cspec ${active ? '' : 'off'}`}>
                  <span className="cspec-name">
                    {SPECIALTIES[s.id].role} · {SPECIALTIES[s.id].name}
                  </span>
                  <span className="cspec-lv">
                    {Array.from({ length: MAX_SPECIALTY_LEVEL }, (_, i) => (
                      <i key={i} className={i < lv ? 'on' : ''} />
                    ))}
                  </span>
                  <span className="dim small">
                    {Object.keys(SPECIALTIES[s.id].attrs)
                      .map((a) => ATTR_LABELS[a as keyof typeof ATTR_LABELS].short)
                      .join(' ')}
                    {' · '}
                    {lv >= MAX_SPECIALTY_LEVEL ? 'MAX' : `${Math.round(xp)}/${need}`}
                    {!active && ` · inactive (not ${SPECIALTIES[s.id].role})`}
                  </span>
                </div>
              );
            })}
            {!c.specialties.length && <div className="dim">No training specialties.</div>}
          </Box>
          <Box label="PLAYBOOK" className="coach-book">
            <div className="small">
              <b>OFFENSE</b> {OFFENSE_STYLES[c.offenseStyle].name}: {knownPlays(c, prog).join(', ')}
              {unlock && <span className="dim"> · {unlock.play} at LV {unlock.level}</span>}
            </div>
            <div className="small">
              <b>RUNS & DOUBLE QB</b> {knownRunPlays(c, prog).join(', ')}
            </div>
            {pool && (
              <div className="dim small">
                Fits your lineup:{' '}
                {recommendPlays({ coach: c, prog }, careerStore.personnel(career, pool))
                  .map((r) => `${r.play} (${r.why})`)
                  .join(', ')}
              </div>
            )}
            <div className="small">
              <b>DEFENSE</b> {DEFENSE_STYLES[c.defenseStyle].name}: {knownCoverages(c, prog).map((x) => COVERAGE_LABEL[x]).join(', ')}
            </div>
            {roles.includes('OC') && <div className="dim small">Reads the defense before {Math.round(ocReadChance({ coach: c, prog }, chem.offense) * 100)}% of snaps.</div>}
          </Box>
        </div>
        <div className="prof-right">
          <Box label="CHEMISTRY" className="prof-hist">
            {others.map((r) => {
              const o = findCoach(lib, staff[r])!;
              const pc = pairChemistry(c, o, prog, career.coaches?.[o.id]);
              return (
                <div key={r} className="hist-row">
                  {r} {coachName(o)}: <b>{pc.score}</b> {chemistryLabel(pc.score)}
                  <div className="dim">{pc.notes.join('. ')}</div>
                </div>
              );
            })}
            {roles.length > 1 && <div className="hist-row">Holds {roles.join(' + ')}: one XP bar, training focus ×{Math.pow(COACHING_CONFIG.training.multiRoleFocus, roles.length - 1).toFixed(2)}.</div>}
            {!others.length && roles.length < 2 && <div className="hist-row dim">No other coaches on staff.</div>}
          </Box>
          <Box label="HISTORY" className="prof-hist">
            {(prog?.history ?? []).slice(-6).reverse().map((h, i) => (
              <div key={i} className="hist-row">
                {h.text}
              </div>
            ))}
            {!prog?.history.length && <div className="hist-row dim">No matches coached yet.</div>}
          </Box>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ player development

/** Attribute table with each attribute's training coach, bonus and progress toward the next +1. */
export function DevelopmentTable({ career, lib, p, prog }: { career: Career; lib: CoachLibrary; p: PoolPlayer; prog?: PlayerProgress }) {
  const sources = trainingSources(coachingContext(career, lib));
  const infl = attributeInfluence(p, sources);
  const per = COACHING_CONFIG.training.progressPerPoint;
  return (
    <div className="dev">
      <div className="dev-row head">
        <span>ATTR</span>
        <span>NOW</span>
        <span>MAX</span>
        <span>TRAINED BY</span>
        <span>NEXT +1</span>
      </div>
      {ATTR_KEYS.map((k) => {
        const cur = attrValue(p, prog, k);
        const max = p.attrs[k].max;
        const list = infl[k];
        const bar = prog?.trainingProgress?.[k] ?? 0;
        const trained = prog?.trained?.[k] ?? 0;
        return (
          <div key={k} className="dev-row">
            <span title={ATTR_LABELS[k].name}>{ATTR_LABELS[k].short}</span>
            <span>
              {cur}
              {trained > 0 && <small className="good"> +{trained}T</small>}
            </span>
            <span className="dim">{max}</span>
            <span className="dev-by" title={list.map((x) => `${x.role} ${coachName(x.coach)}: ${SPECIALTIES[x.specialty].name} +${x.pct}% of match XP`).join('\n')}>
              {list.length ? list.map((x) => `${x.role} +${x.pct}%`).join(' ') : <span className="dim">—</span>}
            </span>
            <span className="dev-next">{cur >= max ? <span className="dim">MAX</span> : <span className="dev-bar"><i style={{ width: `${Math.min(100, (bar / per) * 100)}%` }} /></span>}</span>
          </div>
        );
      })}
    </div>
  );
}

export function DevelopmentNotes({ career, lib, p }: { career: Career; lib: CoachLibrary; p: PoolPlayer }) {
  const sources = trainingSources(coachingContext(career, lib));
  const last = [...career.matches].reverse().find((m) => m.xp[p.id] !== undefined);
  const why = sources.length
    ? `Coaching adds a share of the XP ${p.firstName} earns in a match. Specialties count only while their coach holds that role, and more for attributes that matter to a ${p.position}. Training XP fills the NEXT +1 bar; a full bar is +1 to that attribute, never above its max. Total coaching bonus is capped at ${Math.round(COACHING_CONFIG.training.maxBonusShare * 100)}% of the player's own XP.`
    : 'No coach with a matching training specialty is on staff. Hire coaches in COACHING STAFF to speed up development.';
  return (
    <>
      <div className="dim small dev-why">{why}</div>
      {last && (
        <div className="small dev-last">
          LAST GAME +{last.xp[p.id]} XP:{' '}
          {(last.parts[p.id] ?? [])
            .filter((x) => x.xp)
            .map((x) => `${x.label} ${x.xp > 0 ? '+' : ''}${x.xp}`)
            .join(', ')}
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------ match report

export function CoachingReport({ m, lib, pool }: { m: MatchRecord; lib: CoachLibrary; pool: PlayerPool }) {
  const rec = m.coaching;
  if (!rec) return <div className="dim">No coaching staff for this match.</div>;
  const gains = Object.entries(rec.players).filter(([, v]) => Object.keys(v.gained).length);
  return (
    <div className="crep">
      {Object.entries(rec.coaches).map(([id, r]) => {
        const c = findCoach(lib, id);
        if (!c) return null;
        return (
          <button key={id} className="crep-row" onClick={() => careerStore.go({ kind: 'coach', id })}>
            <CoachBust coach={c} size={40} base={BASE} />
            <span className="crep-name">
              {coachName(c)} <span className="dim">{r.roles.join('+')}</span>
            </span>
            <span className="gold">+{r.xp}</span>
            <span>{r.levelAfter > r.levelBefore ? `LV ${r.levelBefore}>${r.levelAfter}` : `LV ${r.levelAfter}`}</span>
            <span>{r.starsAfter > r.starsBefore ? <em className="lvl-up">{r.starsAfter}★ PROMOTED!</em> : <CoachStars n={r.starsAfter} />}</span>
            <span className="dim small">{r.notes.slice(0, 3).join(' · ')}</span>
          </button>
        );
      })}
      {rec.summary.map((s, i) => (
        <div key={i} className="small">
          {s}
        </div>
      ))}
      <div className="small">
        Staff chemistry {rec.chemistry} ({chemistryLabel(rec.chemistry)}).
        {gains.length > 0 && ' Training: '}
        {gains
          .map(([pid, v]) => {
            const pl = findPlayer(pool, pid);
            const what = Object.entries(v.gained)
              .map(([k, n]) => `${ATTR_LABELS[k as keyof typeof ATTR_LABELS].short} +${n}`)
              .join(' ');
            return pl ? `${playerName(pl)} ${what}` : '';
          })
          .filter(Boolean)
          .join(', ')}
      </div>
    </div>
  );
}
