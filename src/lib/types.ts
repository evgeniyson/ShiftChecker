/** Дата в виде строки 'YYYY-MM-DD' (локальная, без часового пояса). */
export type DateKey = string;
/** Время 'HH:MM'. */
export type HM = string;

export type PayMode = 'hourly' | 'shift';

export interface ShiftType {
  id: string;
  /** Полное название: «дневная», «ночная», «подработка». */
  name: string;
  /** Короткая подпись в ячейке календаря (до ~6 символов). */
  short: string;
  /** Цвет плашки в календаре. */
  color: string;
  start: HM;
  /** Если конец <= начала — смена заканчивается на следующий день. */
  end: HM;
  /** Перерыв без оплаты, минуты. */
  breakMin: number;
  payMode: PayMode;
  /** ₽ за час (hourly) или ₽ за смену (shift). */
  rate: number;
  /** Начислять ли ночную надбавку для этой смены. */
  night: boolean;
}

export type DayStatus = 'work' | 'off' | 'vacation' | 'sick';

export interface DayEntry {
  status: DayStatus;
  shiftId?: string;
  /** Переопределения для конкретного дня. */
  start?: HM;
  end?: HM;
  breakMin?: number;
  rate?: number;
  /** Сверхурочные часы (оплачиваются с множителем). */
  overtimeH?: number;
  /** Премия, ₽. */
  bonus?: number;
  /** Штраф/удержание, ₽. */
  deduction?: number;
  note?: string;
  /** Ручная пометка праздника: true/false переопределяет календарь. */
  holiday?: boolean;
}

export type PayRuleMode = 'period' | 'fixed' | 'remainder';

export interface PayRule {
  id: string;
  name: string;
  /** День месяца выплаты (1–31; 31 = последний день месяца). */
  day: number;
  /** За какой месяц платят: 0 — текущий, -1 — предыдущий. */
  monthOffset: number;
  mode: PayRuleMode;
  /** Для mode = period: дни расчётного месяца (to = 31 — до конца месяца). */
  from: number;
  to: number;
  /** Для mode = fixed: сумма, ₽ (до налога). */
  amount: number;
}

export type WeekendShift = 'none' | 'before' | 'after';

export interface PayrollSettings {
  kind: 'monthly' | 'interval';
  rules: PayRule[];
  interval: {
    everyDays: number;
    /** Дата любой известной выплаты. */
    anchor: DateKey;
    /** Через сколько дней после окончания периода приходят деньги. */
    lagDays: number;
  };
  /** Перенос выплаты, если она выпадает на выходной/праздник. */
  weekendShift: WeekendShift;
}

export interface MonthlyExtra {
  id: string;
  name: string;
  /** Положительная — надбавка, отрицательная — удержание. ₽ в месяц. */
  amount: number;
  /** В какую выплату попадает (id правила). Пусто — в последнюю выплату за месяц. */
  ruleId?: string;
  enabled: boolean;
}

export type ThemePref = 'auto' | 'night' | 'paper';

export interface Settings {
  shiftTypes: ShiftType[];
  night: { enabled: boolean; from: HM; to: HM; percent: number };
  overtime: { multiplier: number };
  holiday: { enabled: boolean; multiplier: number };
  weekend: { enabled: boolean; multiplier: number };
  tax: { enabled: boolean; percent: number };
  statusPay: { vacation: number; sick: number };
  extras: MonthlyExtra[];
  payroll: PayrollSettings;
  goal: number;
  ui: {
    theme: ThemePref;
    moneyInCells: boolean;
    /** Показывать суммы «на руки» (после налога) там, где это уместно. */
    showNet: boolean;
    reduceMotion: boolean;
  };
}

export interface Received {
  amount: number;
  at: DateKey;
}

export interface AppState {
  version: number;
  settings: Settings;
  days: Record<DateKey, DayEntry>;
  /** Отметки о полученных выплатах: ключ — `${ruleId}@${scheduledDate}`. */
  received: Record<string, Received>;
}

export interface DayCalc {
  hours: number;
  nightHours: number;
  hourlyRate: number;
  base: number;
  night: number;
  overtime: number;
  multiplierExtra: number;
  bonus: number;
  deduction: number;
  /** Отпускные / больничные. */
  statusPay: number;
  total: number;
  holiday: boolean;
  weekend: boolean;
}

export interface Payout {
  key: string;
  ruleId: string;
  name: string;
  /** Плановая дата по правилу. */
  scheduled: DateKey;
  /** Фактическая дата с учётом переноса. */
  date: DateKey;
  /** Период, за который начислено (для fixed/remainder — весь месяц). */
  periodFrom: DateKey;
  periodTo: DateKey;
  mode: PayRuleMode | 'interval';
  gross: number;
  net: number;
  /** Сколько из суммы уже «заработано» к сегодняшнему дню. */
  earnedGross: number;
  shifts: number;
}
