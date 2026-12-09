/**
 * "Check the scan" (decision 0009 point 5): before a scanned shop opens in Pascal, the owner sees what the scan
 * did not know and decides each window waiting for a sill height: add it with the sill, or leave it out. A window
 * the room checks refuse (one reaching above the ceiling, say) stays pending with the reason. The reviewed room is
 * then built into a Pascal scene by `sceneFromScan`, with its provenance.
 */
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatDisplayLength, parseDistance } from '../../../src/core/index';
import type { DisplayUnit, LengthUnit, Room } from '../../../src/core/index';
import type { PendingWindow, ScanFinding } from '../../../src/import-scan/index';
import { validateRoom } from '../../../src/rules/index';
import { lengthInputText, lengthText, problemText } from '../i18n/messages';

type Props = { room: Room; pendingWindows: PendingWindow[]; findings: ScanFinding[]; unit: DisplayUnit; onUse: (room: Room) => void; onBack: () => void };

/** The unit a typed length is read in: feet-and-inches reads plain numbers as feet. */
const typedUnit = (unit: DisplayUnit): LengthUnit => (unit === 'ft-in' ? 'ft' : unit);

/** The smallest free `window-<n>` of the room. */
function nextWindowId(room: Room): string {
  const used = new Set(room.openings.map((o) => /^window-(\d+)$/.exec(o.id)?.[1]).filter((n) => n !== undefined).map(Number));
  let n = 1;
  while (used.has(n)) n++;
  return `window-${n}`;
}

/** A scan finding in words, lengths in the chosen unit. */
function findingText(t: TFunction, f: ScanFinding, unit: DisplayUnit): string {
  const mm = (um: number): string => lengthText(t, um, unit);
  switch (f.code) {
    case 'gap-closed':
    case 'gap-filled':
      return t(`scan.findings.${f.code}`, { size: mm(f.sizeUm), wall: f.wallIndex + 1 });
    case 'window-sill-unknown':
      return t('scan.findings.window-sill-unknown', { wall: f.wallIndex + 1 });
    case 'window-moved':
      return t('scan.findings.window-moved', { wall: f.wallIndex + 1, moved: mm(f.movedUm) });
    case 'window-not-on-wall':
      return t('scan.findings.window-not-on-wall', { distance: mm(f.distanceUm) });
    case 'doors-not-read':
      return t('scan.findings.doors-not-read', { doors: f.count });
    case 'ceiling-height-varies':
      return t('scan.findings.ceiling-height-varies', { min: mm(f.minUm), max: mm(f.maxUm) });
    default:
      return t(`scan.findings.${f.code}`);
  }
}

export function ScanReview({ room: scanned, pendingWindows, findings, unit, onUse, onBack }: Props) {
  const { t } = useTranslation();
  const formId = useId();
  const [room, setRoom] = useState(scanned);
  const [decided, setDecided] = useState<Record<string, true>>({});
  const [sills, setSills] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const waiting = pendingWindows.filter((w) => decided[w.id] !== true);

  function add(w: PendingWindow): void {
    const read = parseDistance(sills[w.id] ?? '', typedUnit(unit));
    if (!read.ok) return setErrors((e) => ({ ...e, [w.id]: lengthInputText(t, read.code) }));
    const id = nextWindowId(room);
    const candidate: Room = {
      ...room,
      openings: [...room.openings, { id, kind: 'window', wallIndex: w.wallIndex, offsetUm: w.offsetUm, widthUm: w.widthUm, heightUm: w.heightUm, sillHeightUm: read.um }],
    };
    const objections = validateRoom(candidate).filter((p) => p.openingId === id || p.otherOpeningId === id);
    if (objections.length > 0) return setErrors((e) => ({ ...e, [w.id]: objections.map((p) => problemText(t, candidate, p)).join(' ') }));
    setRoom(candidate);
    setDecided((d) => ({ ...d, [w.id]: true }));
  }

  return (
    <section className="panel">
      <h2>{t('scan.title')}</h2>
      <ul className="warnings" aria-label={t('scan.findingsLabel')}>
        {findings.map((f, i) => (
          <li key={`${f.code}${i}`}>{findingText(t, f, unit)}</li>
        ))}
      </ul>
      {waiting.map((w, i) => (
        <div role="group" className="item-form" key={w.id} aria-label={t('scan.window', { n: i + 1 })}>
          <p>{t('scan.windowSize', { width: formatDisplayLength(w.widthUm, unit), height: formatDisplayLength(w.heightUm, unit), wall: w.wallIndex + 1 })}</p>
          <div className="field">
            <label htmlFor={`${formId}-${w.id}`}>{t('scan.sill')}</label>
            <input
              id={`${formId}-${w.id}`}
              dir="ltr"
              value={sills[w.id] ?? ''}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setSills((s) => ({ ...s, [w.id]: value }));
              }}
            />
          </div>
          {errors[w.id] !== undefined && <p role="alert">{errors[w.id]}</p>}
          <div className="actions">
            <button type="button" className="primary" onClick={() => add(w)}>
              {t('scan.addWindow')}
            </button>
            <button type="button" className="quiet" onClick={() => setDecided((d) => ({ ...d, [w.id]: true }))}>
              {t('scan.leaveOut')}
            </button>
          </div>
        </div>
      ))}
      <div className="actions">
        <button type="button" className="primary" disabled={waiting.length > 0} onClick={() => onUse(room)}>
          {t('scan.use')}
        </button>
        <button type="button" className="quiet" onClick={onBack}>
          {t('common.back')}
        </button>
      </div>
    </section>
  );
}
