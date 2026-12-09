/**
 * Messages worded by their code, in the chosen language: what the start screen's forms need (the catalog's
 * length fields and the scan review). Problem lengths are whole millimetres in both languages.
 */
import type { TFunction } from 'i18next';
import { formatDisplayLength } from '../../../src/core/index';
import type { DisplayUnit, LengthInputCode, Room } from '../../../src/core/index';
import type { RoomProblem } from '../../../src/rules/index';

const mm = (um: number | undefined): string => `${Math.round((um ?? 0) / 1000)} mm`;

/**
 * A length in the chosen unit for a sentence. In a right-to-left language it is wrapped in
 * Unicode isolates, so "350 cm" keeps its order inside Arabic text.
 */
export function lengthText(t: TFunction, um: number, unit: DisplayUnit): string {
  const text = formatDisplayLength(um, unit);
  return t('meta.dir') === 'rtl' ? `⁦${text}⁩` : text;
}

/** "Window", "Door" or "Entrance" for an opening, in the current language. */
function kindOf(t: TFunction, room: Room, id: string | undefined, lower: boolean): string {
  const o = room.openings.find((x) => x.id === id);
  const kind = o === undefined ? 'door' : o.kind === 'window' ? 'window' : o.door?.isEntrance === true ? 'entrance' : 'door';
  return t(`kinds.${lower ? 'lower' : 'upper'}.${kind}`);
}

export function problemText(t: TFunction, room: Room, p: RoomProblem): string {
  const v = p.values ?? {};
  const wall = p.index === undefined ? 0 : p.index + 1;
  const kind = kindOf(t, room, p.openingId, false);
  switch (p.code) {
    case 'opening-wall-missing':
      return t('problems.opening-wall-missing', { kind, id: p.openingId, wall: v['wallNumber'], wallCount: v['wallCount'] });
    case 'opening-off-wall':
      return v['overUm'] === undefined
        ? t('problems.opening-off-wall-position', { kind, id: p.openingId, wall })
        : t('problems.opening-off-wall', { kind, id: p.openingId, width: mm(v['widthUm']), offset: mm(v['offsetUm']), wall, length: mm(v['wallLengthUm']), over: mm(v['overUm']) });
    case 'openings-overlap':
      return t('problems.openings-overlap', { kind, id: p.openingId, other: kindOf(t, room, p.otherOpeningId, true), otherId: p.otherOpeningId, shared: mm(v['sharedUm']), wall });
    case 'opening-above-ceiling':
      return t('problems.opening-above-ceiling', { kind, id: p.openingId, top: mm(v['topUm']), ceiling: mm(v['ceilingUm']) });
    case 'column-outside-room':
      return t('problems.column-outside-room', { id: p.columnId });
    case 'no-entrance':
      return t('problems.no-entrance');
    default: {
      const at = p.index === undefined ? '' : ` ${t(p.code === 'self-intersection' ? 'problems.atWall' : 'problems.atCorner', { n: p.index + 1 })}`;
      return `${t(`problems.${p.code}`)}${at}`;
    }
  }
}

export const lengthInputText = (t: TFunction, code: LengthInputCode): string => t(`input.${code}`);
