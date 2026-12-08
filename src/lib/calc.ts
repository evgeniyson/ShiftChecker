import { addDays, eachDay, isWeekend, keyOf, overlapNight, parse, spanMin, toMin } from './date';
import { isOfficialHoliday } from './holidays';
import type { AppState, DateKey, DayCalc, DayEntry, PayMode, Settings, ShiftType } from './types';

export interface ResolvedShift {
  type?: ShiftType;
  start: string;
  end: string;
  breakMin: number;
  rate: number;
  payMode: PayMode;
  night: boolean;
}

export function findType(settings: Settings, id?: string): ShiftType | undefined {
  if (!id) return undefined;
  return settings.shiftTypes.find((t) => t.id === id);
}

export function resolveShift(entry: DayEntry, settings: Settings): ResolvedShift {
  const type = findType(settings, entry.shiftId) ?? settings.shiftTypes[0];
  return {
    type,
    start: entry.start ?? type?.start ?? '09:00',
    end: entry.end ?? type?.end ?? '18:00',
    breakMin: entry.breakMin ?? type?.breakMin ?? 0,
    rate: entry.rate ?? type?.rate ?? 0,
    payMode: type?.payMode ?? 'hourly',
    night: type?.night ?? true,
  };
}

export function isHoliday(k: DateKey, entry: DayEntry | undefined): boolean {
  if (entry && typeof entry.holiday === 'boolean') return entry.holiday;
  return isOfficialHoliday(k);
}

const EMPTY: DayCalc = {
  hours: 0, nightHours: 0, hourlyRate: 0, base: 0, night: 0, overtime: 0,
  multiplierExtra: 0, bonus: 0, deduction: 0, statusPay: 0, total: 0,
  holiday: false, weekend: false,
};

/** Начисление за один день (до налога). */
export function calcDay(k: DateKey, entry: DayEntry | undefined, settings: Settings): DayCalc {
  const holiday = isHoliday(k, entry);
  const weekend = isWeekend(k);
  if (!entry) return { ...EMPTY, holiday, weekend };

  const bonus = Math.max(0, entry.bonus ?? 0);
  const deduction = Math.max(0, entry.deduction ?? 0);

  if (entry.status !== 'work') {
    const statusPay =
      entry.status === 'vacation' ? settings.statusPay.vacation :
      entry.status === 'sick' ? settings.statusPay.sick : 0;
    return {
      ...EMPTY, holiday, weekend, bonus, deduction, statusPay,
      total: statusPay + bonus - deduction,
    };
  }

  const r = resolveShift(entry, settings);
  const span = spanMin(r.start, r.end);
  const paidMin = Math.max(0, span - Math.max(0, r.breakMin));
  const hours = paidMin / 60;

  // Ставка за час: для оплаты «за смену» — сумма смены / часы по шаблону.
  let hourlyRate = r.rate;
  let base = hours * r.rate;
  if (r.payMode === 'shift') {
    const t = r.type;
    const plannedMin = t ? Math.max(1, spanMin(t.start, t.end) - t.breakMin) : Math.max(1, paidMin);
    hourlyRate = r.rate / (plannedMin / 60);
    base = r.rate;
  }

  let nightHours = 0;
  let night = 0;
  if (settings.night.enabled && r.night && span > 0) {
    const s = toMin(r.start);
    const rawNight = overlapNight(s, s + span, settings.night.from, settings.night.to);
    // перерыв распределяем пропорционально
    nightHours = (rawNight * (paidMin / span)) / 60;
    night = nightHours * hourlyRate * (settings.night.percent / 100);
  }

  const otH = Math.max(0, entry.overtimeH ?? 0);
  const overtime = otH * hourlyRate * settings.overtime.multiplier;

  let mult = 1;
  if (holiday && settings.holiday.enabled) mult = Math.max(mult, settings.holiday.multiplier);
  if (weekend && settings.weekend.enabled) mult = Math.max(mult, settings.weekend.multiplier);
  const multiplierExtra = base * (mult - 1);

  const total = base + night + overtime + multiplierExtra + bonus - deduction;
  return {
    hours: hours + otH, nightHours, hourlyRate, base, night, overtime, multiplierExtra,
    bonus, deduction, statusPay: 0, total, holiday, weekend,
  };
}

/** Начало и конец смены дня как Date (для «живого» счётчика). */
export function shiftBounds(k: DateKey, entry: DayEntry, settings: Settings): { start: Date; end: Date } {
  const r = resolveShift(entry, settings);
  const d = parse(k);
  const s = toMin(r.start);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, s);
  const otMin = Math.max(0, entry.overtimeH ?? 0) * 60;
  const end = new Date(start.getTime() + (spanMin(r.start, r.end) + otMin) * 60000);
  return { start, end };
}

/** Доля дня, уже заработанная к моменту `now` (0…1). */
export function earnedFraction(k: DateKey, entry: DayEntry | undefined, settings: Settings, now: Date): number {
  if (!entry) return 0;
  const today = keyOf(now);
  if (entry.status !== 'work') return k <= today ? 1 : 0;
  const { start, end } = shiftBounds(k, entry, settings);
  const t = now.getTime();
  if (t <= start.getTime()) return 0;
  if (t >= end.getTime()) return 1;
  return (t - start.getTime()) / (end.getTime() - start.getTime());
}

// ——— кэш расчёта дней на одно состояние ———
const cache = new WeakMap<AppState, Map<DateKey, DayCalc>>();

export function dayCalc(state: AppState, k: DateKey): DayCalc {
  let m = cache.get(state);
  if (!m) {
    m = new Map();
    cache.set(state, m);
  }
  let c = m.get(k);
  if (!c) {
    c = calcDay(k, state.days[k], state.settings);
    m.set(k, c);
  }
  return c;
}

export interface RangeSum {
  gross: number;
  earned: number;
  shifts: number;
  shiftsDone: number;
  hours: number;
  nightHours: number;
  bonus: number;
  deduction: number;
  off: number;
  vacation: number;
  sick: number;
  holidaysWorked: number;
}

export function sumRange(state: AppState, from: DateKey, to: DateKey, now: Date): RangeSum {
  const s: RangeSum = {
    gross: 0, earned: 0, shifts: 0, shiftsDone: 0, hours: 0, nightHours: 0, bonus: 0,
    deduction: 0, off: 0, vacation: 0, sick: 0, holidaysWorked: 0,
  };
  eachDay(from, to, (k) => {
    const e = state.days[k];
    if (!e) return;
    const c = dayCalc(state, k);
    const f = earnedFraction(k, e, state.settings, now);
    s.gross += c.total;
    s.earned += c.total * f;
    s.bonus += c.bonus;
    s.deduction += c.deduction;
    if (e.status === 'work') {
      s.shifts++;
      if (f >= 1) s.shiftsDone++;
      s.hours += c.hours;
      s.nightHours += c.nightHours;
      if (c.holiday) s.holidaysWorked++;
    } else if (e.status === 'off') s.off++;
    else if (e.status === 'vacation') s.vacation++;
    else if (e.status === 'sick') s.sick++;
  });
  return s;
}

/** Следующая (или текущая) рабочая смена начиная с сегодняшнего дня. */
export function nextShift(state: AppState, now: Date, horizon = 60): DateKey | null {
  const today = keyOf(now);
  // вчерашняя ночная смена может ещё идти
  const y = addDays(today, -1);
  const ye = state.days[y];
  if (ye?.status === 'work' && earnedFraction(y, ye, state.settings, now) < 1) return y;
  let k = today;
  for (let i = 0; i < horizon; i++) {
    const e = state.days[k];
    if (e?.status === 'work' && earnedFraction(k, e, state.settings, now) < 1) return k;
    k = addDays(k, 1);
  }
  return null;
}
