import { addDays, diffDays } from './date';
import type { DateKey, DayEntry } from './types';

/** Шаг графика: id типа смены или 'off' (выходной). */
export type PatternStep = string;

export interface PatternPreset {
  id: string;
  name: string;
  hint: string;
  /** 'D' — первая (дневная) смена, 'N' — вторая (ночная), 'O' — выходной. */
  steps: ('D' | 'N' | 'O')[];
}

export const PRESETS: PatternPreset[] = [
  { id: '2-2', name: '2 / 2', hint: 'два дня работаешь, два отдыхаешь', steps: ['D', 'D', 'O', 'O'] },
  { id: '5-2', name: '5 / 2', hint: 'пятидневка с понедельника', steps: ['D', 'D', 'D', 'D', 'D', 'O', 'O'] },
  { id: '3-3', name: '3 / 3', hint: 'три через три', steps: ['D', 'D', 'D', 'O', 'O', 'O'] },
  { id: '1-3', name: 'сутки / трое', hint: 'сутки работаешь, трое отдыхаешь', steps: ['D', 'O', 'O', 'O'] },
  { id: '1-2', name: 'сутки / двое', hint: 'сутки через двое', steps: ['D', 'O', 'O'] },
  { id: 'dnoo', name: 'день · ночь · 2 вых', hint: 'дневная, ночная, отсыпной, выходной', steps: ['D', 'N', 'O', 'O'] },
  { id: '2-2-dn', name: '2 дня · 2 ночи · 4 вых', hint: 'классический четырёхбригадный', steps: ['D', 'D', 'N', 'N', 'O', 'O', 'O', 'O'] },
  { id: '6-1', name: '6 / 1', hint: 'шестидневка', steps: ['D', 'D', 'D', 'D', 'D', 'D', 'O'] },
];

export function resolvePreset(p: PatternPreset, dayId: string, nightId: string): PatternStep[] {
  return p.steps.map((s) => (s === 'D' ? dayId : s === 'N' ? nightId : 'off'));
}

export interface ApplyOptions {
  steps: PatternStep[];
  from: DateKey;
  to: DateKey;
  /** Перезаписывать дни, где уже что-то отмечено. */
  overwrite: boolean;
  /** Ставить ли явный «выходной» в дни отдыха (иначе оставлять пустыми). */
  markOff: boolean;
}

/** Возвращает новые записи дней по циклическому графику. */
export function applyPattern(
  days: Record<DateKey, DayEntry>,
  opts: ApplyOptions,
): Record<DateKey, DayEntry> {
  const next = { ...days };
  if (!opts.steps.length || opts.from > opts.to) return next;
  const total = diffDays(opts.from, opts.to);
  for (let i = 0; i <= total && i < 1500; i++) {
    const k = addDays(opts.from, i);
    if (!opts.overwrite && next[k]) continue;
    const step = opts.steps[i % opts.steps.length];
    if (step === 'off') {
      if (opts.markOff) next[k] = { status: 'off' };
      else if (opts.overwrite) delete next[k];
    } else {
      next[k] = { status: 'work', shiftId: step };
    }
  }
  return next;
}
