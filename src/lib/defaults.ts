import { key } from './date';
import type { AppState, PayRule, Settings, ShiftType } from './types';

export const PALETTE = [
  '#F2AE94', // лосось
  '#FFC15E', // янтарь
  '#FF8A5C', // коралл
  '#FFE27A', // лимон
  '#E5484D', // красный
  '#A49FD0', // лаванда
  '#A8C6F0', // ледяной
  '#7FD1AE', // мята
];

export function uid(prefix = 'id'): string {
  return prefix + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}

export function defaultShiftTypes(): ShiftType[] {
  return [
    {
      id: 'day', name: 'дневная', short: 'день', color: '#F2AE94',
      start: '08:00', end: '20:00', breakMin: 60, payMode: 'hourly', rate: 300, night: true,
    },
    {
      id: 'night', name: 'ночная', short: 'ночь', color: '#A49FD0',
      start: '20:00', end: '08:00', breakMin: 60, payMode: 'hourly', rate: 300, night: true,
    },
  ];
}

export const PAYROLL_PRESETS: { id: string; name: string; hint: string; rules: () => PayRule[] }[] = [
  {
    id: 'halves-20-5',
    name: '20-го и 5-го',
    hint: '20-го — за 1–15 число по табелю, 5-го следующего месяца — за 16-е и до конца месяца',
    rules: () => [
      { id: 'advance', name: 'аванс', day: 20, monthOffset: 0, mode: 'period', from: 1, to: 15, amount: 0 },
      { id: 'salary', name: 'зарплата', day: 5, monthOffset: -1, mode: 'period', from: 16, to: 31, amount: 0 },
    ],
  },
  {
    id: 'halves-25-10',
    name: '25-го и 10-го',
    hint: '25-го — за 1–15 число, 10-го следующего месяца — за 16-е и до конца месяца',
    rules: () => [
      { id: 'advance', name: 'аванс', day: 25, monthOffset: 0, mode: 'period', from: 1, to: 15, amount: 0 },
      { id: 'salary', name: 'зарплата', day: 10, monthOffset: -1, mode: 'period', from: 16, to: 31, amount: 0 },
    ],
  },
  {
    id: 'fixed-advance',
    name: 'фикс. аванс + остаток',
    hint: '20-го фиксированный аванс, 5-го всё остальное за прошлый месяц',
    rules: () => [
      { id: 'advance', name: 'аванс', day: 20, monthOffset: 0, mode: 'fixed', from: 1, to: 15, amount: 20000 },
      { id: 'salary', name: 'зарплата', day: 5, monthOffset: -1, mode: 'remainder', from: 1, to: 31, amount: 0 },
    ],
  },
  {
    id: 'monthly',
    name: 'раз в месяц',
    hint: '5-го за весь прошлый месяц',
    rules: () => [
      { id: 'salary', name: 'зарплата', day: 5, monthOffset: -1, mode: 'period', from: 1, to: 31, amount: 0 },
    ],
  },
  {
    id: 'same-month',
    name: 'в конце месяца',
    hint: 'последний день месяца за текущий месяц',
    rules: () => [
      { id: 'salary', name: 'зарплата', day: 31, monthOffset: 0, mode: 'period', from: 1, to: 31, amount: 0 },
    ],
  },
];

/** Версия формата сохранённых данных. */
export const STATE_VERSION = 3;

/**
 * В первой версии по умолчанию стояли выплаты 25-го и 10-го. Если пользователь их не менял,
 * переводим на схему 20-го (за 1–15) и 5-го (за 16–конец прошлого месяца).
 */
function migratePayrollV1(rules: PayRule[]): PayRule[] {
  const isOldDefault =
    rules.length === 2 &&
    rules[0].day === 25 && rules[0].monthOffset === 0 && rules[0].mode === 'period' && rules[0].from === 1 && rules[0].to === 15 &&
    rules[1].day === 10 && rules[1].monthOffset === -1 && rules[1].mode === 'period' && rules[1].from === 16 && rules[1].to >= 30;
  if (!isOldDefault) return rules;
  return [
    { ...rules[0], day: 20 },
    { ...rules[1], day: 5 },
  ];
}

export function defaultSettings(): Settings {
  const now = new Date();
  return {
    shiftTypes: defaultShiftTypes(),
    night: { enabled: true, from: '22:00', to: '06:00', percent: 20 },
    overtime: { multiplier: 1.5 },
    holiday: { enabled: true, multiplier: 2 },
    weekend: { enabled: false, multiplier: 1.5 },
    tax: { enabled: true, percent: 13 },
    statusPay: { vacation: 0, sick: 0 },
    extras: [],
    payroll: {
      kind: 'monthly',
      rules: PAYROLL_PRESETS[0].rules(),
      interval: { everyDays: 7, anchor: key(now.getFullYear(), now.getMonth(), 1), lagDays: 1 },
      weekendShift: 'none',
    },
    goal: 0,
    ui: { theme: 'auto', moneyInCells: true, showNet: false, reduceMotion: false },
  };
}

export function defaultState(): AppState {
  return { version: STATE_VERSION, settings: defaultSettings(), days: {}, received: {} };
}

/** Аккуратно дополняет сохранённое состояние недостающими полями (миграция). */
export function normalizeState(raw: unknown): AppState {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<AppState>;
  const s = (r.settings ?? {}) as Partial<Settings>;
  const d = base.settings;
  const settings: Settings = {
    ...d,
    ...s,
    shiftTypes: Array.isArray(s.shiftTypes) && s.shiftTypes.length ? s.shiftTypes : d.shiftTypes,
    night: { ...d.night, ...(s.night ?? {}) },
    overtime: { ...d.overtime, ...(s.overtime ?? {}) },
    holiday: { ...d.holiday, ...(s.holiday ?? {}) },
    weekend: { ...d.weekend, ...(s.weekend ?? {}) },
    tax: { ...d.tax, ...(s.tax ?? {}) },
    statusPay: { ...d.statusPay, ...(s.statusPay ?? {}) },
    extras: Array.isArray(s.extras) ? s.extras : [],
    payroll: {
      ...d.payroll,
      ...(s.payroll ?? {}),
      // до версии 3 по умолчанию выплаты с выходных переносились раньше — теперь показываем ровно указанные числа
      ...((r.version ?? 1) < 3 && s.payroll?.weekendShift === 'before' ? { weekendShift: 'none' as const } : {}),
      rules: Array.isArray(s.payroll?.rules)
        ? (r.version ?? 1) < 2 ? migratePayrollV1(s.payroll!.rules) : s.payroll!.rules
        : d.payroll.rules,
      interval: { ...d.payroll.interval, ...(s.payroll?.interval ?? {}) },
    },
    ui: { ...d.ui, ...(s.ui ?? {}) },
  };
  return {
    version: STATE_VERSION,
    settings,
    days: r.days && typeof r.days === 'object' ? r.days : {},
    received: r.received && typeof r.received === 'object' ? r.received : {},
  };
}
