import { useState } from 'react';
import { SLOT_COUNT, type SlotInfo } from '../../game/career/save';
import { record } from '../../game/career/season';
import type { Career } from '../../game/career/types';
import { findCoach, careerStaff, type CoachLibrary } from '../../game/career/coaching/staff';
import { coachName } from '../../game/career/coaching/schema';
import { careerStore, useCareer } from './careerStore';

const STAGE_LABEL: Record<Career['stage'], string> = {
  starters: 'Setup: starting players',
  tutorial: 'Tutorial',
  league: 'Intro league',
  draft: 'Draft',
  draftSummary: 'Draft',
  season: 'Season',
};

function progressText(c: Career): string {
  if (c.stage !== 'season') return STAGE_LABEL[c.stage];
  const r = record(c);
  return `Season 1 · Game ${c.matches.length + 1} · ${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`;
}

function lastPlayed(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function headCoach(c: Career, lib: CoachLibrary): string {
  const hc = findCoach(lib, careerStaff(c).HC);
  return hc ? `HC ${coachName(hc)}` : 'No head coach';
}

/** First screen at every launch: pick, start or delete a career. Each slot is a separate career. */
export function SaveSelector() {
  const s = useCareer();
  const [confirm, setConfirm] = useState<SlotInfo | null>(null);
  const slots = s.slots.length ? s.slots : Array.from({ length: SLOT_COUNT }, (_, i) => ({ slot: i + 1, career: null, recovered: false }));

  return (
    <div className="mainmenu saves">
      <div className="mm-title saves-title">
        <span className="saves-star">★</span> RETRO FLAG <span className="saves-star">★</span>
      </div>
      <div className="saves-body">
        <div className="mm-box saves-panel">
          <span className="mm-box-label">CAREERS</span>
          {slots.map((info) => {
            const c = info.career;
            return (
              <div key={info.slot} className={`save-row ${c ? '' : 'empty'}`}>
                <button className="save-del" disabled={!c} onClick={() => setConfirm(info)} aria-label={`Delete save ${info.slot}`}>
                  ✕
                </button>
                <div className="mm-box save-info">
                  <span className="mm-box-label">SAVE {info.slot}</span>
                  {c ? (
                    <>
                      <div className="save-name">
                        <span className="ms-dot" style={{ background: c.teamColor }} />
                        {(c.careerName || c.teamName).toUpperCase()}
                        {c.careerName && c.careerName !== c.teamName && <span className="save-team"> {c.teamName}</span>}
                      </div>
                      <div className="save-meta">
                        {headCoach(c, s.coaches)} · {progressText(c)} · {lastPlayed(c.updatedAt)}
                        {info.recovered && <span className="bad"> · backup copy</span>}
                      </div>
                    </>
                  ) : (
                    <div className="save-meta dim">Empty slot</div>
                  )}
                </div>
                <button className={`save-go ${c ? '' : 'new'}`} onClick={() => void careerStore.open(info.slot)}>
                  {c ? 'LOAD' : 'NEW GAME'}
                </button>
              </div>
            );
          })}
        </div>
        <div className="mm-box saves-side">
          <button className="mm-btn primary saves-exh" onClick={() => careerStore.exhibition()}>
            EXHIBITION
            <br />
            GAME
          </button>
        </div>
      </div>

      {confirm?.career && (
        <div className="cr-modal" role="dialog" aria-label="Delete save">
          <div className="cr-modal-card save-confirm">
            <div className="picker-head">
              <span>DELETE SAVE {confirm.slot}?</span>
            </div>
            <p>
              {(confirm.career.careerName || confirm.career.teamName).toUpperCase()} · {progressText(confirm.career)}
            </p>
            <p className="dim small">The whole career in this slot is deleted. Other saves are not touched.</p>
            <div className="save-confirm-btns">
              <button className="mm-btn" onClick={() => setConfirm(null)}>
                KEEP
              </button>
              <button
                className="mm-btn danger"
                onClick={() => {
                  careerStore.deleteSave(confirm.slot);
                  setConfirm(null);
                }}
              >
                DELETE
              </button>
            </div>
          </div>
        </div>
      )}
      {s.message && <div className={`cr-toast ${s.message.tone}`}>{s.message.text}</div>}
    </div>
  );
}
