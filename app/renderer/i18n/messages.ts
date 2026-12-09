/** Messages worded by their code, in the chosen language: what the remaining main-window forms need. */
import type { TFunction } from 'i18next';
import type { LengthInputCode } from '../../../src/core/index';

export const lengthInputText = (t: TFunction, code: LengthInputCode): string => t(`input.${code}`);
